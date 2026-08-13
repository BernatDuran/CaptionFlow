import { randomUUID } from "node:crypto";
import path from "node:path";
import { AppError } from "../types";
import { processVideo, type ProcessVideoResult } from "./processingService";
import { logJobEvent } from "../logger";
import { getRootDir } from "../config/configService";
import { atomicWriteJson, readJsonFile } from "../storage/safeStorage";
import { acquireManualProcessing, releaseManualProcessing } from "./executionCoordinator";
import { ensureBatchServiceLoaded } from "./batchService";

type ProcessJobStatus = "queued" | "running" | "completed" | "error" | "cancelled" | "interrupted";

type ProcessJobPhase = "validation" | "transcript" | "prompt" | "generation" | "saving" | "completed";

export type ProcessJobSnapshot = {
  id: string;
  clientRequestId?: string;
  status: ProcessJobStatus;
  step: string;
  detail?: string;
  result?: ProcessVideoResult;
  error?: { code?: string; message: string };
  phase?: ProcessJobPhase;
  canRetry?: boolean;
  createdAt: string;
  updatedAt: string;
};

type ProcessJobInput = {
  youtubeUrl: string;
  promptId: string;
  customPromptContent?: string;
  allowUnknownLimits?: boolean;
  clientRequestId?: string;
};

const jobs = new Map<string, ProcessJobSnapshot>();
const controllers = new Map<string, AbortController>();
const inputs = new Map<string, ProcessJobInput>();
const queue: string[] = [];
const JOB_TTL_MS = 60 * 60 * 1000;
const MAX_CONCURRENT_JOBS = Math.max(1, Number(process.env.MAX_CONCURRENT_JOBS) || 2);
const MAX_QUEUED_JOBS = Math.max(1, Number(process.env.MAX_QUEUED_JOBS) || 20);
let activeJobs = 0;
let loadPromise: Promise<void> | null = null;
let persistChain = Promise.resolve();

type StoredProcessJobs = {
  version: 1;
  savedAt: string;
  jobs: Array<{ snapshot: ProcessJobSnapshot; input?: ProcessJobInput }>;
};

function getJobsPath() {
  return process.env.CAPTIONFLOW_PROCESS_JOBS_PATH || path.join(getRootDir(), "output", "jobs", "process-jobs.json");
}

function now() {
  return new Date().toISOString();
}

function jobPhase(step: string): ProcessJobPhase | undefined {
  if (/validando/i.test(step)) return "validation";
  if (/subtitulos|transcripcion/i.test(step)) return "transcript";
  if (/prompt/i.test(step)) return "prompt";
  if (/generando|enviando/i.test(step)) return "generation";
  if (/guardando/i.test(step)) return "saving";
  if (/completado/i.test(step)) return "completed";
  return undefined;
}

function journalSnapshot(): StoredProcessJobs {
  return {
    version: 1,
    savedAt: now(),
    jobs: [...jobs.values()].map((snapshot) => ({ snapshot, input: inputs.get(snapshot.id) }))
  };
}

function persistJobs() {
  const value = journalSnapshot();
  persistChain = persistChain
    .catch(() => undefined)
    .then(() => atomicWriteJson(getJobsPath(), value));
  return persistChain;
}

async function ensureJobsLoaded() {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    const stored = await readJsonFile<StoredProcessJobs>(getJobsPath(), "El registro de procesos");
    if (stored.state === "missing") return;
    if (stored.value.version !== 1 || !Array.isArray(stored.value.jobs)) {
      throw new AppError("DATA_CORRUPT", "El registro de procesos no tiene un formato valido.", 500);
    }

    let recovered = false;
    for (const entry of stored.value.jobs) {
      if (!entry?.snapshot?.id) continue;
      const snapshot = { ...entry.snapshot };
      if (snapshot.status === "queued" || snapshot.status === "running") {
        snapshot.status = "interrupted";
        snapshot.step = "Proceso interrumpido";
        snapshot.detail = snapshot.phase && ["transcript", "prompt", "generation", "saving"].includes(snapshot.phase)
          ? "La transcripcion guardada se reutilizara al reintentar"
          : "El servidor se reinicio antes de completar el trabajo";
        snapshot.error = {
          code: "PROCESS_INTERRUPTED",
          message: "El servidor se reinicio durante el proceso. Puedes reintentarlo de forma segura."
        };
        snapshot.canRetry = Boolean(entry.input);
        snapshot.updatedAt = now();
        recovered = true;
      }
      jobs.set(snapshot.id, snapshot);
      if (entry.input && snapshot.status !== "completed" && snapshot.status !== "cancelled") {
        inputs.set(snapshot.id, entry.input);
      }
    }
    cleanupOldJobs();
    if (recovered) await persistJobs();
  })();
  return loadPromise;
}

function updateJob(id: string, patch: Partial<ProcessJobSnapshot>) {
  const current = jobs.get(id);
  if (!current) return;
  const phase = patch.step ? jobPhase(patch.step) : undefined;
  jobs.set(id, { ...current, ...patch, ...(phase ? { phase } : {}), updatedAt: now() });
  void persistJobs();
}

function cleanupOldJobs() {
  const cutoff = Date.now() - JOB_TTL_MS;
  for (const [id, job] of jobs) {
    if (["completed", "error", "cancelled", "interrupted"].includes(job.status) && Date.parse(job.updatedAt) < cutoff) {
      jobs.delete(id);
      controllers.delete(id);
      inputs.delete(id);
    }
  }
}

async function runJob(id: string) {
  const input = inputs.get(id);
  const controller = controllers.get(id);
  if (!input || !controller || controller.signal.aborted) return;
  activeJobs += 1;
  updateJob(id, { status: "running", step: "Validando URL" });

  try {
    const result = await processVideo({
      ...input,
      signal: controller.signal,
      onProgress: (step, detail) => {
        if (!controller.signal.aborted) updateJob(id, { status: "running", step, detail });
      }
    });
    if (!controller.signal.aborted) {
      inputs.delete(id);
      updateJob(id, { status: "completed", step: "Completado", result, canRetry: false });
      void logJobEvent({ level: "info", jobId: id, jobType: "process", status: "completed", step: "Completado" });
    }
  } catch (error) {
    if (controller.signal.aborted || (error instanceof AppError && error.code === "PROCESS_CANCELLED")) {
      updateJob(id, { status: "cancelled", step: "Cancelado" });
      inputs.delete(id);
    } else {
      const appError = error instanceof AppError ? error : undefined;
      updateJob(id, {
        status: "error",
        step: "Error",
        error: {
          code: appError?.code || "PROCESS_FAILED",
          message: appError?.message || "No se pudo completar el proceso. Consulta los logs para obtener mas detalles."
        },
        canRetry: true
      });
      void logJobEvent({ level: "error", jobId: id, jobType: "process", status: "error", step: "Error", error });
    }
  } finally {
    activeJobs -= 1;
    controllers.delete(id);
    releaseManualProcessing(id);
    await persistJobs();
    drainQueue();
  }
}

function drainQueue() {
  while (activeJobs < MAX_CONCURRENT_JOBS && queue.length > 0) {
    const id = queue.shift() as string;
    if (jobs.get(id)?.status === "queued") void runJob(id);
  }
}

export async function startProcessJob(input: ProcessJobInput) {
  await ensureBatchServiceLoaded();
  await ensureJobsLoaded();
  cleanupOldJobs();
  if (input.clientRequestId) {
    const existing = [...jobs.values()].find((job) => job.clientRequestId === input.clientRequestId);
    if (existing) return existing;
  }
  if (queue.length >= MAX_QUEUED_JOBS) {
    throw new AppError("PROCESS_QUEUE_FULL", "Hay demasiados procesos pendientes. Intentalo de nuevo mas tarde.", 503);
  }

  const id = randomUUID();
  acquireManualProcessing(id);
  try {
    const createdAt = now();
    const job: ProcessJobSnapshot = {
      id,
      clientRequestId: input.clientRequestId,
      status: "queued",
      step: "En cola",
      phase: "validation",
      createdAt,
      updatedAt: createdAt
    };
    jobs.set(id, job);
    inputs.set(id, input);
    controllers.set(id, new AbortController());
    queue.push(id);
    await persistJobs();
    void logJobEvent({ level: "info", jobId: id, jobType: "process", status: "queued", step: "En cola" });
    drainQueue();
    return jobs.get(id) as ProcessJobSnapshot;
  } catch (error) {
    const queueIndex = queue.indexOf(id);
    if (queueIndex >= 0) queue.splice(queueIndex, 1);
    jobs.delete(id);
    inputs.delete(id);
    controllers.delete(id);
    releaseManualProcessing(id);
    throw error;
  }
}

export async function getProcessJobByClientRequestId(clientRequestId: string) {
  await ensureJobsLoaded();
  cleanupOldJobs();
  const job = [...jobs.values()].find((entry) => entry.clientRequestId === clientRequestId);
  if (!job) throw new AppError("PROCESS_JOB_NOT_FOUND", "No se encontro el proceso solicitado.", 404);
  return job;
}

export async function getProcessJob(id: string) {
  await ensureJobsLoaded();
  cleanupOldJobs();
  const job = jobs.get(id);
  if (!job) throw new AppError("PROCESS_JOB_NOT_FOUND", "No se encontro el proceso solicitado.", 404);
  return job;
}

export async function cancelProcessJob(id: string) {
  const job = await getProcessJob(id);
  if (["completed", "cancelled"].includes(job.status)) return job;
  controllers.get(id)?.abort();
  const queueIndex = queue.indexOf(id);
  if (queueIndex >= 0) queue.splice(queueIndex, 1);
  inputs.delete(id);
  releaseManualProcessing(id);
  updateJob(id, { status: "cancelled", step: "Cancelado", canRetry: false });
  void logJobEvent({ level: "info", jobId: id, jobType: "process", status: "cancelled", step: "Cancelado" });
  await persistJobs();
  return getProcessJob(id);
}

export async function retryProcessJob(id: string) {
  await ensureBatchServiceLoaded();
  const job = await getProcessJob(id);
  const input = inputs.get(id);
  if (!input || (job.status !== "interrupted" && job.status !== "error")) {
    throw new AppError("PROCESS_NOT_RETRYABLE", "Este proceso no se puede reintentar.", 409);
  }
  if (queue.length >= MAX_QUEUED_JOBS) {
    throw new AppError("PROCESS_QUEUE_FULL", "Hay demasiados procesos pendientes. Intentalo de nuevo mas tarde.", 503);
  }
  acquireManualProcessing(id);
  try {
    controllers.set(id, new AbortController());
    jobs.set(id, {
      ...job,
      status: "queued",
      step: "En cola para reintento",
      detail: job.phase && ["transcript", "prompt", "generation", "saving"].includes(job.phase)
        ? "Se reutilizara la transcripcion guardada"
        : undefined,
      error: undefined,
      canRetry: false,
      updatedAt: now()
    });
    queue.push(id);
    await persistJobs();
    void logJobEvent({ level: "info", jobId: id, jobType: "process", status: "queued", step: "Reintento en cola" });
    drainQueue();
    return jobs.get(id) as ProcessJobSnapshot;
  } catch (error) {
    const queueIndex = queue.indexOf(id);
    if (queueIndex >= 0) queue.splice(queueIndex, 1);
    jobs.set(id, job);
    controllers.delete(id);
    releaseManualProcessing(id);
    throw error;
  }
}

export function getJobCapacity() {
  return { activeJobs, queuedJobs: queue.length, maxConcurrentJobs: MAX_CONCURRENT_JOBS, maxQueuedJobs: MAX_QUEUED_JOBS };
}

export async function resetProcessJobStateForTests() {
  await persistChain.catch(() => undefined);
  for (const id of jobs.keys()) releaseManualProcessing(id);
  jobs.clear();
  controllers.clear();
  inputs.clear();
  queue.splice(0, queue.length);
  activeJobs = 0;
  loadPromise = null;
  persistChain = Promise.resolve();
}

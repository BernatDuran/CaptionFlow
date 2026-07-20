import { randomUUID } from "node:crypto";
import path from "node:path";
import { AppError } from "../types";
import { getRootDir } from "../config/configService";
import { logJobEvent } from "../logger";
import { atomicWriteJson, readJsonFile } from "../storage/safeStorage";
import { generateDiagramFromResult } from "./diagramService";

type DiagramJobStatus = "queued" | "running" | "completed" | "error" | "cancelled" | "interrupted";
type DiagramResult = Awaited<ReturnType<typeof generateDiagramFromResult>>;

export type DiagramJobSnapshot = {
  id: string;
  clientRequestId?: string;
  status: DiagramJobStatus;
  step: string;
  result?: DiagramResult;
  error?: { code: string; message: string };
  canRetry?: boolean;
  createdAt: string;
  updatedAt: string;
};

type DiagramJobInput = { filename: string; promptId: string; clientRequestId?: string };
type StoredDiagramJobs = {
  version: 1;
  savedAt: string;
  jobs: Array<{ snapshot: DiagramJobSnapshot; input?: DiagramJobInput }>;
};

const jobs = new Map<string, DiagramJobSnapshot>();
const inputs = new Map<string, DiagramJobInput>();
const controllers = new Map<string, AbortController>();
const queue: string[] = [];
const MAX_CONCURRENT = Math.max(1, Number(process.env.MAX_CONCURRENT_DIAGRAM_JOBS) || 1);
const MAX_QUEUED = Math.max(1, Number(process.env.MAX_QUEUED_DIAGRAM_JOBS) || 20);
const TIMEOUT_MS = Math.max(10_000, Number(process.env.DIAGRAM_JOB_TIMEOUT_MS) || 180_000);
const JOB_TTL_MS = 60 * 60 * 1000;
let activeJobs = 0;
let loadPromise: Promise<void> | null = null;
let persistChain = Promise.resolve();

function now() {
  return new Date().toISOString();
}

function getJobsPath() {
  return process.env.CAPTIONFLOW_DIAGRAM_JOBS_PATH || path.join(getRootDir(), "output", "jobs", "diagram-jobs.json");
}

function journalSnapshot(): StoredDiagramJobs {
  return {
    version: 1,
    savedAt: now(),
    jobs: [...jobs.values()].map((snapshot) => ({ snapshot, input: inputs.get(snapshot.id) }))
  };
}

function persistJobs() {
  const value = journalSnapshot();
  persistChain = persistChain.catch(() => undefined).then(() => atomicWriteJson(getJobsPath(), value));
  return persistChain;
}

function cleanup() {
  const cutoff = Date.now() - JOB_TTL_MS;
  for (const [id, job] of jobs) {
    if (["completed", "error", "cancelled", "interrupted"].includes(job.status) && Date.parse(job.updatedAt) < cutoff) {
      jobs.delete(id);
      inputs.delete(id);
      controllers.delete(id);
    }
  }
}

async function ensureJobsLoaded() {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    const stored = await readJsonFile<StoredDiagramJobs>(getJobsPath(), "El registro de diagramas");
    if (stored.state === "missing") return;
    if (stored.value.version !== 1 || !Array.isArray(stored.value.jobs)) {
      throw new AppError("DATA_CORRUPT", "El registro de diagramas no tiene un formato valido.", 500);
    }

    let recovered = false;
    for (const entry of stored.value.jobs) {
      if (!entry?.snapshot?.id) continue;
      const snapshot = { ...entry.snapshot };
      if (snapshot.status === "queued" || snapshot.status === "running") {
        snapshot.status = "interrupted";
        snapshot.step = "Diagrama interrumpido";
        snapshot.error = {
          code: "DIAGRAM_INTERRUPTED",
          message: "El servidor se reinicio durante la generacion. Puedes reintentar el diagrama."
        };
        snapshot.canRetry = Boolean(entry.input);
        snapshot.updatedAt = now();
        recovered = true;
      }
      jobs.set(snapshot.id, snapshot);
      if (entry.input && snapshot.status !== "completed" && snapshot.status !== "cancelled") inputs.set(snapshot.id, entry.input);
    }
    cleanup();
    if (recovered) await persistJobs();
  })();
  return loadPromise;
}

function updateJob(id: string, patch: Partial<DiagramJobSnapshot>) {
  const current = jobs.get(id);
  if (!current) return;
  jobs.set(id, { ...current, ...patch, updatedAt: now() });
  void persistJobs();
}

async function runJob(id: string) {
  const input = inputs.get(id);
  const controller = controllers.get(id);
  if (!input || !controller || controller.signal.aborted) return;
  activeJobs += 1;
  updateJob(id, { status: "running", step: "Generando diagrama", error: undefined, canRetry: false });
  const timeout = setTimeout(() => controller.abort(new Error("DIAGRAM_TIMEOUT")), TIMEOUT_MS);

  try {
    const result = await generateDiagramFromResult(input.filename, input.promptId, controller.signal);
    if (!controller.signal.aborted) {
      inputs.delete(id);
      updateJob(id, { status: "completed", step: "Completado", result, canRetry: false });
      void logJobEvent({ level: "info", jobId: id, jobType: "diagram", status: "completed", step: "Completado" });
    }
  } catch (error) {
    const timedOut = controller.signal.reason instanceof Error && controller.signal.reason.message === "DIAGRAM_TIMEOUT";
    if (controller.signal.aborted && !timedOut) {
      inputs.delete(id);
      updateJob(id, { status: "cancelled", step: "Cancelado", canRetry: false });
    } else {
      const appError = error instanceof AppError ? error : undefined;
      updateJob(id, {
        status: "error",
        step: "Error",
        canRetry: true,
        error: {
          code: timedOut ? "DIAGRAM_TIMEOUT" : appError?.code || "DIAGRAM_FAILED",
          message: timedOut
            ? "La generacion del diagrama ha superado el tiempo maximo."
            : appError?.message || "No se pudo generar el diagrama. Consulta los logs para obtener mas detalles."
        }
      });
      void logJobEvent({ level: "error", jobId: id, jobType: "diagram", status: "error", step: "Error", error });
    }
  } finally {
    clearTimeout(timeout);
    activeJobs -= 1;
    controllers.delete(id);
    await persistJobs();
    drainQueue();
  }
}

function drainQueue() {
  while (activeJobs < MAX_CONCURRENT && queue.length > 0) {
    const id = queue.shift() as string;
    if (jobs.get(id)?.status === "queued") void runJob(id);
  }
}

export async function startDiagramJob(input: DiagramJobInput) {
  await ensureJobsLoaded();
  cleanup();
  if (input.clientRequestId) {
    const existing = [...jobs.values()].find((job) => job.clientRequestId === input.clientRequestId);
    if (existing) return existing;
  }
  if (queue.length >= MAX_QUEUED) throw new AppError("DIAGRAM_QUEUE_FULL", "Hay demasiados diagramas pendientes.", 503);
  const id = randomUUID();
  const createdAt = now();
  jobs.set(id, { id, clientRequestId: input.clientRequestId, status: "queued", step: "En cola", createdAt, updatedAt: createdAt });
  inputs.set(id, input);
  controllers.set(id, new AbortController());
  queue.push(id);
  void logJobEvent({ level: "info", jobId: id, jobType: "diagram", status: "queued", step: "En cola" });
  await persistJobs();
  drainQueue();
  return jobs.get(id) as DiagramJobSnapshot;
}

export async function getDiagramJob(id: string) {
  await ensureJobsLoaded();
  cleanup();
  const job = jobs.get(id);
  if (!job) throw new AppError("DIAGRAM_JOB_NOT_FOUND", "No se encontro el trabajo de diagrama.", 404);
  return job;
}

export async function getDiagramJobByClientRequestId(clientRequestId: string) {
  await ensureJobsLoaded();
  cleanup();
  const job = [...jobs.values()].find((entry) => entry.clientRequestId === clientRequestId);
  if (!job) throw new AppError("DIAGRAM_JOB_NOT_FOUND", "No se encontro el trabajo de diagrama.", 404);
  return job;
}

export async function cancelDiagramJob(id: string) {
  const job = await getDiagramJob(id);
  if (["completed", "error", "cancelled", "interrupted"].includes(job.status)) return job;
  controllers.get(id)?.abort();
  const queueIndex = queue.indexOf(id);
  if (queueIndex >= 0) queue.splice(queueIndex, 1);
  inputs.delete(id);
  updateJob(id, { status: "cancelled", step: "Cancelado", canRetry: false });
  void logJobEvent({ level: "info", jobId: id, jobType: "diagram", status: "cancelled", step: "Cancelado" });
  await persistJobs();
  return getDiagramJob(id);
}

export async function retryDiagramJob(id: string) {
  const job = await getDiagramJob(id);
  const input = inputs.get(id);
  if (!input || (job.status !== "interrupted" && job.status !== "error")) {
    throw new AppError("DIAGRAM_NOT_RETRYABLE", "Este diagrama no se puede reintentar.", 409);
  }
  if (queue.length >= MAX_QUEUED) throw new AppError("DIAGRAM_QUEUE_FULL", "Hay demasiados diagramas pendientes.", 503);
  controllers.set(id, new AbortController());
  updateJob(id, { status: "queued", step: "En cola para reintento", error: undefined, canRetry: false });
  queue.push(id);
  await persistJobs();
  drainQueue();
  return jobs.get(id) as DiagramJobSnapshot;
}

export async function resetDiagramJobStateForTests() {
  await persistChain.catch(() => undefined);
  jobs.clear();
  inputs.clear();
  controllers.clear();
  queue.splice(0, queue.length);
  activeJobs = 0;
  loadPromise = null;
  persistChain = Promise.resolve();
}

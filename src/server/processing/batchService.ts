import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { BatchPreviewResponse, BatchSource, ExistingResultPolicy } from "../../api/types";
import { MAX_BATCH_PROCESSES } from "../../shared/batchLimits";
import { getApiKey, getRootDir, readLocalSettings } from "../config/configService";
import { listNanoGPTSubscriptionModels } from "../config/modelService";
import { NanoGPTApiError } from "../ai/providers/nanogpt";
import { listPrompts } from "../prompts/promptService";
import { atomicWriteJson, readJsonFile } from "../storage/safeStorage";
import { AppError, type PromptDefinition } from "../types";
import { listResultHistory, readResultMetadata } from "../files/fileService";
import {
  prepareVideoForProcessing,
  prepareStoredVideoForProcessing,
  processPreparedVideo,
  type PreparedVideo,
  type ProcessVideoResult
} from "./processingService";
import {
  acquireBatchProcessing,
  getProcessingMode,
  releaseBatchProcessing
} from "./executionCoordinator";
import {
  batchConflictKey,
  buildBatchPreview,
  listBatchLibrary,
  resolveBatchVideos
} from "./batchLibraryService";

export type BatchConcurrencyMode = "conservative" | "automatic" | "fast";
export type BatchStatus = "running" | "paused" | "interrupted" | "cancelling" | "completed" | "partial" | "cancelled";
export type BatchVideoStatus = "queued" | "transcribing" | "ready" | "error" | "cancelled";
export type BatchTaskStatus =
  | "waiting_transcript"
  | "queued"
  | "running"
  | "completed"
  | "error"
  | "blocked"
  | "cancelled"
  | "skipped"
  | "interrupted";

type BatchError = { code?: string; message: string };

export type BatchVideoSnapshot = {
  id: string;
  position: number;
  url: string;
  youtubeVideoId?: string;
  libraryVideoId?: string;
  sourceFilename?: string;
  status: BatchVideoStatus;
  step: string;
  title?: string;
  language?: string;
  transcriptWords?: number;
  transcriptCharacters?: number;
  cached?: boolean;
  error?: BatchError;
};

export type BatchTaskSnapshot = {
  id: string;
  videoId: string;
  modelId: string;
  modelLabel: string;
  modelContextTokens: number | null;
  prompt: PromptDefinition;
  status: BatchTaskStatus;
  step: string;
  attempts: number;
  rateLimitRetries?: number;
  notBefore?: string;
  result?: Pick<ProcessVideoResult, "filename" | "downloadUrl" | "pdfUrl" | "metadata">;
  error?: BatchError;
  createdAt: string;
  updatedAt: string;
};

export type BatchSnapshot = {
  id: string;
  status: BatchStatus;
  concurrencyMode: BatchConcurrencyMode;
  maxConcurrentAnalyses: number;
  continueOnError: boolean;
  reuseExistingResults: boolean;
  source?: BatchSource;
  existingResultPolicy?: ExistingResultPolicy;
  videos: BatchVideoSnapshot[];
  tasks: BatchTaskSnapshot[];
  pauseReason?: string;
  resumeAt?: string;
  createdAt: string;
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
};

export type CreateBatchInput = {
  urls: string[];
  source?: BatchSource;
  libraryVideoIds?: string[];
  modelIds: string[];
  promptIds: string[];
  concurrencyMode: BatchConcurrencyMode;
  continueOnError?: boolean;
  reuseExistingResults?: boolean;
  existingResultPolicy?: ExistingResultPolicy;
};

type StoredBatches = {
  version: 1;
  savedAt: string;
  batches: BatchSnapshot[];
};

const batches = new Map<string, BatchSnapshot>();
const preparedVideos = new Map<string, PreparedVideo>();
const controllers = new Map<string, AbortController>();
const launchTimestamps: number[] = [];
const scheduledDrains = new Map<string, ReturnType<typeof setTimeout>>();
const autoResumeTimers = new Map<string, ReturnType<typeof setTimeout>>();
const reusableResultIndexes = new Map<string, Promise<Map<string, BatchTaskSnapshot["result"]>>>();
const finalizingBatches = new Map<string, Promise<void>>();
let loadPromise: Promise<void> | null = null;
let persistChain = Promise.resolve();
let persistTimer: ReturnType<typeof setTimeout> | undefined;
let persistDirty = false;
let persistWriteCount = 0;

const MAX_URLS = 20;
const MAX_MODELS = 10;
const MAX_PROMPTS = 20;
export const MAX_BATCH_TASKS = MAX_BATCH_PROCESSES;
const MAX_TRANSCRIPT_CONCURRENCY = 2;
const MAX_MODEL_CONCURRENCY = 2;
const MAX_SHORT_RATE_LIMIT_RETRIES = 8;
const PERSIST_DEBOUNCE_MS = 750;
const PERSIST_RETRY_MS = 3_000;
const TERMINAL_BATCH_STATUSES = new Set<BatchStatus>(["completed", "partial", "cancelled"]);
const TERMINAL_TASK_STATUSES = new Set<BatchTaskStatus>(["completed", "error", "blocked", "cancelled", "skipped"]);
const DAILY_LIMIT_CODES = new Set(["daily_rpd_limit_exceeded", "daily_usd_limit_exceeded", "subscription_limit_exceeded"]);

function now() {
  return new Date().toISOString();
}

function getBatchesPath() {
  return process.env.CAPTIONFLOW_BATCH_JOBS_PATH || path.join(getRootDir(), "output", "jobs", "batch-jobs.json");
}

function preparedKey(batchId: string, videoId: string) {
  return `${batchId}:${videoId}`;
}

function concurrencyFor(mode: BatchConcurrencyMode) {
  if (mode === "conservative") return 2;
  if (mode === "fast") return 6;
  return 4;
}

function storedBatchesSnapshot(): StoredBatches {
  return {
    version: 1,
    savedAt: now(),
    batches: [...batches.values()]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, 20)
  };
}

function schedulePersist(delayMs = PERSIST_DEBOUNCE_MS) {
  persistDirty = true;
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = undefined;
    void flushPersistBatches().catch((error) => {
      console.error("No se pudo persistir el estado del lote:", error);
      schedulePersist(PERSIST_RETRY_MS);
    });
  }, delayMs);
}

async function flushPersistBatches() {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = undefined;
  }
  if (!persistDirty) return persistChain;
  const value = storedBatchesSnapshot();
  persistDirty = false;
  persistChain = persistChain.catch(() => undefined).then(() => {
    persistWriteCount += 1;
    return atomicWriteJson(getBatchesPath(), value);
  });
  try {
    await persistChain;
  } catch (error) {
    persistDirty = true;
    throw error;
  }
  if (persistDirty) schedulePersist();
  return persistChain;
}

async function checkpointBatch(batch: BatchSnapshot) {
  try {
    await flushPersistBatches();
    return true;
  } catch (error) {
    Object.assign(batch, {
      status: "paused" as const,
      completedAt: undefined,
      pauseReason: "No se pudo guardar el estado del lote. Revisa la ruta de almacenamiento y reanuda el lote.",
      updatedAt: now()
    });
    console.error("El lote se ha pausado por un error de persistencia:", error);
    schedulePersist(PERSIST_RETRY_MS);
    return false;
  }
}

function updateBatch(batch: BatchSnapshot, patch: Partial<BatchSnapshot>) {
  Object.assign(batch, patch, { updatedAt: now() });
  schedulePersist();
}

function updateVideo(batch: BatchSnapshot, video: BatchVideoSnapshot, patch: Partial<BatchVideoSnapshot>) {
  Object.assign(video, patch);
  batch.updatedAt = now();
  schedulePersist();
}

function updateTask(batch: BatchSnapshot, task: BatchTaskSnapshot, patch: Partial<BatchTaskSnapshot>) {
  Object.assign(task, patch, { updatedAt: now() });
  batch.updatedAt = now();
  schedulePersist();
}

function recoverBatch(batch: BatchSnapshot) {
  if (TERMINAL_BATCH_STATUSES.has(batch.status)) return false;
  batch.status = "interrupted";
  batch.pauseReason = "CaptionFlow se reinicio. Revisa el lote y reanudalo para continuar.";
  batch.resumeAt = undefined;
  batch.updatedAt = now();
  for (const video of batch.videos) {
    const hasPendingTasks = batch.tasks.some(
      (task) => task.videoId === video.id && !TERMINAL_TASK_STATUSES.has(task.status)
    );
    if (!hasPendingTasks) {
      if (video.status !== "error" && video.status !== "cancelled") video.status = "ready";
      continue;
    }
    if (video.status !== "error" && video.status !== "cancelled") {
      video.status = "queued";
      video.step = "Pendiente de recuperar la transcripcion local";
    }
  }
  for (const task of batch.tasks) {
    if (TERMINAL_TASK_STATUSES.has(task.status)) continue;
    task.status = task.status === "running" ? "interrupted" : "waiting_transcript";
    task.step = task.status === "interrupted" ? "Interrumpido por reinicio" : "Esperando transcripcion";
    task.notBefore = undefined;
    task.updatedAt = now();
  }
  acquireBatchProcessing(batch.id);
  return true;
}

export async function ensureBatchServiceLoaded() {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    const stored = await readJsonFile<StoredBatches>(getBatchesPath(), "El registro de lotes");
    if (stored.state === "missing") return;
    if (stored.value.version !== 1 || !Array.isArray(stored.value.batches)) {
      throw new AppError("DATA_CORRUPT", "El registro de lotes no tiene un formato valido.", 500);
    }
    let recovered = false;
    for (const batch of stored.value.batches) {
      if (!batch?.id) continue;
      batches.set(batch.id, batch);
      recovered = recoverBatch(batch) || recovered;
    }
    if (recovered) {
      schedulePersist(0);
      await flushPersistBatches();
    }
  })();
  return loadPromise;
}

function activeBatch() {
  return [...batches.values()].find((batch) => !TERMINAL_BATCH_STATUSES.has(batch.status));
}

function batchOrThrow(id: string) {
  const batch = batches.get(id);
  if (!batch) throw new AppError("BATCH_NOT_FOUND", "No se encontro el lote solicitado.", 404);
  return batch;
}

function errorFrom(value: unknown): BatchError {
  return value instanceof AppError
    ? { code: value.code, message: value.message }
    : { code: "BATCH_TASK_FAILED", message: value instanceof Error ? value.message : "No se pudo completar la tarea." };
}

function isCancelled(value: unknown, signal: AbortSignal) {
  return signal.aborted || (value instanceof AppError && value.code === "PROCESS_CANCELLED");
}

function runningTranscriptCount(batch: BatchSnapshot) {
  return batch.videos.filter((video) => video.status === "transcribing").length;
}

function runningAnalysisCount(batch: BatchSnapshot) {
  return batch.tasks.filter((task) => task.status === "running").length;
}

function runningModelCount(batch: BatchSnapshot, modelId: string) {
  return batch.tasks.filter((task) => task.status === "running" && task.modelId === modelId).length;
}

function launchDelayMs() {
  const current = Date.now();
  while (launchTimestamps.length > 0 && current - launchTimestamps[0] >= 60_000) launchTimestamps.shift();
  const inTenSeconds = launchTimestamps.filter((timestamp) => current - timestamp < 10_000);
  const tenSecondDelay = inTenSeconds.length >= 10 ? 10_000 - (current - inTenSeconds[0]) : 0;
  const minuteDelay = launchTimestamps.length >= 60 ? 60_000 - (current - launchTimestamps[0]) : 0;
  return Math.max(0, tenSecondDelay, minuteDelay);
}

function scheduleDrain(batch: BatchSnapshot, delayMs: number) {
  if (scheduledDrains.has(batch.id)) return;
  const timer = setTimeout(() => {
    scheduledDrains.delete(batch.id);
    drainBatch(batch);
  }, Math.max(25, delayMs));
  scheduledDrains.set(batch.id, timer);
}

function scheduleAutomaticResume(batch: BatchSnapshot, delayMs: number) {
  const existing = autoResumeTimers.get(batch.id);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    autoResumeTimers.delete(batch.id);
    if (batch.status !== "paused" || !batch.resumeAt) return;
    const remainingMs = Date.parse(batch.resumeAt) - Date.now();
    if (remainingMs > 0) {
      scheduleAutomaticResume(batch, remainingMs);
      return;
    }
    updateBatch(batch, { status: "running", pauseReason: undefined, resumeAt: undefined });
    void checkpointBatch(batch).then((persisted) => {
      if (persisted) drainBatch(batch);
    });
  }, Math.min(Math.max(delayMs, 1_000), 2_147_000_000));
  autoResumeTimers.set(batch.id, timer);
}

function markVideoFailure(batch: BatchSnapshot, video: BatchVideoSnapshot, error: BatchError) {
  updateVideo(batch, video, { status: "error", step: "No se pudo obtener la transcripcion", error });
  for (const task of batch.tasks) {
    if (task.videoId !== video.id || TERMINAL_TASK_STATUSES.has(task.status)) continue;
    updateTask(batch, task, { status: "blocked", step: "Bloqueado por la transcripcion", error });
  }
}

async function runTranscript(batch: BatchSnapshot, video: BatchVideoSnapshot) {
  const controller = new AbortController();
  controllers.set(`video:${video.id}`, controller);
  updateVideo(batch, video, { status: "transcribing", step: "Obteniendo transcripcion local", error: undefined });
  try {
    let prepared: PreparedVideo;
    if (video.sourceFilename) {
      try {
        prepared = await prepareStoredVideoForProcessing({
          filename: video.sourceFilename,
          fallbackUrl: video.url,
          onProgress: (step) => updateVideo(batch, video, { step })
        });
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== "FILE_NOT_FOUND") throw error;
        updateVideo(batch, video, { step: "La transcripción histórica no está disponible; recuperando copia local" });
        prepared = await prepareVideoForProcessing({
          youtubeUrl: video.url,
          signal: controller.signal,
          onProgress: (step) => updateVideo(batch, video, { step })
        });
      }
    } else {
      prepared = await prepareVideoForProcessing({
        youtubeUrl: video.url,
        signal: controller.signal,
        onProgress: (step) => updateVideo(batch, video, { step })
      });
    }
    preparedVideos.set(preparedKey(batch.id, video.id), prepared);
    updateVideo(batch, video, {
      status: "ready",
      step: prepared.video.cached ? "Transcripcion local recuperada" : "Transcripcion local obtenida",
      youtubeVideoId: prepared.video.videoId || video.youtubeVideoId,
      title: prepared.video.title,
      language: prepared.video.language,
      transcriptWords: prepared.transcriptWords,
      transcriptCharacters: prepared.video.transcript.length,
      cached: Boolean(prepared.video.cached),
      error: undefined
    });
    for (const task of batch.tasks) {
      if (task.videoId === video.id && ["waiting_transcript", "interrupted"].includes(task.status)) {
        updateTask(batch, task, { status: "queued", step: "En cola", error: undefined });
      }
    }
  } catch (error) {
    if (isCancelled(error, controller.signal) || batch.status === "cancelling") {
      updateVideo(batch, video, { status: "cancelled", step: "Cancelado" });
    } else {
      markVideoFailure(batch, video, errorFrom(error));
      if (!batch.continueOnError) updateBatch(batch, { status: "paused", pauseReason: "El lote se pauso tras un error de transcripcion." });
    }
  } finally {
    controllers.delete(`video:${video.id}`);
    if (await checkpointBatch(batch)) finishOrDrain(batch);
  }
}

function reuseKey(input: {
  transcriptHash: string;
  videoIdentity: string;
  videoTitle: string;
  modelId: string;
  promptId: string;
  promptContent: string;
  temperature: number;
}) {
  return createHash("sha256")
    .update([
      input.transcriptHash,
      input.videoIdentity,
      input.videoTitle,
      input.modelId,
      input.promptId,
      input.promptContent,
      String(input.temperature)
    ].join("\u0000"))
    .digest("hex");
}

function reusableIndex(batch: BatchSnapshot) {
  const existing = reusableResultIndexes.get(batch.id);
  if (existing) return existing;
  const indexPromise = (async () => {
    const index = new Map<string, BatchTaskSnapshot["result"]>();
    const history = await listResultHistory();
    for (const item of history) {
      const metadata = await readResultMetadata(item.filename);
      if (
        metadata.provider !== "nanogpt" ||
        !metadata.transcriptHash ||
        !metadata.model ||
        !metadata.promptId ||
        !metadata.promptContent ||
        typeof metadata.promptTemperature !== "number" ||
        !metadata.videoUrl ||
        typeof metadata.transcriptWords !== "number" ||
        typeof metadata.outputWords !== "number" ||
        !metadata.usageTotals
      ) continue;
      const key = reuseKey({
        transcriptHash: metadata.transcriptHash,
        videoIdentity: metadata.videoId || metadata.videoUrl,
        videoTitle: metadata.videoTitle || metadata.title || "",
        modelId: metadata.model,
        promptId: metadata.promptId,
        promptContent: metadata.promptContent,
        temperature: metadata.promptTemperature
      });
      index.set(key, {
        filename: item.filename,
        downloadUrl: item.downloadUrl,
        pdfUrl: item.pdfUrl,
        metadata: {
          provider: "nanogpt",
          model: metadata.model,
          prompt: metadata.promptName || metadata.promptId,
          title: metadata.videoTitle || metadata.title,
          videoUrl: metadata.videoUrl,
          channelName: metadata.channelName,
          durationSeconds: metadata.durationSeconds,
          durationText: metadata.durationText,
          uploadDate: metadata.uploadDate,
          transcriptLanguage: metadata.transcriptLanguage,
          transcriptWords: metadata.transcriptWords,
          outputWords: metadata.outputWords,
          transcriptRef: metadata.transcriptRef || "",
          transcriptSource: metadata.transcriptSource || "automatic",
          transcriptCached: Boolean(metadata.transcriptCached),
          modelContextTokensUsed: metadata.modelContextTokensUsed ?? null,
          usageTotals: metadata.usageTotals
        }
      });
    }
    return index;
  })();
  reusableResultIndexes.set(batch.id, indexPromise);
  return indexPromise;
}

function pauseForNanoGPT(batch: BatchSnapshot, task: BatchTaskSnapshot, error: NanoGPTApiError) {
  const delay = error.retryAfterMs;
  const isDailyLimit = Boolean(error.providerCode && DAILY_LIMIT_CODES.has(error.providerCode));
  if (isDailyLimit || (delay !== undefined && delay > 60_000)) {
    const resumeAt = delay !== undefined ? new Date(Date.now() + delay).toISOString() : undefined;
    updateTask(batch, task, { status: "queued", step: "En espera del limite de suscripcion", error: errorFrom(error) });
    updateBatch(batch, {
      status: "paused",
      pauseReason: error.message,
      resumeAt
    });
    if (delay !== undefined) scheduleAutomaticResume(batch, delay);
    return;
  }

  const rateLimitRetries = (task.rateLimitRetries || 0) + 1;
  if (rateLimitRetries > MAX_SHORT_RATE_LIMIT_RETRIES) {
    updateTask(batch, task, {
      status: "error",
      step: "Límite de reintentos alcanzado",
      rateLimitRetries,
      error: {
        code: "RATE_LIMIT_RETRIES_EXHAUSTED",
        message: `NanoGPT ha limitado esta tarea ${MAX_SHORT_RATE_LIMIT_RETRIES} veces consecutivas.`
      }
    });
    if (!batch.continueOnError) {
      updateBatch(batch, { status: "paused", pauseReason: "El lote se pausó tras agotar los reintentos por límite de NanoGPT." });
    }
    return;
  }

  const retryDelay = Math.max(1_000, delay || Math.min(30_000, 1_000 * 2 ** Math.min(task.attempts, 5)));
  updateTask(batch, task, {
    status: "queued",
    step: `Reintentando en ${Math.ceil(retryDelay / 1000)} s`,
    rateLimitRetries,
    notBefore: new Date(Date.now() + retryDelay).toISOString(),
    error: errorFrom(error)
  });
  scheduleDrain(batch, retryDelay);
}

async function runAnalysis(batch: BatchSnapshot, task: BatchTaskSnapshot) {
  const prepared = preparedVideos.get(preparedKey(batch.id, task.videoId));
  if (!prepared) {
    updateTask(batch, task, { status: "waiting_transcript", step: "Esperando transcripcion" });
    return;
  }
  const controller = new AbortController();
  controllers.set(`task:${task.id}`, controller);
  launchTimestamps.push(Date.now());
  updateTask(batch, task, {
    status: "running",
    step: "Preparando analisis",
    attempts: task.attempts + 1,
    notBefore: undefined,
    error: undefined
  });
  try {
    if (batch.reuseExistingResults) {
      const existing = (await reusableIndex(batch)).get(reuseKey({
        transcriptHash: prepared.transcriptHash,
        videoIdentity: prepared.video.videoId || prepared.video.url,
        videoTitle: prepared.video.title || "",
        modelId: task.modelId,
        promptId: task.prompt.id,
        promptContent: task.prompt.content,
        temperature: task.prompt.temperature
      }));
      if (existing) {
        updateTask(batch, task, { status: "completed", step: "Reutilizado del historial", result: existing, error: undefined });
        return;
      }
    }
    const result = await processPreparedVideo({
      prepared,
      provider: "nanogpt",
      model: task.modelId,
      prompt: task.prompt,
      modelContextTokens: task.modelContextTokens,
      resultKey: task.id.slice(0, 8),
      signal: controller.signal,
      onProgress: (step) => updateTask(batch, task, { step })
    });
    updateTask(batch, task, {
      status: "completed",
      step: "Completado",
      result: {
        filename: result.filename,
        downloadUrl: result.downloadUrl,
        pdfUrl: result.pdfUrl,
        metadata: result.metadata
      },
      error: undefined
    });
  } catch (error) {
    if (isCancelled(error, controller.signal) || batch.status === "cancelling") {
      updateTask(batch, task, { status: "cancelled", step: "Cancelado" });
    } else if (error instanceof NanoGPTApiError && error.providerStatus === 429) {
      pauseForNanoGPT(batch, task, error);
    } else if (error instanceof NanoGPTApiError && [401, 402, 403].includes(error.providerStatus)) {
      updateTask(batch, task, { status: "queued", step: "Esperando suscripcion", error: errorFrom(error) });
      updateBatch(batch, { status: "paused", pauseReason: error.message });
    } else {
      const appError = error instanceof AppError ? error : undefined;
      updateTask(batch, task, {
        status: appError?.code === "TOKEN_LIMIT_EXCEEDED" || appError?.code === "UNKNOWN_LIMITS" ? "blocked" : "error",
        step: appError?.code === "TOKEN_LIMIT_EXCEEDED" ? "Bloqueado por limite de contexto" : "Error",
        error: errorFrom(error)
      });
      if (!batch.continueOnError) updateBatch(batch, { status: "paused", pauseReason: "El lote se pauso tras un error de analisis." });
    }
  } finally {
    controllers.delete(`task:${task.id}`);
    if (await checkpointBatch(batch)) finishOrDrain(batch);
  }
}

function finalizeBatch(batch: BatchSnapshot) {
  const existing = finalizingBatches.get(batch.id);
  if (existing) return existing;
  const finalization = (async () => {
    if (batch.status === "cancelling") {
      updateBatch(batch, { status: "cancelled", completedAt: now(), pauseReason: undefined, resumeAt: undefined });
    } else {
      const hasFailures = batch.videos.some((video) => video.status === "error") || batch.tasks.some((task) => ["error", "blocked"].includes(task.status));
      updateBatch(batch, { status: hasFailures ? "partial" : "completed", completedAt: now(), pauseReason: undefined, resumeAt: undefined });
    }
    if (!(await checkpointBatch(batch))) return;
    releaseBatchProcessing(batch.id);
    preparedVideos.forEach((_value, key) => {
      if (key.startsWith(`${batch.id}:`)) preparedVideos.delete(key);
    });
    const drainTimer = scheduledDrains.get(batch.id);
    if (drainTimer) clearTimeout(drainTimer);
    scheduledDrains.delete(batch.id);
    const resumeTimer = autoResumeTimers.get(batch.id);
    if (resumeTimer) clearTimeout(resumeTimer);
    autoResumeTimers.delete(batch.id);
    reusableResultIndexes.delete(batch.id);
  })().finally(() => finalizingBatches.delete(batch.id));
  finalizingBatches.set(batch.id, finalization);
  return finalization;
}

function finishOrDrain(batch: BatchSnapshot) {
  const hasRunning = runningTranscriptCount(batch) > 0 || runningAnalysisCount(batch) > 0;
  if (batch.status === "cancelling") {
    if (!hasRunning) return finalizeBatch(batch);
    return;
  }
  if (batch.status !== "running") return;
  const videosDone = batch.videos.every((video) => ["ready", "error", "cancelled"].includes(video.status));
  const tasksDone = batch.tasks.every((task) => TERMINAL_TASK_STATUSES.has(task.status));
  if (videosDone && tasksDone && !hasRunning) {
    return finalizeBatch(batch);
  }
  drainBatch(batch);
}

function drainBatch(batch: BatchSnapshot) {
  if (batch.status !== "running") return;
  while (runningTranscriptCount(batch) < MAX_TRANSCRIPT_CONCURRENCY) {
    const video = batch.videos.find((candidate) => candidate.status === "queued");
    if (!video) break;
    void runTranscript(batch, video);
  }

  while (runningAnalysisCount(batch) < batch.maxConcurrentAnalyses) {
    const delay = launchDelayMs();
    if (delay > 0) {
      scheduleDrain(batch, delay);
      break;
    }
    const current = Date.now();
    const task = batch.tasks.find((candidate) => {
      if (candidate.status !== "queued") return false;
      if (candidate.notBefore && Date.parse(candidate.notBefore) > current) return false;
      return runningModelCount(batch, candidate.modelId) < MAX_MODEL_CONCURRENCY;
    });
    if (!task) {
      const futureTimes = batch.tasks
        .filter((candidate) => candidate.status === "queued" && candidate.notBefore)
        .map((candidate) => Date.parse(candidate.notBefore as string))
        .filter((timestamp) => timestamp > current);
      if (futureTimes.length > 0) scheduleDrain(batch, Math.min(...futureTimes) - current);
      break;
    }
    void runAnalysis(batch, task);
  }
}

function publicBatch(batch: BatchSnapshot) {
  const counts = {
    videos: batch.videos.length,
    videosReady: batch.videos.filter((video) => video.status === "ready").length,
    total: batch.tasks.length,
    completed: batch.tasks.filter((task) => task.status === "completed").length,
    running: batch.tasks.filter((task) => task.status === "running").length,
    queued: batch.tasks.filter((task) => ["waiting_transcript", "queued", "interrupted"].includes(task.status)).length,
    failed: batch.tasks.filter((task) => ["error", "blocked"].includes(task.status)).length,
    cancelled: batch.tasks.filter((task) => task.status === "cancelled").length,
    skipped: batch.tasks.filter((task) => task.status === "skipped").length
  };
  return {
    ...batch,
    videos: batch.videos.map(({ sourceFilename: _sourceFilename, ...video }) => video),
    tasks: batch.tasks.map(({ prompt, ...task }) => ({ ...task, promptId: prompt.id, promptName: prompt.name })),
    counts
  };
}

export async function getNanoGPTSubscriptionStatus() {
  const settings = await readLocalSettings();
  if (settings.activeProvider !== "nanogpt") {
    return { available: false, active: false, reason: "Selecciona NanoGPT como proveedor activo." };
  }
  const apiKey = getApiKey("nanogpt");
  if (!apiKey) return { available: false, active: false, reason: "Configura la API key de NanoGPT." };
  try {
    const response = await fetch("https://nano-gpt.com/api/subscription/v1/usage", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(15_000)
    });
    const data = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) {
      const error = data.error as { message?: string } | undefined;
      return { available: true, active: false, reason: error?.message || `NanoGPT devolvio HTTP ${response.status}.` };
    }
    return { available: true, ...data, active: data.active === true };
  } catch (error) {
    return { available: true, active: false, reason: error instanceof Error ? error.message : "No se pudo validar la suscripcion." };
  }
}

async function assertSubscriptionReady() {
  const status = await getNanoGPTSubscriptionStatus();
  if (!status.available || !status.active) {
    throw new AppError(
      "BATCH_SUBSCRIPTION_REQUIRED",
      typeof status.reason === "string" ? status.reason : "Se requiere una suscripcion activa de NanoGPT.",
      409
    );
  }
  return status;
}

async function assertBatchProvider() {
  const settings = await readLocalSettings();
  if (settings.activeProvider !== "nanogpt") {
    throw new AppError("BATCH_SUBSCRIPTION_REQUIRED", "El procesamiento por lotes solo esta disponible con NanoGPT activo.", 409);
  }
}

async function resolveBatchPlan(input: CreateBatchInput) {
  const resolvedVideos = await resolveBatchVideos(input);
  if (resolvedVideos.length === 0 || resolvedVideos.length > MAX_URLS) {
    throw new AppError("VALIDATION_ERROR", `Introduce entre 1 y ${MAX_URLS} videos unicos.`, 400);
  }
  const uniqueModelIds = [...new Set(input.modelIds)];
  const uniquePromptIds = [...new Set(input.promptIds)];
  const taskCount = resolvedVideos.length * uniqueModelIds.length * uniquePromptIds.length;
  if (taskCount === 0 || taskCount > MAX_BATCH_TASKS) {
    throw new AppError("VALIDATION_ERROR", `El lote debe contener entre 1 y ${MAX_BATCH_TASKS} procesos en total.`, 400);
  }
  const models = await listNanoGPTSubscriptionModels();
  const prompts = await listPrompts();
  const selectedModels = uniqueModelIds.map((id) => {
    const model = models.find((candidate) => candidate.id === id);
    if (!model) throw new AppError("VALIDATION_ERROR", `El modelo ${id} no esta incluido en la suscripcion activa.`, 400);
    return model;
  });
  const selectedPrompts = uniquePromptIds.map((id) => {
    const prompt = prompts.find((candidate) => candidate.id === id);
    if (!prompt) throw new AppError("PROMPT_NOT_FOUND", `No se encontro el prompt ${id}.`, 404);
    return { ...prompt };
  });
  return {
    resolvedVideos,
    selectedModels,
    selectedPrompts,
    preview: buildBatchPreview(resolvedVideos, selectedModels.map((model) => model.id), selectedPrompts)
  };
}

export async function getBatchLibrary() {
  return listBatchLibrary();
}

export async function previewBatch(input: CreateBatchInput): Promise<BatchPreviewResponse> {
  await ensureBatchServiceLoaded();
  await assertBatchProvider();
  return (await resolveBatchPlan(input)).preview;
}

export async function createBatch(input: CreateBatchInput) {
  await ensureBatchServiceLoaded();
  if (activeBatch()) throw new AppError("BATCH_ALREADY_ACTIVE", "Ya hay un lote activo.", 409);
  await assertBatchProvider();
  await assertSubscriptionReady();
  const { resolvedVideos, selectedModels, selectedPrompts, preview } = await resolveBatchPlan(input);
  let existingResultPolicy = input.existingResultPolicy;
  if (!existingResultPolicy && input.reuseExistingResults) existingResultPolicy = "skip";
  if (preview.existingCombinations > 0 && !existingResultPolicy) {
    throw new AppError(
      "BATCH_EXISTING_RESULTS_CONFIRMATION_REQUIRED",
      `${preview.existingCombinations} combinaciones ya existen. Confirma si quieres reprocesarlas u omitirlas.`,
      409
    );
  }
  const effectivePolicy: ExistingResultPolicy = existingResultPolicy || "reprocess";
  const existingKeys = new Set(preview.conflicts.map((conflict) => batchConflictKey(conflict.videoId, conflict.modelId, conflict.promptId)));

  const id = randomUUID();
  const timestamp = now();
  const videoPairs = resolvedVideos.map((resolved, index) => {
    const snapshot: BatchVideoSnapshot = {
      id: randomUUID(),
      position: index + 1,
      url: resolved.url,
      youtubeVideoId: resolved.youtubeVideoId,
      libraryVideoId: resolved.libraryVideoId,
      sourceFilename: resolved.sourceFilename,
      title: resolved.title,
      language: resolved.transcriptLanguage,
      status: "queued",
      step: "En cola para transcripcion local"
    };
    return { resolved, snapshot };
  });
  const videos = videoPairs.map((pair) => pair.snapshot);
  const tasks: BatchTaskSnapshot[] = videoPairs.flatMap(({ resolved, snapshot: video }) =>
    selectedPrompts.flatMap((prompt) => selectedModels.map((model) => {
      const exists = Boolean(resolved.libraryVideoId && existingKeys.has(batchConflictKey(resolved.libraryVideoId, model.id, prompt.id)));
      const skipped = effectivePolicy === "skip" && exists;
      return {
        id: randomUUID(),
        videoId: video.id,
        modelId: model.id,
        modelLabel: model.label,
        modelContextTokens: model.limits?.maxInputTokens ?? model.contextTokens ?? null,
        prompt: { ...prompt },
        status: skipped ? "skipped" as const : "waiting_transcript" as const,
        step: skipped ? "Omitido: la combinación ya existe" : "Esperando transcripcion",
        attempts: 0,
        rateLimitRetries: 0,
        createdAt: timestamp,
        updatedAt: timestamp
      };
    }))
  );
  for (const video of videos) {
    const videoTasks = tasks.filter((task) => task.videoId === video.id);
    if (videoTasks.length > 0 && videoTasks.every((task) => task.status === "skipped")) {
      video.status = "ready";
      video.step = "Sin procesar: todas las combinaciones ya existen";
      video.cached = true;
    }
  }
  const batch: BatchSnapshot = {
    id,
    status: "running",
    concurrencyMode: input.concurrencyMode,
    maxConcurrentAnalyses: concurrencyFor(input.concurrencyMode),
    continueOnError: input.continueOnError !== false,
    reuseExistingResults: false,
    source: input.source || "youtube_urls",
    existingResultPolicy: effectivePolicy,
    videos,
    tasks,
    createdAt: timestamp,
    startedAt: timestamp,
    updatedAt: timestamp
  };
  const finalSettings = await readLocalSettings();
  if (finalSettings.activeProvider !== "nanogpt") {
    throw new AppError("BATCH_SUBSCRIPTION_REQUIRED", "NanoGPT debe seguir activo al iniciar el lote.", 409);
  }
  acquireBatchProcessing(id);
  try {
    batches.set(id, batch);
    schedulePersist(0);
    await flushPersistBatches();
    const finalization = finishOrDrain(batch);
    if (finalization) await finalization;
    return publicBatch(batch);
  } catch (error) {
    batches.delete(id);
    releaseBatchProcessing(id);
    throw error;
  }
}

export async function getBatch(id: string) {
  await ensureBatchServiceLoaded();
  return publicBatch(batchOrThrow(id));
}

export async function getCurrentBatch() {
  await ensureBatchServiceLoaded();
  const batch = activeBatch() || [...batches.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  return { batch: batch ? publicBatch(batch) : null, processingMode: getProcessingMode() };
}

export async function pauseBatch(id: string) {
  await ensureBatchServiceLoaded();
  const batch = batchOrThrow(id);
  if (batch.status !== "running") throw new AppError("BATCH_NOT_RETRYABLE", "Solo se puede pausar un lote en ejecucion.", 409);
  updateBatch(batch, { status: "paused", pauseReason: "Pausado por el usuario.", resumeAt: undefined });
  await checkpointBatch(batch);
  return publicBatch(batch);
}

export async function resumeBatch(id: string) {
  await ensureBatchServiceLoaded();
  const batch = batchOrThrow(id);
  if (batch.status !== "paused" && batch.status !== "interrupted") {
    throw new AppError("BATCH_NOT_RETRYABLE", "Este lote no se puede reanudar.", 409);
  }
  if (batch.resumeAt && Date.parse(batch.resumeAt) > Date.now()) {
    throw new AppError("RATE_LIMITED", `NanoGPT ha indicado que el lote debe esperar hasta ${batch.resumeAt}.`, 429);
  }
  acquireBatchProcessing(batch.id);
  if (batch.status === "interrupted") {
    for (const video of batch.videos) {
      if (video.status !== "error" && video.status !== "cancelled") {
        video.status = "queued";
        video.step = "Recuperando transcripcion local";
      }
    }
    for (const task of batch.tasks) {
      if (["interrupted", "queued", "waiting_transcript"].includes(task.status)) {
        task.status = "waiting_transcript";
        task.step = "Esperando transcripcion";
      }
    }
  }
  updateBatch(batch, { status: "running", pauseReason: undefined, resumeAt: undefined });
  if (await checkpointBatch(batch)) drainBatch(batch);
  return publicBatch(batch);
}

export async function cancelBatch(id: string) {
  await ensureBatchServiceLoaded();
  const batch = batchOrThrow(id);
  if (TERMINAL_BATCH_STATUSES.has(batch.status)) return publicBatch(batch);
  updateBatch(batch, { status: "cancelling", pauseReason: undefined, resumeAt: undefined });
  for (const [key, controller] of controllers) {
    if (key.startsWith("video:") || key.startsWith("task:")) controller.abort();
  }
  for (const video of batch.videos) {
    if (video.status === "queued") updateVideo(batch, video, { status: "cancelled", step: "Cancelado" });
  }
  for (const task of batch.tasks) {
    if (["waiting_transcript", "queued", "interrupted"].includes(task.status)) {
      updateTask(batch, task, { status: "cancelled", step: "Cancelado" });
    }
  }
  const finalization = finishOrDrain(batch);
  if (finalization) await finalization;
  else await checkpointBatch(batch);
  return publicBatch(batch);
}

export async function retryFailedBatchTasks(id: string) {
  await ensureBatchServiceLoaded();
  const batch = batchOrThrow(id);
  if (!TERMINAL_BATCH_STATUSES.has(batch.status)) {
    throw new AppError("BATCH_NOT_RETRYABLE", "Espera a que el lote termine antes de reintentar.", 409);
  }
  const failedTasks = batch.tasks.filter((task) => ["error", "blocked"].includes(task.status));
  const failedVideos = batch.videos.filter((video) => video.status === "error");
  if (failedTasks.length === 0 && failedVideos.length === 0) {
    throw new AppError("BATCH_NOT_RETRYABLE", "El lote no contiene tareas fallidas.", 409);
  }
  acquireBatchProcessing(batch.id);
  const videosToReload = new Set([...failedVideos.map((video) => video.id), ...failedTasks.map((task) => task.videoId)]);
  for (const video of batch.videos) {
    if (!videosToReload.has(video.id)) continue;
    updateVideo(batch, video, { status: "queued", step: "En cola para reintento", error: undefined });
    preparedVideos.delete(preparedKey(batch.id, video.id));
  }
  for (const task of failedTasks) {
    updateTask(batch, task, {
      status: "waiting_transcript",
      step: "Esperando transcripcion",
      error: undefined,
      notBefore: undefined,
      rateLimitRetries: 0
    });
  }
  updateBatch(batch, { status: "running", completedAt: undefined, pauseReason: undefined, resumeAt: undefined });
  if (await checkpointBatch(batch)) drainBatch(batch);
  return publicBatch(batch);
}

export function validateBatchInput(input: CreateBatchInput) {
  const source = input.source || "youtube_urls";
  if (source !== "youtube_urls" && source !== "library") {
    throw new AppError("VALIDATION_ERROR", "El origen del lote no es válido.", 400);
  }
  const selectedVideos = source === "library" ? input.libraryVideoIds : input.urls;
  if (!Array.isArray(selectedVideos) || selectedVideos.length === 0 || selectedVideos.length > MAX_URLS) {
    throw new AppError("VALIDATION_ERROR", `Selecciona entre 1 y ${MAX_URLS} vídeos.`, 400);
  }
  if (!Array.isArray(input.modelIds) || input.modelIds.length === 0 || input.modelIds.length > MAX_MODELS) {
    throw new AppError("VALIDATION_ERROR", `Selecciona entre 1 y ${MAX_MODELS} modelos.`, 400);
  }
  if (!Array.isArray(input.promptIds) || input.promptIds.length === 0 || input.promptIds.length > MAX_PROMPTS) {
    throw new AppError("VALIDATION_ERROR", `Selecciona entre 1 y ${MAX_PROMPTS} prompts.`, 400);
  }
  if (!["conservative", "automatic", "fast"].includes(input.concurrencyMode)) {
    throw new AppError("VALIDATION_ERROR", "El modo de concurrencia no es valido.", 400);
  }
  if (input.existingResultPolicy && !["reprocess", "skip"].includes(input.existingResultPolicy)) {
    throw new AppError("VALIDATION_ERROR", "La política para resultados existentes no es válida.", 400);
  }
  const taskCount = new Set(selectedVideos).size * new Set(input.modelIds).size * new Set(input.promptIds).size;
  if (taskCount > MAX_BATCH_TASKS) {
    throw new AppError("VALIDATION_ERROR", `El lote no puede superar ${MAX_BATCH_TASKS} procesos en total.`, 400);
  }
  return input;
}

export async function resetBatchServiceForTests() {
  await persistChain.catch(() => undefined);
  if (persistTimer) clearTimeout(persistTimer);
  for (const timer of scheduledDrains.values()) clearTimeout(timer);
  for (const timer of autoResumeTimers.values()) clearTimeout(timer);
  for (const controller of controllers.values()) controller.abort();
  for (const batch of batches.values()) releaseBatchProcessing(batch.id);
  batches.clear();
  preparedVideos.clear();
  controllers.clear();
  launchTimestamps.splice(0, launchTimestamps.length);
  scheduledDrains.clear();
  autoResumeTimers.clear();
  reusableResultIndexes.clear();
  finalizingBatches.clear();
  loadPromise = null;
  persistChain = Promise.resolve();
  persistTimer = undefined;
  persistDirty = false;
  persistWriteCount = 0;
}

export function getBatchPersistenceWriteCountForTests() {
  return persistWriteCount;
}

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { AppError } from "../types";
import { getProcessingMode, resetExecutionCoordinatorForTests } from "./executionCoordinator";
import {
  cancelBatch,
  getBatchPersistenceWriteCountForTests,
  getCurrentBatch,
  resetBatchServiceForTests,
  validateBatchInput
} from "./batchService";

test("recovers an active batch as interrupted and keeps manual processing locked", async (context) => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "captionflow-batches-"));
  const batchesPath = path.join(tempDir, "batches.json");
  process.env.CAPTIONFLOW_BATCH_JOBS_PATH = batchesPath;
  await resetBatchServiceForTests();
  resetExecutionCoordinatorForTests();
  const timestamp = new Date().toISOString();
  await fs.writeFile(batchesPath, JSON.stringify({
    version: 1,
    savedAt: timestamp,
    batches: [{
      id: "batch-recovery",
      status: "running",
      concurrencyMode: "automatic",
      maxConcurrentAnalyses: 4,
      continueOnError: true,
      reuseExistingResults: false,
      videos: [
        { id: "video-1", position: 1, url: "https://youtu.be/DpP2tq74gf4", status: "transcribing", step: "Obteniendo" },
        { id: "video-skipped", position: 2, url: "https://youtu.be/HwYrJTroUGg", status: "ready", step: "Sin procesar: combinación existente" }
      ],
      tasks: [...Array.from({ length: 200 }, (_, index) => ({
        id: `task-${index}`,
        videoId: "video-1",
        modelId: "model-a",
        modelLabel: "Model A",
        modelContextTokens: 100_000,
        prompt: {
          id: "prompt-a",
          name: "Prompt A",
          description: "",
          outputFilenamePrefix: "prompt-a",
          temperature: 0.3,
          content: "Prompt"
        },
        status: "waiting_transcript",
        step: "Esperando",
        attempts: 0,
        createdAt: timestamp,
        updatedAt: timestamp
      })), {
        id: "task-skipped",
        videoId: "video-skipped",
        modelId: "model-a",
        modelLabel: "Model A",
        modelContextTokens: 100_000,
        prompt: {
          id: "prompt-a",
          name: "Prompt A",
          description: "",
          outputFilenamePrefix: "prompt-a",
          temperature: 0.3,
          content: "Prompt"
        },
        status: "skipped",
        step: "Omitido: la combinación ya existe",
        attempts: 0,
        createdAt: timestamp,
        updatedAt: timestamp
      }],
      createdAt: timestamp,
      startedAt: timestamp,
      updatedAt: timestamp
    }]
  }), "utf8");

  context.after(async () => {
    await resetBatchServiceForTests();
    resetExecutionCoordinatorForTests();
    delete process.env.CAPTIONFLOW_BATCH_JOBS_PATH;
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  const current = await getCurrentBatch();
  assert.equal(current.batch?.status, "interrupted");
  assert.equal(current.batch?.videos[0].status, "queued");
  assert.equal(current.batch?.videos[1].status, "ready");
  assert.equal(current.batch?.tasks.at(-1)?.status, "skipped");
  assert.deepEqual(getProcessingMode(), { mode: "batch", manualJobs: 0, batchId: "batch-recovery" });

  const writesBeforeCancel = getBatchPersistenceWriteCountForTests();
  const cancelled = await cancelBatch("batch-recovery");
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.counts.cancelled, 200);
  assert.equal(cancelled.counts.skipped, 1);
  assert.equal(getBatchPersistenceWriteCountForTests() - writesBeforeCancel, 1);
  assert.equal(getProcessingMode().mode, "idle");
});

test("validates bounded batch dimensions and known concurrency modes", () => {
  assert.doesNotThrow(() => validateBatchInput({
    urls: ["https://youtu.be/DpP2tq74gf4"],
    modelIds: ["model-a"],
    promptIds: ["prompt-a"],
    concurrencyMode: "automatic"
  }));
  assert.throws(
    () => validateBatchInput({ urls: [], modelIds: ["model-a"], promptIds: ["prompt-a"], concurrencyMode: "automatic" }),
    (error: unknown) => error instanceof AppError && error.code === "VALIDATION_ERROR"
  );
  assert.doesNotThrow(() => validateBatchInput({
    urls: Array.from({ length: 20 }, (_, index) => `https://youtu.be/video-${index}`),
    modelIds: Array.from({ length: 10 }, (_, index) => `model-${index}`),
    promptIds: ["prompt-a"],
    concurrencyMode: "automatic"
  }));
  assert.throws(
    () => validateBatchInput({
      urls: Array.from({ length: 20 }, (_, index) => `https://youtu.be/video-${index}`),
      modelIds: Array.from({ length: 10 }, (_, index) => `model-${index}`),
      promptIds: ["prompt-a", "prompt-b"],
      concurrencyMode: "automatic"
    }),
    (error: unknown) => error instanceof AppError && error.code === "VALIDATION_ERROR" && /200 procesos/.test(error.message)
  );
  assert.doesNotThrow(() => validateBatchInput({
    source: "library",
    urls: [],
    libraryVideoIds: Array.from({ length: 20 }, (_, index) => `stored-video-${index}`),
    modelIds: Array.from({ length: 10 }, (_, index) => `model-${index}`),
    promptIds: ["prompt-a"],
    concurrencyMode: "automatic",
    existingResultPolicy: "skip"
  }));
  assert.throws(
    () => validateBatchInput({
      source: "library",
      urls: [],
      libraryVideoIds: Array.from({ length: 20 }, (_, index) => `stored-video-${index}`),
      modelIds: Array.from({ length: 10 }, (_, index) => `model-${index}`),
      promptIds: ["prompt-a", "prompt-b"],
      concurrencyMode: "automatic"
    }),
    (error: unknown) => error instanceof AppError && error.code === "VALIDATION_ERROR" && /200 procesos/.test(error.message)
  );
});

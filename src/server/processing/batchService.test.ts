import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { AppError } from "../types";
import { getProcessingMode, resetExecutionCoordinatorForTests } from "./executionCoordinator";
import { cancelBatch, getCurrentBatch, resetBatchServiceForTests, validateBatchInput } from "./batchService";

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
      videos: [{ id: "video-1", position: 1, url: "https://youtu.be/DpP2tq74gf4", status: "transcribing", step: "Obteniendo" }],
      tasks: [],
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
  assert.deepEqual(getProcessingMode(), { mode: "batch", manualJobs: 0, batchId: "batch-recovery" });

  const cancelled = await cancelBatch("batch-recovery");
  assert.equal(cancelled.status, "cancelled");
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
});

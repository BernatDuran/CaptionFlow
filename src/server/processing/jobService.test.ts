import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { cancelProcessJob, getProcessJob, getProcessJobByClientRequestId, resetProcessJobStateForTests, startProcessJob } from "./jobService";

test("cancels running and queued jobs without waiting for their work to finish", async (context) => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "captionflow-jobs-"));
  process.env.CAPTIONFLOW_PROCESS_JOBS_PATH = path.join(tempDir, "jobs.json");
  context.after(async () => {
    await resetProcessJobStateForTests();
    delete process.env.CAPTIONFLOW_PROCESS_JOBS_PATH;
    await fs.rm(tempDir, { recursive: true, force: true });
  });
  const jobs = await Promise.all(Array.from({ length: 3 }, () => startProcessJob({ youtubeUrl: "invalid", promptId: "summary" })));
  for (const job of jobs) await cancelProcessJob(job.id);
  for (const job of jobs) {
    const snapshot = await getProcessJob(job.id);
    assert.equal(snapshot.status, "cancelled");
    assert.equal(snapshot.step, "Cancelado");
  }
});

test("recovers a persisted running job as safely retryable after a restart", async (context) => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "captionflow-recovery-"));
  const jobsPath = path.join(tempDir, "jobs.json");
  await resetProcessJobStateForTests();
  process.env.CAPTIONFLOW_PROCESS_JOBS_PATH = jobsPath;
  const timestamp = new Date().toISOString();
  await fs.writeFile(jobsPath, JSON.stringify({
    version: 1,
    savedAt: timestamp,
    jobs: [{
      snapshot: {
        id: "persisted-job",
        status: "running",
        step: "Generando documento (4/6)",
        phase: "generation",
        createdAt: timestamp,
        updatedAt: timestamp
      },
      input: { youtubeUrl: "https://www.youtube.com/watch?v=abcdefghijk", promptId: "summary" }
    }]
  }), "utf8");
  context.after(async () => {
    await resetProcessJobStateForTests();
    delete process.env.CAPTIONFLOW_PROCESS_JOBS_PATH;
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  const recovered = await getProcessJob("persisted-job");
  assert.equal(recovered.status, "interrupted");
  assert.equal(recovered.canRetry, true);
  assert.equal(recovered.error?.code, "PROCESS_INTERRUPTED");
});

test("returns the same process for a repeated client request id", async (context) => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "captionflow-idempotency-"));
  process.env.CAPTIONFLOW_PROCESS_JOBS_PATH = path.join(tempDir, "jobs.json");
  await resetProcessJobStateForTests();
  context.after(async () => {
    await resetProcessJobStateForTests();
    delete process.env.CAPTIONFLOW_PROCESS_JOBS_PATH;
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  const input = { youtubeUrl: "invalid", promptId: "summary", clientRequestId: "request-123" };
  const first = await startProcessJob(input);
  const repeated = await startProcessJob(input);
  assert.equal(repeated.id, first.id);
  assert.equal((await getProcessJobByClientRequestId("request-123")).id, first.id);
  await cancelProcessJob(first.id);
});

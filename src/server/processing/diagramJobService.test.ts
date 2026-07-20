import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { cancelDiagramJob, getDiagramJob, getDiagramJobByClientRequestId, resetDiagramJobStateForTests, startDiagramJob } from "./diagramJobService";

test("queues diagram work and exposes a cancellable job contract", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "captionflow-diagram-job-"));
  process.env.CAPTIONFLOW_DIAGRAM_JOBS_PATH = path.join(dir, "jobs.json");
  await resetDiagramJobStateForTests();
  const job = await startDiagramJob({ filename: "missing-result.md", promptId: "flowchart" });
  const cancelled = await cancelDiagramJob(job.id);
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.step, "Cancelado");
  assert.equal((await getDiagramJob(job.id)).status, "cancelled");
  await resetDiagramJobStateForTests();
  delete process.env.CAPTIONFLOW_DIAGRAM_JOBS_PATH;
});

test("recovers a persisted diagram as retryable after restart", async (context) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "captionflow-diagram-recovery-"));
  const jobsPath = path.join(dir, "jobs.json");
  process.env.CAPTIONFLOW_DIAGRAM_JOBS_PATH = jobsPath;
  await resetDiagramJobStateForTests();
  const timestamp = new Date().toISOString();
  await fs.writeFile(jobsPath, JSON.stringify({
    version: 1,
    savedAt: timestamp,
    jobs: [{
      snapshot: { id: "diagram-persisted", status: "running", step: "Generando diagrama", createdAt: timestamp, updatedAt: timestamp },
      input: { filename: "result.md", promptId: "flowchart" }
    }]
  }), "utf8");
  context.after(async () => {
    await resetDiagramJobStateForTests();
    delete process.env.CAPTIONFLOW_DIAGRAM_JOBS_PATH;
    await fs.rm(dir, { recursive: true, force: true });
  });

  const recovered = await getDiagramJob("diagram-persisted");
  assert.equal(recovered.status, "interrupted");
  assert.equal(recovered.canRetry, true);
  assert.equal(recovered.error?.code, "DIAGRAM_INTERRUPTED");
});

test("returns the same diagram job for a repeated client request id", async (context) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "captionflow-diagram-idempotency-"));
  process.env.CAPTIONFLOW_DIAGRAM_JOBS_PATH = path.join(dir, "jobs.json");
  await resetDiagramJobStateForTests();
  context.after(async () => {
    await resetDiagramJobStateForTests();
    delete process.env.CAPTIONFLOW_DIAGRAM_JOBS_PATH;
    await fs.rm(dir, { recursive: true, force: true });
  });

  const input = { filename: "missing-result.md", promptId: "flowchart", clientRequestId: "diagram-request-123" };
  const first = await startDiagramJob(input);
  const repeated = await startDiagramJob(input);

  assert.equal(repeated.id, first.id);
  assert.equal((await getDiagramJobByClientRequestId(input.clientRequestId)).id, first.id);
  await cancelDiagramJob(first.id);
});

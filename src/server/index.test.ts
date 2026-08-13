import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { AddressInfo } from "node:net";
import { resetBatchServiceForTests } from "./processing/batchService";
import {
  acquireManualProcessing,
  releaseManualProcessing,
  resetExecutionCoordinatorForTests
} from "./processing/executionCoordinator";

process.env.NODE_ENV = "test";

test("API rejects invalid process payloads with a stable error contract", async () => {
  const { app } = await import("./index");
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as AddressInfo;
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/process`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ youtubeUrl: 42, promptId: "summary" })
    });
    assert.equal(response.status, 400);
    const payload = await response.json() as { error: { code: string; message: string } };
    assert.equal(payload.error.code, "VALIDATION_ERROR");
    assert.match(payload.error.message, /URL de YouTube/);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("API blocks processing configuration changes while an execution is active", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "captionflow-settings-lock-"));
  process.env.CAPTIONFLOW_BATCH_JOBS_PATH = path.join(tempDir, "batches.json");
  await resetBatchServiceForTests();
  resetExecutionCoordinatorForTests();
  acquireManualProcessing("manual-settings-lock");

  const { app } = await import("./index");
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as AddressInfo;
  const request = (pathname: string, body?: unknown) => fetch(`http://127.0.0.1:${address.port}${pathname}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body || {})
  });

  try {
    const activeModelResponse = await fetch(`http://127.0.0.1:${address.port}/api/settings/active-model`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "nanogpt", modelId: "model-a" })
    });
    assert.equal(activeModelResponse.status, 409);

    const favoritesResponse = await fetch(`http://127.0.0.1:${address.port}/api/settings/favorites`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ favoriteModels: [] })
    });
    assert.equal(favoritesResponse.status, 409);

    const settingsResponse = await request("/api/settings", {
      activeProvider: "nanogpt",
      selectedModels: { nanogpt: "model-a" },
      favoriteModels: [],
      minimumModelContextTokens: 0,
      analyticsEnabled: false
    });
    assert.equal(settingsResponse.status, 409);

    const restartResponse = await request("/api/restart");
    assert.equal(restartResponse.status, 409);
    const payload = await restartResponse.json() as { error: { code: string } };
    assert.equal(payload.error.code, "PROCESS_MODE_CONFLICT");
  } finally {
    releaseManualProcessing("manual-settings-lock");
    resetExecutionCoordinatorForTests();
    await resetBatchServiceForTests();
    delete process.env.CAPTIONFLOW_BATCH_JOBS_PATH;
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

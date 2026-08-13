import assert from "node:assert/strict";
import test from "node:test";
import { AppError } from "../types";
import { listModels, listNanoGPTSubscriptionModels } from "./modelService";

test("batch validation never replaces the live NanoGPT subscription catalog with static models", async () => {
  const originalFetch = globalThis.fetch;
  const previousKey = process.env.NANOGPT_API_KEY;
  process.env.NANOGPT_API_KEY = "test-key";
  globalThis.fetch = (async () => Response.json({ error: { message: "Unavailable" } }, { status: 503 })) as typeof fetch;
  try {
    const fallbackModels = await listModels("nanogpt");
    assert.ok(fallbackModels.length > 0);
    await assert.rejects(
      listNanoGPTSubscriptionModels(),
      (error: unknown) => error instanceof AppError && error.code === "BATCH_MODEL_CATALOG_UNAVAILABLE"
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.NANOGPT_API_KEY;
    else process.env.NANOGPT_API_KEY = previousKey;
  }
});

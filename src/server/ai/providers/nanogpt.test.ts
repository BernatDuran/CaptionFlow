import assert from "node:assert/strict";
import test from "node:test";
import { generateNanoGPTText, NanoGPTApiError } from "./nanogpt";

test("uses the NanoGPT subscription endpoint without paid or transcript options", async () => {
  const originalFetch = globalThis.fetch;
  const previousKey = process.env.NANOGPT_API_KEY;
  process.env.NANOGPT_API_KEY = "test-key";
  let requestedUrl = "";
  let requestedBody: Record<string, unknown> = {};
  globalThis.fetch = (async (input, init) => {
    requestedUrl = String(input);
    requestedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return Response.json({
      choices: [{ message: { content: "resultado" } }],
      usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 }
    });
  }) as typeof fetch;
  try {
    const result = await generateNanoGPTText({ provider: "nanogpt", model: "model-a", prompt: "texto", temperature: 0.3 });
    assert.equal(result.text, "resultado");
    assert.equal(requestedUrl, "https://nano-gpt.com/api/subscription/v1/chat/completions");
    assert.equal(requestedBody.model, "model-a");
    assert.equal("youtube_transcripts" in requestedBody, false);
    assert.equal("billing_mode" in requestedBody, false);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.NANOGPT_API_KEY;
    else process.env.NANOGPT_API_KEY = previousKey;
  }
});

test("preserves NanoGPT rate-limit details for the batch scheduler", async () => {
  const originalFetch = globalThis.fetch;
  const previousKey = process.env.NANOGPT_API_KEY;
  process.env.NANOGPT_API_KEY = "test-key";
  globalThis.fetch = (async () => Response.json({
    error: { message: "Daily limit reached", code: "daily_rpd_limit_exceeded", type: "rate_limit_error" }
  }, { status: 429, headers: { "retry-after": "3600" } })) as typeof fetch;
  try {
    await assert.rejects(
      generateNanoGPTText({ provider: "nanogpt", model: "model-a", prompt: "texto", temperature: 0.3 }),
      (error: unknown) => error instanceof NanoGPTApiError &&
        error.providerCode === "daily_rpd_limit_exceeded" &&
        error.retryAfterMs === 3_600_000 &&
        error.providerStatus === 429
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.NANOGPT_API_KEY;
    else process.env.NANOGPT_API_KEY = previousKey;
  }
});

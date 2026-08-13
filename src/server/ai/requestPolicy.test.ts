import assert from "node:assert/strict";
import test from "node:test";
import { AppError } from "../types";
import { fetchWithPolicy } from "./requestPolicy";

test("retries transient provider responses", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return new Response(calls === 1 ? "busy" : "ok", { status: calls === 1 ? 503 : 200 });
  }) as typeof fetch;
  try {
    const response = await fetchWithPolicy("https://example.invalid", {}, { provider: "Test", maxRetries: 1, timeoutMs: 5000 });
    assert.equal(response.status, 200);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("propagates caller cancellation", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    fetchWithPolicy("https://example.invalid", {}, { provider: "Test", signal: controller.signal, maxRetries: 0 }),
    (error: unknown) => error instanceof AppError && error.code === "PROCESS_CANCELLED"
  );
});

test("returns long rate limits to the scheduler without sleeping or retrying", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return new Response("limited", { status: 429, headers: { "retry-after": "3600" } });
  }) as typeof fetch;
  try {
    const response = await fetchWithPolicy("https://example.invalid", {}, { provider: "Test", maxRetries: 2, timeoutMs: 5000 });
    assert.equal(response.status, 429);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

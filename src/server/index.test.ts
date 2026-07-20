import assert from "node:assert/strict";
import test from "node:test";
import type { AddressInfo } from "node:net";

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

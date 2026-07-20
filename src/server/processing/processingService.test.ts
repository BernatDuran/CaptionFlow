import assert from "node:assert/strict";
import test from "node:test";
import { AppError } from "../types";
import { assertPromptFitsContext } from "./processingService";

test("accepts a prompt that fits the known model context", () => {
  assert.doesNotThrow(() =>
    assertPromptFitsContext({
      prompt: "a".repeat(4000),
      modelContextTokens: 4000
    })
  );
});

test("rejects a prompt that exceeds the known model context", () => {
  assert.throws(
    () =>
      assertPromptFitsContext({
        prompt: "a".repeat(6000),
        modelContextTokens: 4000
      }),
    (error: unknown) => error instanceof AppError && error.code === "TOKEN_LIMIT_EXCEEDED"
  );
});

test("requires explicit confirmation when model context is unknown", () => {
  assert.throws(
    () =>
      assertPromptFitsContext({
        prompt: "contenido",
        modelContextTokens: null
      }),
    (error: unknown) => error instanceof AppError && error.code === "UNKNOWN_LIMITS"
  );

  assert.doesNotThrow(() =>
    assertPromptFitsContext({
      prompt: "contenido",
      modelContextTokens: null,
      allowUnknownLimits: true
    })
  );

  assert.doesNotThrow(() =>
    assertPromptFitsContext({
      prompt: "a".repeat(250_000),
      modelContextTokens: null,
      allowUnknownLimits: true
    })
  );
});

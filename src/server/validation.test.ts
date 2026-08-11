import assert from "node:assert/strict";
import test from "node:test";
import { AppError } from "./types";
import { assertDashboardPayload, parseFavoriteModels, parseProcessInput, parsePromptInput, parseSettingsInput } from "./validation";

function isValidationError(error: unknown) {
  return error instanceof AppError && error.code === "VALIDATION_ERROR";
}

test("parses a valid process payload and rejects oversized custom prompts", () => {
  assert.deepEqual(parseProcessInput({ youtubeUrl: "https://youtu.be/abcdef", promptId: "summary" }), {
    youtubeUrl: "https://youtu.be/abcdef",
    promptId: "summary",
    customPromptContent: undefined,
    allowUnknownLimits: undefined
  });
  assert.throws(() => parseProcessInput({ youtubeUrl: "https://youtu.be/abcdef", promptId: "summary", customPromptContent: "x".repeat(100_001) }), isValidationError);
});

test("validates prompt temperature and required content", () => {
  assert.throws(() => parsePromptInput({ id: "a", name: "A", outputFilenamePrefix: "a", temperature: 3, content: "Prompt" }), isValidationError);
  assert.throws(() => parsePromptInput({ id: "a", name: "A", outputFilenamePrefix: "a", temperature: 0.3, content: "" }), isValidationError);
});

test("requires a selected model for the active provider", () => {
  assert.throws(() => parseSettingsInput({ activeProvider: "openai", selectedModels: {}, analyticsEnabled: false }), isValidationError);
});

test("allows disabling the minimum model context filter", () => {
  const settings = parseSettingsInput({
    activeProvider: "openai",
    selectedModels: { openai: "gpt-4.1-mini" },
    minimumModelContextTokens: 0,
    analyticsEnabled: false
  });

  assert.equal(settings.minimumModelContextTokens, 0);
});

test("validates and limits favorite models", () => {
  assert.deepEqual(parseFavoriteModels([
    { provider: "openai", modelId: "gpt-4.1-mini" },
    { provider: "google", modelId: "gemini-2.0-flash" }
  ]), [
    { provider: "openai", modelId: "gpt-4.1-mini" },
    { provider: "google", modelId: "gemini-2.0-flash" }
  ]);
  assert.throws(() => parseFavoriteModels(Array.from({ length: 11 }, (_, index) => ({
    provider: "openai",
    modelId: `model-${index}`
  }))), isValidationError);
  assert.throws(() => parseFavoriteModels([
    { provider: "openai", modelId: "gpt-4.1-mini" },
    { provider: "openai", modelId: "gpt-4.1-mini" }
  ]), isValidationError);
});

test("limits analytics dashboard complexity", () => {
  assert.throws(() => assertDashboardPayload({ name: "Dashboard", charts: Array.from({ length: 25 }, () => ({})) }), isValidationError);
});

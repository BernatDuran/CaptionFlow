import assert from "node:assert/strict";
import test from "node:test";
import { getModelContextTokens, normalizeLocalSettings } from "./configService";
import type { LocalSettings } from "../types";

function settings(patch: Partial<LocalSettings> = {}): LocalSettings {
  return {
    activeProvider: "openai",
    selectedModels: { openai: "gpt-test" },
    minimumModelContextTokens: 4000,
    ...patch
  };
}

test("prefers model context tokens reported by the provider", () => {
  assert.equal(getModelContextTokens("nanogpt", "unknown-model", 128000), 128000);
});

test("preserves analytics setting while normalizing local settings", () => {
  const normalized = normalizeLocalSettings(
    { activeProvider: "nanogpt", selectedModels: { nanogpt: "model-a" }, analyticsEnabled: true },
    settings(),
    "openai"
  );

  assert.equal(normalized.activeProvider, "nanogpt");
  assert.equal(normalized.selectedModels.nanogpt, "model-a");
  assert.equal(normalized.analyticsEnabled, true);
});

test("normalizes favorite models without duplicates and keeps the first ten", () => {
  const normalized = normalizeLocalSettings({
    favoriteModels: [
      { provider: "openai", modelId: "model-a" },
      { provider: "openai", modelId: "model-a" },
      ...Array.from({ length: 12 }, (_, index) => ({ provider: "google" as const, modelId: `model-${index}` }))
    ]
  }, settings(), "openai");

  assert.equal(normalized.favoriteModels?.length, 10);
  assert.deepEqual(normalized.favoriteModels?.[0], { provider: "openai", modelId: "model-a" });
});

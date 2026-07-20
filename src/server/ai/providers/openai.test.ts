import assert from "node:assert/strict";
import test from "node:test";
import { getModelCapabilities } from "../../config/modelCapabilities";
import { buildOpenAIResponseInput } from "./openai";

test("omits temperature for OpenAI models with fixed sampling", () => {
  assert.deepEqual(
    buildOpenAIResponseInput({ provider: "openai", model: "o3-mini", prompt: "hola", temperature: 0.7 }),
    { model: "o3-mini", input: "hola" }
  );
  assert.equal(getModelCapabilities("openai", "gpt-5").supportsTemperature, false);
});

test("keeps temperature for compatible OpenAI models", () => {
  assert.deepEqual(
    buildOpenAIResponseInput({ provider: "openai", model: "gpt-4.1-mini", prompt: "hola", temperature: 0.7 }),
    { model: "gpt-4.1-mini", input: "hola", temperature: 0.7 }
  );
});

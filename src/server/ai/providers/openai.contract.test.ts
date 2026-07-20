import assert from "node:assert/strict";
import test from "node:test";
import { buildOpenAIResponseInput } from "./openai";

const apiKey = process.env.OPENAI_CONTRACT_TEST_API_KEY;
const shouldRun = Boolean(apiKey);

test("OpenAI Responses acepta el contrato que usa CaptionFlow", { skip: shouldRun ? false : "Requiere OPENAI_CONTRACT_TEST_API_KEY." }, async () => {
  const model = process.env.OPENAI_CONTRACT_TEST_MODEL || "gpt-4.1-nano";
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(buildOpenAIResponseInput({
      provider: "openai",
      model,
      prompt: "Responde unicamente con OK.",
      temperature: 0
    }))
  });

  const payload = await response.json().catch(() => ({})) as { output_text?: string; error?: { message?: string } };
  assert.equal(response.ok, true, payload.error?.message || `OpenAI devolvio HTTP ${response.status}.`);
  assert.equal(typeof payload.output_text, "string");
});

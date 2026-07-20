import { AppError, type GenerateTextInput } from "../../types";
import { getApiKey } from "../../config/configService";
import { normalizeNanoGPTUsage, type NanoGPTUsagePayload } from "../usage";
import { fetchWithPolicy } from "../requestPolicy";

type NanoGPTResponse = {
  choices?: Array<{ message?: { content?: string } }>;
  usage?: NanoGPTUsagePayload;
  error?: { message?: string } | string;
};

async function postNanoGPTCompletion(input: GenerateTextInput) {
  const apiKey = getApiKey("nanogpt");
  if (!apiKey) {
    throw new AppError("API_KEY_MISSING", "Falta NANOGPT_API_KEY o NANO_GPT_API_KEY en .env.", 400);
  }

  return fetchWithPolicy("https://nano-gpt.com/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: input.model,
        messages: [{ role: "user", content: input.prompt }],
        temperature: input.temperature,
        include_usage: true,
        stream: false
      })
    }, { provider: "Nano-GPT", signal: input.signal });
}

export async function generateNanoGPTText(input: GenerateTextInput) {
  const response = await postNanoGPTCompletion(input);

  const data = (await response.json().catch(() => ({}))) as NanoGPTResponse;
  if (!response.ok) {
    const message = typeof data.error === "string" ? data.error : data.error?.message;
    throw new AppError("AI_PROVIDER_ERROR", message || "Nano-GPT no pudo procesar la solicitud.", 502);
  }

  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) {
    throw new AppError("EMPTY_AI_RESPONSE", "Nano-GPT devolvió una respuesta vacía.", 502);
  }

  return {
    text,
    usage: normalizeNanoGPTUsage(data.usage)
  };
}

import { AppError, type GenerateTextInput } from "../../types";
import { getApiKey } from "../../config/configService";
import { normalizeNanoGPTUsage, type NanoGPTUsagePayload } from "../usage";
import { fetchWithPolicy } from "../requestPolicy";

type NanoGPTResponse = {
  choices?: Array<{ message?: { content?: string } }>;
  usage?: NanoGPTUsagePayload;
  error?: { message?: string; code?: string; type?: string } | string;
};

export class NanoGPTApiError extends AppError {
  readonly providerCode?: string;
  readonly retryAfterMs?: number;
  readonly providerStatus: number;

  constructor(input: { message: string; status: number; providerCode?: string; retryAfterMs?: number }) {
    super(input.status === 429 ? "RATE_LIMITED" : "AI_PROVIDER_ERROR", input.message, input.status);
    this.name = "NanoGPTApiError";
    this.providerCode = input.providerCode;
    this.retryAfterMs = input.retryAfterMs;
    this.providerStatus = input.status;
  }
}

function retryAfterMs(response: Response) {
  const value = response.headers.get("retry-after");
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

async function postNanoGPTCompletion(input: GenerateTextInput) {
  const apiKey = getApiKey("nanogpt");
  if (!apiKey) {
    throw new AppError("API_KEY_MISSING", "Falta NANOGPT_API_KEY o NANO_GPT_API_KEY en .env.", 400);
  }

  return fetchWithPolicy("https://nano-gpt.com/api/subscription/v1/chat/completions", {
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
    }, {
      provider: "Nano-GPT",
      signal: input.signal,
      // A completion POST is not idempotent: retrying after a timeout can create
      // a second subscription operation even when the first one succeeded.
      maxRetries: 0
    });
}

export async function generateNanoGPTText(input: GenerateTextInput) {
  const response = await postNanoGPTCompletion(input);

  const data = (await response.json().catch(() => ({}))) as NanoGPTResponse;
  if (!response.ok) {
    const message = typeof data.error === "string" ? data.error : data.error?.message;
    const providerCode = typeof data.error === "string" ? undefined : data.error?.code;
    throw new NanoGPTApiError({
      message: message || "Nano-GPT no pudo procesar la solicitud mediante la suscripcion.",
      status: response.status,
      providerCode,
      retryAfterMs: retryAfterMs(response)
    });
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

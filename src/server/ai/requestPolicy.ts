import { AppError } from "../types";

const DEFAULT_TIMEOUT_MS = 180_000;
const DEFAULT_MAX_RETRIES = 2;
const RETRYABLE_STATUSES = new Set([408, 425, 429]);

function positiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

const MAX_INLINE_RETRY_AFTER_MS = 30_000;

function retryDelay(attempt: number, response?: Response) {
  const retryAfterHeader = response?.headers.get("retry-after");
  if (retryAfterHeader) {
    const seconds = Number(retryAfterHeader);
    if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
    const date = Date.parse(retryAfterHeader);
    if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  }
  const base = Math.min(500 * 2 ** attempt, 4_000);
  return base + Math.floor(Math.random() * Math.max(1, base * 0.2));
}

function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AppError("PROCESS_CANCELLED", "El proceso fue cancelado.", 409));
      return;
    }
    const timeout = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timeout);
      reject(new AppError("PROCESS_CANCELLED", "El proceso fue cancelado.", 409));
    }, { once: true });
  });
}

export async function fetchWithPolicy(
  url: string,
  init: RequestInit,
  options: { provider: string; signal?: AbortSignal; timeoutMs?: number; maxRetries?: number }
) {
  const timeoutMs = options.timeoutMs ?? positiveInteger(process.env.AI_REQUEST_TIMEOUT_MS, DEFAULT_TIMEOUT_MS);
  const maxRetries = options.maxRetries ?? positiveInteger(process.env.AI_MAX_RETRIES, DEFAULT_MAX_RETRIES);

  for (let attempt = 0; ; attempt += 1) {
    if (options.signal?.aborted) {
      throw new AppError("PROCESS_CANCELLED", "El proceso fue cancelado.", 409);
    }

    const timeoutController = new AbortController();
    const timeout = setTimeout(() => timeoutController.abort(), timeoutMs);
    const signal = options.signal
      ? AbortSignal.any([options.signal, timeoutController.signal])
      : timeoutController.signal;

    try {
      const response = await fetch(url, { ...init, signal });
      const retryable = RETRYABLE_STATUSES.has(response.status) || response.status >= 500;
      if (!retryable || attempt >= maxRetries) return response;
      const delay = retryDelay(attempt, response);
      if (response.status === 429 && delay > MAX_INLINE_RETRY_AFTER_MS) return response;
      await response.body?.cancel();
      await wait(delay, options.signal);
    } catch (error) {
      if (options.signal?.aborted) {
        throw new AppError("PROCESS_CANCELLED", "El proceso fue cancelado.", 409);
      }
      if (attempt >= maxRetries) {
        const timedOut = timeoutController.signal.aborted;
        throw new AppError(
          "AI_PROVIDER_ERROR",
          timedOut
            ? `${options.provider} ha superado el tiempo maximo de respuesta.`
            : `No se pudo conectar con ${options.provider}.`,
          502
        );
      }
      await wait(retryDelay(attempt), options.signal);
    } finally {
      clearTimeout(timeout);
    }
  }
}

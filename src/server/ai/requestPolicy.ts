import { AppError } from "../types";

const DEFAULT_TIMEOUT_MS = 180_000;
const DEFAULT_MAX_RETRIES = 2;
const RETRYABLE_STATUSES = new Set([408, 425, 429]);

function positiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function retryDelay(attempt: number, response?: Response) {
  const retryAfterHeader = response?.headers.get("retry-after");
  const retryAfter = retryAfterHeader === null || retryAfterHeader === undefined ? Number.NaN : Number(retryAfterHeader);
  if (Number.isFinite(retryAfter) && retryAfter >= 0) {
    return Math.min(retryAfter * 1000, 10_000);
  }
  return Math.min(500 * 2 ** attempt, 4_000);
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
      await response.body?.cancel();
      await wait(retryDelay(attempt, response), options.signal);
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

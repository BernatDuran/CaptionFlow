import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, ApiError } from "../api/client";
import type { ProcessJobResponse, ProcessResult } from "../api/types";

export type ProcessConfirmation = {
  title: string;
  message: string;
  primaryLabel: string;
};

type ProcessInput = {
  youtubeUrl: string;
  promptId: string;
  customPromptContent?: string;
};

type UseProcessJobInput = {
  onCompleted?: () => void;
};

const POLL_INTERVAL_MS = 800;
const MAX_POLL_FAILURES = 6;
const ACTIVE_PROCESS_KEY = "captionflow.activeProcessJob";
const PENDING_PROCESS_REQUEST_KEY = "captionflow.pendingProcessRequest";

class JobError extends Error {
  code?: string;
  canRetry: boolean;

  constructor(message: string, code?: string, canRetry = false) {
    super(message);
    this.name = "JobError";
    this.code = code;
    this.canRetry = canRetry;
  }
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason || new DOMException("Aborted", "AbortError"));
      return;
    }

    const onAbort = () => {
      window.clearTimeout(timeout);
      reject(signal.reason || new DOMException("Aborted", "AbortError"));
    };
    const timeout = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function formatJobStatus(job: Pick<ProcessJobResponse, "step" | "detail">) {
  return job.detail ? `${job.step}: ${job.detail}` : job.step;
}

export function useProcessJob({ onCompleted }: UseProcessJobInput = {}) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<ProcessResult | null>(null);
  const [pendingProcessConfirmation, setPendingProcessConfirmation] = useState<ProcessConfirmation | null>(null);
  const [retryJobId, setRetryJobId] = useState<string | null>(null);
  const [pendingLookupId, setPendingLookupId] = useState<string | null>(null);
  const [retryMode, setRetryMode] = useState<"job" | "tracking">("job");
  const [isCancelling, setIsCancelling] = useState(false);
  const activeControllerRef = useRef<AbortController | null>(null);
  const activeJobIdRef = useRef<string | null>(null);
  const pendingInputRef = useRef<ProcessInput | null>(null);
  const runIdRef = useRef(0);

  const cancelActiveRequest = useCallback(() => {
    activeControllerRef.current?.abort();
    activeControllerRef.current = null;
  }, []);

  useEffect(() => cancelActiveRequest, [cancelActiveRequest]);

  const pollProcessJob = useCallback(async (jobId: string, signal: AbortSignal) => {
    let connectionFailures = 0;
    for (;;) {
      const delay = connectionFailures === 0 ? POLL_INTERVAL_MS : Math.min(10_000, POLL_INTERVAL_MS * 2 ** connectionFailures);
      await wait(delay, signal);
      let job: ProcessJobResponse;
      try {
        job = await apiFetch<ProcessJobResponse>(`/api/process/${encodeURIComponent(jobId)}`, {
          signal,
          timeoutMs: 15000
        });
      } catch (error) {
        if ((error instanceof ApiError && error.code === "TimeoutError") || error instanceof TypeError) {
          connectionFailures += 1;
          if (connectionFailures >= MAX_POLL_FAILURES) {
            throw new JobError(
              "No se puede contactar con el servidor. El proceso puede seguir ejecutandose y puedes reanudar el seguimiento cuando vuelva la conexion.",
              "CONNECTION_LOST",
              true
            );
          }
          setStatus(`Reconectando con el proceso (intento ${connectionFailures})`);
          continue;
        }
        throw error;
      }
      connectionFailures = 0;
      setStatus(formatJobStatus(job));

      if (job.status === "completed") {
        if (!job.result) {
          throw new Error("El proceso termino sin devolver un documento.");
        }
        return job.result;
      }

      if (job.status === "error") {
        throw new JobError(job.error?.message || "No se pudo procesar el video.", job.error?.code, Boolean(job.canRetry));
      }
      if (job.status === "cancelled") {
        throw new JobError("El proceso fue cancelado.", "PROCESS_CANCELLED");
      }
      if (job.status === "interrupted") {
        throw new JobError(
          job.error?.message || "El servidor se reinicio durante el proceso. Puedes reintentarlo de forma segura.",
          "PROCESS_INTERRUPTED",
          Boolean(job.canRetry)
        );
      }
    }
  }, []);

  useEffect(() => {
    const savedJobId = sessionStorage.getItem(ACTIVE_PROCESS_KEY);
    const pendingRaw = sessionStorage.getItem(PENDING_PROCESS_REQUEST_KEY);
    if (!savedJobId && !pendingRaw) return;
    const controller = new AbortController();
    activeControllerRef.current = controller;
    const runId = runIdRef.current + 1;
    runIdRef.current = runId;
    setIsProcessing(true);
    setError("");
    setStatus("Recuperando proceso activo");

    void (async () => {
      let recoveredJobId = savedJobId;
      if (!recoveredJobId && pendingRaw) {
        const pending = JSON.parse(pendingRaw) as { id?: string };
        if (!pending.id) throw new Error("La solicitud pendiente no es valida.");
        const recovered = await apiFetch<ProcessJobResponse>(`/api/process-requests/${encodeURIComponent(pending.id)}`, {
          signal: controller.signal,
          timeoutMs: 15000
        });
        recoveredJobId = recovered.id || recovered.jobId || null;
        if (!recoveredJobId) throw new Error("No se pudo recuperar el proceso pendiente.");
        sessionStorage.setItem(ACTIVE_PROCESS_KEY, recoveredJobId);
        sessionStorage.removeItem(PENDING_PROCESS_REQUEST_KEY);
      }
      if (!recoveredJobId) throw new Error("No se encontro el proceso activo.");
      activeJobIdRef.current = recoveredJobId;
      return pollProcessJob(recoveredJobId, controller.signal);
    })()
      .then((data) => {
        if (runId !== runIdRef.current) return;
        setResult(data);
        setStatus("Completado");
        setRetryJobId(null);
        sessionStorage.removeItem(ACTIVE_PROCESS_KEY);
        sessionStorage.removeItem(PENDING_PROCESS_REQUEST_KEY);
        activeJobIdRef.current = null;
        onCompleted?.();
      })
      .catch((err) => {
        if (runId !== runIdRef.current || controller.signal.aborted) return;
        if (err instanceof JobError && err.canRetry) {
          setStatus(err.code === "CONNECTION_LOST" ? "Sin conexion" : "Interrumpido");
          setError(err.message);
          setRetryMode(err.code === "CONNECTION_LOST" ? "tracking" : "job");
          setRetryJobId(activeJobIdRef.current);
          return;
        }
        if (((err instanceof ApiError && err.code === "TimeoutError") || err instanceof TypeError) && pendingRaw) {
          const pending = JSON.parse(pendingRaw) as { id?: string };
          if (pending.id) {
            setStatus("Sin conexion");
            setError("No se pudo confirmar si el proceso se inicio. Puedes recuperar la solicitud sin crear un trabajo duplicado.");
            setRetryMode("tracking");
            setPendingLookupId(pending.id);
            return;
          }
        }
        sessionStorage.removeItem(ACTIVE_PROCESS_KEY);
        sessionStorage.removeItem(PENDING_PROCESS_REQUEST_KEY);
        activeJobIdRef.current = null;
        setStatus("Error");
        setError(err instanceof Error ? err.message : "No se pudo recuperar el proceso activo.");
      })
      .finally(() => {
        if (runId === runIdRef.current) setIsProcessing(false);
      });

    return () => controller.abort();
  }, [onCompleted, pollProcessJob]);

  const startProcess = useCallback(
    async (input: ProcessInput, allowUnknownLimits = false) => {
      cancelActiveRequest();
      const controller = new AbortController();
      activeControllerRef.current = controller;
      pendingInputRef.current = input;
      const runId = runIdRef.current + 1;
      runIdRef.current = runId;

      setError("");
      setRetryJobId(null);
      setPendingLookupId(null);
      setResult(null);
      setPendingProcessConfirmation(null);
      setIsProcessing(true);
      setStatus("Validando URL");
      const clientRequestId = crypto.randomUUID();
      sessionStorage.setItem(PENDING_PROCESS_REQUEST_KEY, JSON.stringify({ id: clientRequestId, input }));

      try {
        const started = await apiFetch<ProcessJobResponse>("/api/process", {
          method: "POST",
          json: { ...input, allowUnknownLimits, clientRequestId },
          signal: controller.signal,
          timeoutMs: 15000
        });

        if (runId !== runIdRef.current) return;

        setStatus(formatJobStatus(started));
        const jobId = started.jobId || started.id;
        if (!jobId) {
          throw new Error("No se pudo iniciar el proceso.");
        }
        activeJobIdRef.current = jobId;
        sessionStorage.setItem(ACTIVE_PROCESS_KEY, jobId);
        sessionStorage.removeItem(PENDING_PROCESS_REQUEST_KEY);

        const data = await pollProcessJob(jobId, controller.signal);
        if (runId !== runIdRef.current) return;

        setStatus("Completado");
        setRetryJobId(null);
        setResult(data);
        activeJobIdRef.current = null;
        sessionStorage.removeItem(ACTIVE_PROCESS_KEY);
        sessionStorage.removeItem(PENDING_PROCESS_REQUEST_KEY);
        onCompleted?.();
      } catch (err) {
        if (runId !== runIdRef.current) return;
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.code === "AbortError") return;
        const failedJobId = activeJobIdRef.current;

        if (err instanceof JobError && err.code === "UNKNOWN_LIMITS") {
          activeJobIdRef.current = null;
          sessionStorage.removeItem(ACTIVE_PROCESS_KEY);
          sessionStorage.removeItem(PENDING_PROCESS_REQUEST_KEY);
          setIsProcessing(false);
          setStatus("Requiere confirmación");
          setPendingProcessConfirmation({
            title: "Limites de contexto desconocidos",
            message:
              "El modelo seleccionado no informa de su limite de contexto. Puedes enviar la transcripcion completa, pero podria consumir tokens y el proveedor podria rechazarla si supera su capacidad.",
            primaryLabel: "Continuar de todos modos"
          });
          return;
        }

        if (err instanceof JobError && err.canRetry) {
          setStatus(err.code === "CONNECTION_LOST" ? "Sin conexion" : err.code === "PROCESS_INTERRUPTED" ? "Interrumpido" : "Error recuperable");
          setError(err.message);
          setRetryMode(err.code === "CONNECTION_LOST" ? "tracking" : "job");
          setRetryJobId(failedJobId);
          return;
        }

        if (!failedJobId && ((err instanceof ApiError && err.code === "TimeoutError") || err instanceof TypeError)) {
          setStatus("Sin conexion");
          setError("No se pudo confirmar si el proceso se inicio. Puedes recuperar la solicitud sin crear un trabajo duplicado.");
          setRetryMode("tracking");
          setPendingLookupId(clientRequestId);
          return;
        }

        activeJobIdRef.current = null;
        sessionStorage.removeItem(ACTIVE_PROCESS_KEY);
        if (!(err instanceof ApiError && err.code === "TimeoutError") && !(err instanceof TypeError)) {
          sessionStorage.removeItem(PENDING_PROCESS_REQUEST_KEY);
        }
        setStatus("Error");
        setError(err instanceof Error ? err.message : "Ha ocurrido un error inesperado.");
      } finally {
        if (runId === runIdRef.current) {
          setIsProcessing(false);
        }
      }
    },
    [cancelActiveRequest, onCompleted, pollProcessJob]
  );

  const cancelProcessing = useCallback(async () => {
    const jobId = activeJobIdRef.current;
    if (!jobId) return;
    setIsCancelling(true);
    setStatus("Cancelando proceso");
    try {
      await apiFetch(`/api/process/${encodeURIComponent(jobId)}`, { method: "DELETE", timeoutMs: 15000 });
      runIdRef.current += 1;
      activeControllerRef.current?.abort();
      activeControllerRef.current = null;
      activeJobIdRef.current = null;
      sessionStorage.removeItem(ACTIVE_PROCESS_KEY);
      sessionStorage.removeItem(PENDING_PROCESS_REQUEST_KEY);
      setIsProcessing(false);
      setStatus("Cancelado");
      setError("");
      setRetryJobId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cancelar el proceso.");
    } finally {
      setIsCancelling(false);
    }
  }, []);

  const retryProcessing = useCallback(async () => {
    let jobId = retryJobId;
    if (!jobId && !pendingLookupId) return;
    cancelActiveRequest();
    const controller = new AbortController();
    activeControllerRef.current = controller;
    const runId = runIdRef.current + 1;
    runIdRef.current = runId;
    setError("");
    setRetryJobId(null);
    setIsProcessing(true);
    setStatus("Preparando reintento");

    try {
      if (!jobId && pendingLookupId) {
        const recovered = await apiFetch<ProcessJobResponse>(`/api/process-requests/${encodeURIComponent(pendingLookupId)}`, {
          signal: controller.signal,
          timeoutMs: 15000
        });
        jobId = recovered.id || recovered.jobId || null;
        if (!jobId) throw new Error("No se pudo recuperar el proceso pendiente.");
        activeJobIdRef.current = jobId;
        sessionStorage.setItem(ACTIVE_PROCESS_KEY, jobId);
        sessionStorage.removeItem(PENDING_PROCESS_REQUEST_KEY);
        setPendingLookupId(null);
      }
      if (!jobId) throw new Error("No se encontro el proceso pendiente.");
      activeJobIdRef.current = jobId;
      if (retryMode === "job") {
        const restarted = await apiFetch<ProcessJobResponse>(`/api/process/${encodeURIComponent(jobId)}/retry`, {
          method: "POST",
          signal: controller.signal,
          timeoutMs: 15000
        });
        setStatus(formatJobStatus(restarted));
      } else {
        setStatus("Reanudando seguimiento");
      }
      const data = await pollProcessJob(jobId, controller.signal);
      if (runId !== runIdRef.current) return;
      setResult(data);
      setStatus("Completado");
      activeJobIdRef.current = null;
      sessionStorage.removeItem(ACTIVE_PROCESS_KEY);
      sessionStorage.removeItem(PENDING_PROCESS_REQUEST_KEY);
      onCompleted?.();
    } catch (err) {
      if (runId !== runIdRef.current || controller.signal.aborted) return;
      if (err instanceof JobError && err.canRetry) {
        setStatus(err.code === "CONNECTION_LOST" ? "Sin conexion" : "Interrumpido");
        setError(err.message);
        setRetryMode(err.code === "CONNECTION_LOST" ? "tracking" : "job");
        setRetryJobId(jobId);
        return;
      }
      activeJobIdRef.current = null;
      sessionStorage.removeItem(ACTIVE_PROCESS_KEY);
      setStatus("Error");
      setError(err instanceof Error ? err.message : "No se pudo reintentar el proceso.");
    } finally {
      if (runId === runIdRef.current) setIsProcessing(false);
    }
  }, [cancelActiveRequest, onCompleted, pendingLookupId, pollProcessJob, retryJobId, retryMode]);

  const abandonTracking = useCallback(() => {
    runIdRef.current += 1;
    cancelActiveRequest();
    activeJobIdRef.current = null;
    sessionStorage.removeItem(ACTIVE_PROCESS_KEY);
    sessionStorage.removeItem(PENDING_PROCESS_REQUEST_KEY);
    setRetryJobId(null);
    setPendingLookupId(null);
    setIsProcessing(false);
    setStatus("Seguimiento detenido");
    setError("");
  }, [cancelActiveRequest]);

  const cancelProcessConfirmation = useCallback(() => {
    setPendingProcessConfirmation(null);
    setStatus("Cancelado");
  }, []);

  const confirmProcessWithUnknownLimits = useCallback(() => {
    const pendingInput = pendingInputRef.current;
    if (!pendingInput) return;
    setPendingProcessConfirmation(null);
    void startProcess(pendingInput, true);
  }, [startProcess]);

  return {
    cancelProcessConfirmation,
    abandonTracking,
    cancelProcessing,
    confirmProcessWithUnknownLimits,
    error,
    isProcessing,
    isCancelling,
    pendingProcessConfirmation,
    result,
    retryProcessing,
    canRetry: Boolean(retryJobId || pendingLookupId),
    retryMode,
    setError,
    setResult,
    startProcess,
    status
  };
}

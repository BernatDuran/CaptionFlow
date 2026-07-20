import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, ApiError } from "../api/client";
import type { DiagramPromptOption } from "../api/types";

type PendingDiagramChoice = { filename: string; promptId: string };
type RetryDiagramJob = { id: string; filename: string; mode: "job" | "tracking" | "lookup" };
type DiagramJob = {
  jobId?: string;
  id?: string;
  status: "queued" | "running" | "completed" | "error" | "cancelled" | "interrupted";
  step: string;
  result?: { mermaid: string; warning?: string };
  error?: { code?: string; message: string };
  canRetry?: boolean;
};

const ACTIVE_DIAGRAM_KEY = "captionflow.activeDiagramJob";
const PENDING_DIAGRAM_REQUEST_KEY = "captionflow.pendingDiagramRequest";
const MAX_POLL_FAILURES = 6;

class DiagramJobError extends Error {
  constructor(message: string, public code?: string, public canRetry = false) {
    super(message);
    this.name = "DiagramJobError";
  }
}

function getDiagramPromptKind(prompt?: DiagramPromptOption) {
  if (!prompt) return undefined;
  if (/^(flowchart|graph)\b/i.test(prompt.diagramType)) return "flowchart";
  return prompt.diagramType.trim();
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

export function useDiagramActions(input: { diagramPrompts: DiagramPromptOption[]; onDiagramChanged?: () => void }) {
  const [diagram, setDiagram] = useState<{ title: string; mermaidCode: string; warning?: string } | null>(null);
  const [diagramFilename, setDiagramFilename] = useState("");
  const [diagramStatus, setDiagramStatus] = useState("");
  const [pendingDiagramChoice, setPendingDiagramChoice] = useState<PendingDiagramChoice | null>(null);
  const [error, setError] = useState("");
  const [retryJob, setRetryJob] = useState<RetryDiagramJob | null>(null);
  const activeJobRef = useRef<{ id: string; filename: string } | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const onDiagramChangedRef = useRef(input.onDiagramChanged);

  useEffect(() => {
    onDiagramChangedRef.current = input.onDiagramChanged;
  }, [input.onDiagramChanged]);

  const pollDiagramJob = useCallback(async (jobId: string, filename: string, signal: AbortSignal) => {
    let connectionFailures = 0;
    for (;;) {
      await wait(connectionFailures === 0 ? 800 : Math.min(10_000, 800 * 2 ** connectionFailures), signal);
      let job: DiagramJob;
      try {
        job = await apiFetch<DiagramJob>(`/api/diagram-jobs/${encodeURIComponent(jobId)}`, { signal, timeoutMs: 15000 });
      } catch (error) {
        if ((error instanceof ApiError && error.code === "TimeoutError") || error instanceof TypeError) {
          connectionFailures += 1;
          if (connectionFailures >= MAX_POLL_FAILURES) {
            throw new DiagramJobError(
              "No se puede contactar con el servidor. El diagrama puede seguir generandose.",
              "CONNECTION_LOST",
              true
            );
          }
          setDiagramStatus(`Reconectando con el trabajo (intento ${connectionFailures})`);
          continue;
        }
        throw error;
      }
      connectionFailures = 0;
      setDiagramStatus(job.step);
      if (job.status === "completed") {
        if (!job.result) throw new Error("El trabajo termino sin devolver un diagrama.");
        return job.result;
      }
      if (job.status === "error" || job.status === "interrupted") {
        throw new DiagramJobError(job.error?.message || "No se pudo generar el diagrama.", job.error?.code, Boolean(job.canRetry));
      }
      if (job.status === "cancelled") throw new DOMException("Aborted", "AbortError");
      setDiagramFilename(filename);
    }
  }, []);

  const recoverDiagramRequest = useCallback(async (clientRequestId: string) => {
    const job = await apiFetch<DiagramJob>(`/api/diagram-requests/${encodeURIComponent(clientRequestId)}`, { timeoutMs: 15_000 });
    const jobId = job.jobId || job.id;
    if (!jobId) throw new Error("No se pudo recuperar el trabajo de diagrama.");
    return jobId;
  }, []);

  const followJob = useCallback(async (jobId: string, filename: string) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    activeJobRef.current = { id: jobId, filename };
    sessionStorage.setItem(ACTIVE_DIAGRAM_KEY, JSON.stringify(activeJobRef.current));
    setDiagramFilename(filename);
    setDiagramStatus("En cola");
    setRetryJob(null);
    let keepForRetry = false;
    try {
      const result = await pollDiagramJob(jobId, filename, controller.signal);
      setDiagram({ title: filename, mermaidCode: result.mermaid, warning: result.warning });
      onDiagramChangedRef.current?.();
      sessionStorage.removeItem(ACTIVE_DIAGRAM_KEY);
      activeJobRef.current = null;
    } catch (err) {
      if (err instanceof DiagramJobError && err.canRetry) {
        keepForRetry = true;
        setRetryJob({ id: jobId, filename, mode: err.code === "CONNECTION_LOST" ? "tracking" : "job" });
        setDiagramStatus(err.code === "CONNECTION_LOST" ? "Sin conexion" : "Diagrama interrumpido");
        setError(err.message);
      } else if (!(err instanceof DOMException && err.name === "AbortError")) {
        setError(err instanceof Error ? err.message : "No se pudo generar el diagrama.");
        sessionStorage.removeItem(ACTIVE_DIAGRAM_KEY);
        activeJobRef.current = null;
      }
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        if (!keepForRetry) {
          setDiagramFilename("");
          setDiagramStatus("");
        }
      }
    }
  }, [pollDiagramJob]);

  useEffect(() => {
    const activeRaw = sessionStorage.getItem(ACTIVE_DIAGRAM_KEY);
    const pendingRaw = sessionStorage.getItem(PENDING_DIAGRAM_REQUEST_KEY);
    if (!activeRaw && !pendingRaw) return;
    try {
      if (activeRaw) {
        const saved = JSON.parse(activeRaw) as { id?: string; filename?: string };
        if (saved.id && saved.filename) void followJob(saved.id, saved.filename);
        else sessionStorage.removeItem(ACTIVE_DIAGRAM_KEY);
      } else if (pendingRaw) {
        const pending = JSON.parse(pendingRaw) as { id?: string; filename?: string };
        if (!pending.id || !pending.filename) throw new Error("La solicitud de diagrama pendiente no es valida.");
        void recoverDiagramRequest(pending.id)
          .then((jobId) => {
            sessionStorage.removeItem(PENDING_DIAGRAM_REQUEST_KEY);
            return followJob(jobId, pending.filename as string);
          })
          .catch((error) => {
            setDiagramStatus("Sin conexion");
            setError(error instanceof Error ? error.message : "No se pudo recuperar el diagrama pendiente.");
            setRetryJob({ id: pending.id as string, filename: pending.filename as string, mode: "lookup" });
          });
      }
    } catch {
      sessionStorage.removeItem(ACTIVE_DIAGRAM_KEY);
      sessionStorage.removeItem(PENDING_DIAGRAM_REQUEST_KEY);
    }
    return () => controllerRef.current?.abort();
  }, [followJob, recoverDiagramRequest]);

  async function handleOpenExistingDiagram(filename: string, promptId: string) {
    setError("");
    setPendingDiagramChoice(null);
    try {
      const prompt = input.diagramPrompts.find((option) => option.id === promptId);
      const kind = getDiagramPromptKind(prompt);
      const params = new URLSearchParams({ promptId });
      if (kind) params.set("kind", kind);
      const data = await apiFetch<{ mermaid: string }>(`/api/diagram/${encodeURIComponent(filename)}?${params.toString()}`);
      setDiagram({ title: filename, mermaidCode: data.mermaid });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo abrir el diagrama.");
    }
  }

  async function handleDiagram(filename: string, promptId: string, mode: "confirm" | "generate" = "generate") {
    if (mode === "confirm") {
      setPendingDiagramChoice({ filename, promptId });
      return;
    }
    setError("");
    setPendingDiagramChoice(null);
    setDiagramFilename(filename);
    const clientRequestId = crypto.randomUUID();
    sessionStorage.setItem(PENDING_DIAGRAM_REQUEST_KEY, JSON.stringify({ id: clientRequestId, filename }));
    try {
      const started = await apiFetch<DiagramJob>("/api/diagram", {
        method: "POST",
        json: { filename, promptId, clientRequestId },
        timeoutMs: 15000
      });
      const jobId = started.jobId || started.id;
      if (!jobId) throw new Error("No se pudo iniciar el trabajo de diagrama.");
      sessionStorage.removeItem(PENDING_DIAGRAM_REQUEST_KEY);
      await followJob(jobId, filename);
    } catch (err) {
      if ((err instanceof ApiError && err.code === "TimeoutError") || err instanceof TypeError) {
        setDiagramStatus("Sin conexion");
        setError("No se pudo confirmar si el diagrama se inicio. Puedes recuperar la solicitud sin crear un trabajo duplicado.");
        setRetryJob({ id: clientRequestId, filename, mode: "lookup" });
      } else {
        sessionStorage.removeItem(PENDING_DIAGRAM_REQUEST_KEY);
        setDiagramFilename("");
        setError(err instanceof Error ? err.message : "No se pudo generar el diagrama.");
      }
    }
  }

  const cancelDiagram = useCallback(async () => {
    const active = activeJobRef.current;
    if (!active) return;
    try {
      await apiFetch(`/api/diagram-jobs/${encodeURIComponent(active.id)}`, { method: "DELETE", timeoutMs: 15000 });
      controllerRef.current?.abort();
      sessionStorage.removeItem(ACTIVE_DIAGRAM_KEY);
      sessionStorage.removeItem(PENDING_DIAGRAM_REQUEST_KEY);
      activeJobRef.current = null;
      setDiagramFilename("");
      setDiagramStatus("Cancelado");
      setRetryJob(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cancelar el diagrama.");
    }
  }, []);

  const retryDiagram = useCallback(async () => {
    if (!retryJob) return;
    setError("");
    setDiagramStatus(retryJob.mode === "job" ? "Preparando reintento" : "Reanudando seguimiento");
    try {
      if (retryJob.mode === "lookup") {
        const jobId = await recoverDiagramRequest(retryJob.id);
        sessionStorage.removeItem(PENDING_DIAGRAM_REQUEST_KEY);
        await followJob(jobId, retryJob.filename);
        return;
      }
      if (retryJob.mode === "job") {
        await apiFetch(`/api/diagram-jobs/${encodeURIComponent(retryJob.id)}/retry`, { method: "POST", timeoutMs: 15000 });
      }
      await followJob(retryJob.id, retryJob.filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo reintentar el diagrama.");
    }
  }, [followJob, recoverDiagramRequest, retryJob]);

  const abandonDiagramTracking = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    activeJobRef.current = null;
    sessionStorage.removeItem(ACTIVE_DIAGRAM_KEY);
    sessionStorage.removeItem(PENDING_DIAGRAM_REQUEST_KEY);
    setRetryJob(null);
    setDiagramFilename("");
    setDiagramStatus("Seguimiento detenido");
    setError("");
  }, []);

  return {
    cancelDiagram,
    abandonDiagramTracking,
    closeDiagram: () => setDiagram(null),
    diagram,
    diagramFilename,
    diagramStatus,
    error,
    handleDiagram,
    handleOpenExistingDiagram,
    pendingDiagramChoice,
    canRetryDiagram: Boolean(retryJob),
    retryDiagram,
    setPendingDiagramChoice
  };
}

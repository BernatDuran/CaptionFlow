import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clock3,
  FileText,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Video
} from "lucide-react";
import { ApiError, apiFetch } from "../api/client";
import type {
  Batch,
  BatchConcurrencyMode,
  BatchPreviewResponse,
  BatchSource,
  BatchTask,
  ExistingResultPolicy,
  FavoriteModel,
  ModelOption,
  NanoGPTSubscriptionStatus,
  ProcessingMode,
  PromptSummary
} from "../api/types";
import { MAX_BATCH_PROCESSES } from "../shared/batchLimits";
import { BatchExistingResultsDialog } from "./batches/BatchExistingResultsDialog";
import { BatchLibrarySelector } from "./batches/BatchLibrarySelector";
import type { BatchSettingsView } from "./settings/constants";
import { Button } from "./ui";

type BatchProcessingSettingsProps = {
  models: ModelOption[];
  favoriteModels: FavoriteModel[];
  selectedModel?: string;
  isLoadingModels: boolean;
  onBatchFinished?: (batch: Batch) => void;
  initialView?: BatchSettingsView;
  initialBatchId?: string;
};

type ParsedUrls = {
  valid: string[];
  duplicates: number;
  invalid: string[];
};

const ACTIVE_BATCH_STATUSES = new Set(["running", "paused", "interrupted", "cancelling"]);

function youtubeVideoId(value: string) {
  try {
    const url = new URL(value.startsWith("http") ? value : `https://${value}`);
    const host = url.hostname.replace(/^www\./, "");
    if (host === "youtu.be") return url.pathname.split("/").filter(Boolean)[0];
    if (host === "youtube.com" || host === "m.youtube.com") {
      if (url.pathname === "/watch") return url.searchParams.get("v") || undefined;
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts[0] === "shorts") return parts[1];
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function parseBatchUrls(value: string): ParsedUrls {
  const candidates = value.split(/[\n,]+/).map((item) => item.trim()).filter(Boolean);
  const seen = new Set<string>();
  const valid: string[] = [];
  const invalid: string[] = [];
  let duplicates = 0;
  for (const candidate of candidates) {
    const videoId = youtubeVideoId(candidate);
    if (!videoId) {
      invalid.push(candidate);
      continue;
    }
    if (seen.has(videoId)) {
      duplicates += 1;
      continue;
    }
    seen.add(videoId);
    valid.push(candidate);
  }
  return { valid, duplicates, invalid };
}

function formatDate(value?: number | string) {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toLocaleString("es");
}

function taskTone(status: BatchTask["status"]) {
  if (status === "completed") return "success";
  if (status === "running") return "active";
  if (status === "error" || status === "blocked") return "danger";
  if (status === "cancelled" || status === "skipped") return "muted";
  return "waiting";
}

function statusLabel(status: Batch["status"]) {
  const labels: Record<Batch["status"], string> = {
    running: "En ejecución",
    paused: "Pausado",
    interrupted: "Interrumpido",
    cancelling: "Cancelando",
    completed: "Completado",
    partial: "Completado con incidencias",
    cancelled: "Cancelado"
  };
  return labels[status];
}

export function BatchProcessingSettings({
  models,
  favoriteModels,
  selectedModel,
  isLoadingModels,
  onBatchFinished,
  initialView = "planner",
  initialBatchId
}: BatchProcessingSettingsProps) {
  const [batchSource, setBatchSource] = useState<BatchSource>("youtube_urls");
  const [urlsText, setUrlsText] = useState("");
  const [selectedLibraryVideoIds, setSelectedLibraryVideoIds] = useState<Set<string>>(new Set());
  const [prompts, setPrompts] = useState<PromptSummary[]>([]);
  const [selectedModels, setSelectedModels] = useState<Set<string>>(new Set());
  const [modelQuery, setModelQuery] = useState("");
  const [showOnlyFavoriteModels, setShowOnlyFavoriteModels] = useState(true);
  const [selectedPrompts, setSelectedPrompts] = useState<Set<string>>(new Set());
  const [concurrencyMode, setConcurrencyMode] = useState<BatchConcurrencyMode>("automatic");
  const [continueOnError, setContinueOnError] = useState(true);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [processingMode, setProcessingMode] = useState<ProcessingMode>({ mode: "idle", manualJobs: 0 });
  const [subscription, setSubscription] = useState<NanoGPTSubscriptionStatus | null>(null);
  const [expandedVideos, setExpandedVideos] = useState<Set<string>>(new Set());
  const [showPlanner, setShowPlanner] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [isActing, setIsActing] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState<"start" | "cancel" | null>(null);
  const [existingResultsPreview, setExistingResultsPreview] = useState<BatchPreviewResponse | null>(null);
  const defaultsInitialized = useRef(false);
  const observedActiveBatchId = useRef<string | undefined>(undefined);

  const parsedUrls = useMemo(() => parseBatchUrls(urlsText), [urlsText]);
  const selectedVideoCount = batchSource === "library" ? selectedLibraryVideoIds.size : parsedUrls.valid.length;
  const combinations = selectedVideoCount * selectedModels.size * selectedPrompts.size;
  const exceedsProcessLimit = combinations > MAX_BATCH_PROCESSES;
  const batchIsActive = Boolean(batch && ACTIVE_BATCH_STATUSES.has(batch.status));
  const favoriteModelIds = useMemo(
    () => new Set(favoriteModels.filter((favorite) => favorite.provider === "nanogpt").map((favorite) => favorite.modelId)),
    [favoriteModels]
  );
  const visibleModels = useMemo(() => {
    const query = modelQuery.trim().toLocaleLowerCase();
    return [...models]
      .sort((a, b) => Number(favoriteModelIds.has(b.id)) - Number(favoriteModelIds.has(a.id)) || a.label.localeCompare(b.label, "es"))
      .filter((model) => (!showOnlyFavoriteModels || favoriteModelIds.has(model.id)) && (!query || `${model.label} ${model.id}`.toLocaleLowerCase().includes(query)));
  }, [favoriteModelIds, modelQuery, models, showOnlyFavoriteModels]);

  const observeBatch = useCallback((nextBatch: Batch | null, notifyImmediateTerminal = false) => {
    if (!nextBatch) return;
    if (ACTIVE_BATCH_STATUSES.has(nextBatch.status)) {
      observedActiveBatchId.current = nextBatch.id;
      return;
    }
    if (observedActiveBatchId.current === nextBatch.id) {
      observedActiveBatchId.current = undefined;
      onBatchFinished?.(nextBatch);
    } else if (notifyImmediateTerminal) {
      onBatchFinished?.(nextBatch);
    }
  }, [onBatchFinished]);

  const loadOverview = useCallback(async (includeSubscription = false) => {
    const requests: [Promise<{ batch: Batch | null; processingMode: ProcessingMode }>, Promise<NanoGPTSubscriptionStatus> | null] = [
      apiFetch<{ batch: Batch | null; processingMode: ProcessingMode }>("/api/batches/current", { timeoutMs: 20_000 }),
      includeSubscription ? apiFetch<NanoGPTSubscriptionStatus>("/api/batches/subscription", { timeoutMs: 20_000 }) : null
    ];
    const current = await requests[0];
    let requestedBatch = current.batch;
    if (initialBatchId && current.batch?.id !== initialBatchId) {
      requestedBatch = await apiFetch<Batch>(`/api/batches/${encodeURIComponent(initialBatchId)}`, { timeoutMs: 20_000 });
    }
    const activeBatch = current.batch && ACTIVE_BATCH_STATUSES.has(current.batch.status) ? current.batch : null;
    const visibleBatch = activeBatch || (initialView !== "planner" ? requestedBatch : null);
    setBatch(visibleBatch);
    observeBatch(current.batch);
    setProcessingMode(current.processingMode);
    setShowPlanner(!visibleBatch);
    if (requests[1]) setSubscription(await requests[1]);
  }, [initialBatchId, initialView, observeBatch]);

  useEffect(() => {
    let mounted = true;
    setIsLoading(true);
    Promise.all([
      apiFetch<{ prompts: PromptSummary[] }>("/api/prompts", { timeoutMs: 20_000 }),
      loadOverview(true)
    ])
      .then(([promptData]) => {
        if (!mounted) return;
        setPrompts(promptData.prompts);
        setSelectedPrompts((current) => current.size > 0 || !promptData.prompts[0] ? current : new Set([promptData.prompts[0].id]));
      })
      .catch((value) => {
        if (mounted) setError(value instanceof Error ? value.message : "No se pudo cargar el procesamiento por lotes.");
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });
    return () => { mounted = false; };
  }, [loadOverview]);

  useEffect(() => {
    if (defaultsInitialized.current || models.length === 0) return;
    const available = new Set(models.map((model) => model.id));
    const favorites = favoriteModels
      .filter((favorite) => favorite.provider === "nanogpt" && available.has(favorite.modelId))
      .map((favorite) => favorite.modelId);
    setSelectedModels(new Set(favorites.length > 0 ? favorites : selectedModel && available.has(selectedModel) ? [selectedModel] : [models[0].id]));
    defaultsInitialized.current = true;
  }, [favoriteModels, models, selectedModel]);

  useEffect(() => {
    if (!batchIsActive) return;
    const timer = window.setInterval(() => {
      void loadOverview(false).catch((value) => setError(value instanceof Error ? value.message : "No se pudo actualizar el lote."));
    }, 1_500);
    return () => window.clearInterval(timer);
  }, [batchIsActive, loadOverview]);

  useEffect(() => {
    if (!batch) return;
    setExpandedVideos((current) => {
      if (current.size > 0) return current;
      return new Set(batch.videos.slice(0, 3).map((video) => video.id));
    });
  }, [batch]);

  function toggleSelection(setter: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) {
    setter((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleModel(modelId: string) {
    setSelectedModels((current) => {
      const next = new Set(current);
      if (next.has(modelId)) next.delete(modelId);
      else if (next.size < 10) next.add(modelId);
      else {
        setError("Puedes seleccionar un máximo de 10 modelos por lote.");
        return current;
      }
      return next;
    });
  }

  function batchRequest(existingResultPolicy?: ExistingResultPolicy) {
    return {
      source: batchSource,
      urls: batchSource === "youtube_urls" ? parsedUrls.valid : [],
      libraryVideoIds: batchSource === "library" ? [...selectedLibraryVideoIds] : [],
      modelIds: [...selectedModels],
      promptIds: [...selectedPrompts],
      concurrencyMode,
      continueOnError,
      reuseExistingResults: false,
      ...(existingResultPolicy ? { existingResultPolicy } : {})
    };
  }

  async function requestStart() {
    setIsActing(true);
    setError("");
    setExistingResultsPreview(null);
    try {
      const preview = await apiFetch<BatchPreviewResponse>("/api/batches/preview", {
        method: "POST",
        timeoutMs: 30_000,
        json: batchRequest()
      });
      if (preview.existingCombinations > 0) setExistingResultsPreview(preview);
      else setConfirmation("start");
    } catch (value) {
      setError(value instanceof Error ? value.message : "No se pudo revisar el lote.");
    } finally {
      setIsActing(false);
    }
  }

  async function startBatch(existingResultPolicy: ExistingResultPolicy = "reprocess") {
    setConfirmation(null);
    setExistingResultsPreview(null);
    setIsActing(true);
    setError("");
    try {
      const created = await apiFetch<Batch>("/api/batches", {
        method: "POST",
        timeoutMs: 30_000,
        json: batchRequest(existingResultPolicy)
      });
      setBatch(created);
      const active = ACTIVE_BATCH_STATUSES.has(created.status);
      observeBatch(created, !active);
      setProcessingMode(active ? { mode: "batch", manualJobs: 0, batchId: created.id } : { mode: "idle", manualJobs: 0 });
      setShowPlanner(false);
      setExpandedVideos(new Set(created.videos.slice(0, 3).map((video) => video.id)));
    } catch (value) {
      if (value instanceof ApiError && value.code === "BATCH_EXISTING_RESULTS_CONFIRMATION_REQUIRED") {
        try {
          const preview = await apiFetch<BatchPreviewResponse>("/api/batches/preview", {
            method: "POST",
            timeoutMs: 30_000,
            json: batchRequest()
          });
          setExistingResultsPreview(preview);
        } catch (previewError) {
          setError(previewError instanceof Error ? previewError.message : "No se pudo revisar el lote.");
        }
      } else {
        setError(value instanceof Error ? value.message : "No se pudo iniciar el lote.");
      }
      await loadOverview(false).catch(() => undefined);
    } finally {
      setIsActing(false);
    }
  }

  async function runAction(action: "pause" | "resume" | "retry" | "cancel") {
    if (!batch) return;
    setConfirmation(null);
    setIsActing(true);
    setError("");
    try {
      const updated = await apiFetch<Batch>(`/api/batches/${encodeURIComponent(batch.id)}${action === "cancel" ? "" : `/${action}`}`, {
        method: action === "cancel" ? "DELETE" : "POST",
        timeoutMs: 30_000
      });
      setBatch(updated);
      observeBatch(updated);
      await loadOverview(false);
    } catch (value) {
      setError(value instanceof Error ? value.message : "No se pudo actualizar el lote.");
    } finally {
      setIsActing(false);
    }
  }

  const startDisabled =
    isActing ||
    isLoadingModels ||
    selectedVideoCount === 0 ||
    selectedVideoCount > 20 ||
    (batchSource === "youtube_urls" && parsedUrls.invalid.length > 0) ||
    selectedModels.size === 0 ||
    selectedPrompts.size === 0 ||
    exceedsProcessLimit ||
    !subscription?.active ||
    processingMode.mode === "manual" ||
    batchIsActive;

  if (isLoading) {
    return <div className="batch-loading" role="status"><Loader2 className="spin" size={18} /> Cargando procesamiento por lotes...</div>;
  }

  return (
    <div className="batch-settings">
      <div className="batch-heading">
        <div>
          <span className="batch-eyebrow">NanoGPT Subscription</span>
          <h3>Procesamiento por lotes</h3>
          <p>Transcribe cada vídeo una sola vez en local y procesa todas las combinaciones seleccionadas mediante la suscripción.</p>
        </div>
        <div className={`batch-subscription ${subscription?.active ? "is-ready" : "is-error"}`}>
          {subscription?.active ? <CheckCircle2 size={18} /> : <CircleAlert size={18} />}
          <div>
            <strong>{subscription?.active ? "Suscripción activa" : "Suscripción no disponible"}</strong>
            <span>
              {subscription?.active
                ? `${subscription.daily?.remaining ?? "—"} operaciones diarias restantes`
                : subscription?.reason || "No se pudo validar la suscripción."}
            </span>
          </div>
          <button type="button" aria-label="Volver a validar la suscripción" onClick={() => void loadOverview(true)}>
            <RefreshCw size={15} />
          </button>
        </div>
      </div>

      {processingMode.mode === "manual" ? (
        <div className="batch-mode-notice" role="status">
          <Clock3 size={18} />
          <div><strong>Procesamiento manual en curso</strong><span>Podrás iniciar el lote cuando finalice o se cancele.</span></div>
        </div>
      ) : null}

      {showPlanner ? (
        <div className="batch-planner">
          <section className="batch-step batch-source-step">
            <div className="batch-step-title"><span>1</span><div><strong>Tipo de lote y vídeos</strong><small>Elige vídeos nuevos o vuelve a procesar contenido guardado en CaptionFlow.</small></div></div>
            <div className="batch-source-options" role="radiogroup" aria-label="Tipo de procesamiento por lotes">
              <label className={batchSource === "youtube_urls" ? "is-selected" : ""}>
                <input type="radio" name="batch-source" value="youtube_urls" checked={batchSource === "youtube_urls"} onChange={() => { setBatchSource("youtube_urls"); setError(""); }} disabled={batchIsActive} />
                <span><strong>Nuevos vídeos de YouTube</strong><small>Pega hasta 20 URL para transcribirlas y procesarlas.</small></span>
              </label>
              <label className={batchSource === "library" ? "is-selected" : ""}>
                <input type="radio" name="batch-source" value="library" checked={batchSource === "library"} onChange={() => { setBatchSource("library"); setError(""); }} disabled={batchIsActive} />
                <span><strong>Vídeos ya procesados</strong><small>Filtra y selecciona vídeos de la biblioteca para analizarlos de nuevo.</small></span>
              </label>
            </div>

            {batchSource === "youtube_urls" ? (
              <div className="batch-urls-step">
                <textarea
                  aria-label="URLs de YouTube para el lote"
                  rows={5}
                  value={urlsText}
                  onChange={(event) => setUrlsText(event.target.value)}
                  placeholder={"https://youtu.be/...\nhttps://www.youtube.com/watch?v=..."}
                  disabled={batchIsActive}
                />
                <div className="batch-url-summary">
                  <span className={parsedUrls.valid.length > 20 ? "is-danger" : ""}>{parsedUrls.valid.length} vídeos únicos</span>
                  {parsedUrls.duplicates ? <span>{parsedUrls.duplicates} duplicados ignorados</span> : null}
                  {parsedUrls.invalid.length ? <span className="is-danger">{parsedUrls.invalid.length} URL no válidas</span> : null}
                </div>
              </div>
            ) : (
              <BatchLibrarySelector
                selectedVideoIds={selectedLibraryVideoIds}
                onChange={setSelectedLibraryVideoIds}
                onLimitReached={() => setError("Puedes seleccionar un máximo de 20 vídeos por lote.")}
                disabled={batchIsActive}
              />
            )}
          </section>

          <div className="batch-selection-grid">
            <section className="batch-step">
              <div className="batch-step-title"><span>2</span><div><strong>Modelos · {selectedModels.size}/10</strong><small>Sólo modelos incluidos en NanoGPT Subscription.</small></div></div>
              <div className="batch-model-filter">
                <input type="search" aria-label="Buscar modelos del lote" placeholder="Buscar modelo..." value={modelQuery} onChange={(event) => setModelQuery(event.target.value)} />
                <button type="button" aria-pressed={showOnlyFavoriteModels} onClick={() => setShowOnlyFavoriteModels((current) => !current)}>{showOnlyFavoriteModels ? "Sólo favoritos" : "Todos"}</button>
              </div>
              <div className="batch-check-list" aria-label="Modelos del lote">
                {visibleModels.map((model) => (
                  <label key={model.id} title={model.id}>
                    <input type="checkbox" checked={selectedModels.has(model.id)} onChange={() => toggleModel(model.id)} />
                    <span><strong>{model.label}</strong><small>{model.id}</small></span>
                    {favoriteModelIds.has(model.id) ? <em>Favorito</em> : null}
                  </label>
                ))}
                {visibleModels.length === 0 ? <div className="batch-model-empty">No hay modelos que coincidan.</div> : null}
              </div>
              <div className="batch-list-actions">
                <button type="button" onClick={() => setSelectedModels(new Set(models.filter((model) => favoriteModelIds.has(model.id)).slice(0, 10).map((model) => model.id)))}>Seleccionar favoritos</button>
                <button type="button" onClick={() => setSelectedModels(new Set())}>Limpiar</button>
              </div>
            </section>

            <section className="batch-step">
              <div className="batch-step-title"><span>3</span><div><strong>Prompts</strong><small>Se guardará una copia exacta dentro de cada tarea.</small></div></div>
              <div className="batch-check-list" aria-label="Prompts del lote">
                {prompts.map((prompt) => (
                  <label key={prompt.id} title={prompt.description || prompt.name}>
                    <input type="checkbox" checked={selectedPrompts.has(prompt.id)} onChange={() => toggleSelection(setSelectedPrompts, prompt.id)} />
                    <span><strong>{prompt.name}</strong><small>{prompt.description || prompt.id}</small></span>
                  </label>
                ))}
              </div>
              <div className="batch-list-actions">
                <button type="button" onClick={() => setSelectedPrompts(new Set(prompts.map((prompt) => prompt.id)))}>Seleccionar todos</button>
                <button type="button" onClick={() => setSelectedPrompts(new Set())}>Limpiar</button>
              </div>
            </section>
          </div>

          <section className="batch-step batch-execution-step">
            <div className="batch-step-title"><span>4</span><div><strong>Ejecución</strong><small>La concurrencia nunca superará los límites de la suscripción.</small></div></div>
            <div className="batch-execution-options">
              <label><span>Concurrencia</span><select value={concurrencyMode} onChange={(event) => setConcurrencyMode(event.target.value as BatchConcurrencyMode)}><option value="conservative">Conservadora · 2 análisis</option><option value="automatic">Automática · 4 análisis</option><option value="fast">Rápida · 6 análisis</option></select></label>
              <label className="batch-checkbox-option"><input type="checkbox" checked={continueOnError} onChange={(event) => setContinueOnError(event.target.checked)} /><span><strong>Continuar ante errores individuales</strong><small>El resto de combinaciones seguirá procesándose.</small></span></label>
              <div className="batch-fixed-rules"><CheckCircle2 size={17} /><span><strong>Transcripción local, completa y reutilizada</strong><small>Sin API de transcripción externa y sin truncamiento.</small></span></div>
            </div>
          </section>

          <div className="batch-plan-footer">
            <div className="batch-workload">
              <strong>{selectedVideoCount} vídeos · {selectedModels.size} modelos · {selectedPrompts.size} prompts</strong>
              <span className={exceedsProcessLimit ? "is-danger" : ""}>
                {combinations} de {MAX_BATCH_PROCESSES} procesos máximos en cola
              </span>
            </div>
            <Button variant="primary" type="button" disabled={startDisabled} onClick={() => void requestStart()}>
              {isActing ? <Loader2 className="spin" size={17} /> : <Play size={17} />} Revisar e iniciar
            </Button>
          </div>
        </div>
      ) : batch ? (
        <BatchMonitor
          batch={batch}
          expandedVideos={expandedVideos}
          isActing={isActing}
          onToggleVideo={(videoId) => setExpandedVideos((current) => {
            const next = new Set(current);
            if (next.has(videoId)) next.delete(videoId); else next.add(videoId);
            return next;
          })}
          onPause={() => void runAction("pause")}
          onResume={() => void runAction("resume")}
          onRetry={() => void runAction("retry")}
          onCancel={() => setConfirmation("cancel")}
          onNewBatch={() => { setShowPlanner(true); setBatch(null); setExpandedVideos(new Set()); }}
        />
      ) : null}

      {error ? <div className="batch-error" role="alert"><CircleAlert size={17} /><span>{error}</span></div> : null}

      {confirmation ? (
        <div className="nested-backdrop batch-confirm-backdrop" role="presentation">
          <div className="batch-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="batch-confirm-title">
            <h3 id="batch-confirm-title">{confirmation === "start" ? "Confirmar procesamiento" : "Cancelar lote"}</h3>
            <p>{confirmation === "start" ? `¿Quieres poner en cola ${combinations} documentos para ${selectedVideoCount} vídeos? No se han detectado combinaciones existentes.` : "¿Seguro que quieres cancelar el lote? Las tareas completadas se conservarán."}</p>
            <div><Button type="button" onClick={() => setConfirmation(null)}>Volver</Button><Button variant={confirmation === "start" ? "primary" : "danger"} type="button" onClick={() => confirmation === "start" ? void startBatch("reprocess") : void runAction("cancel")}>{confirmation === "start" ? "Sí, iniciar" : "Sí, cancelar"}</Button></div>
          </div>
        </div>
      ) : null}

      {existingResultsPreview ? (
        <BatchExistingResultsDialog
          preview={existingResultsPreview}
          isActing={isActing}
          onCancel={() => setExistingResultsPreview(null)}
          onSkip={() => void startBatch("skip")}
          onReprocess={() => void startBatch("reprocess")}
        />
      ) : null}
    </div>
  );
}

type BatchMonitorProps = {
  batch: Batch;
  expandedVideos: Set<string>;
  isActing: boolean;
  onToggleVideo: (videoId: string) => void;
  onPause: () => void;
  onResume: () => void;
  onRetry: () => void;
  onCancel: () => void;
  onNewBatch: () => void;
};

function BatchMonitor({ batch, expandedVideos, isActing, onToggleVideo, onPause, onResume, onRetry, onCancel, onNewBatch }: BatchMonitorProps) {
  const terminal = !ACTIVE_BATCH_STATUSES.has(batch.status);
  const skipped = batch.counts.skipped || 0;
  const resolvedTasks = batch.counts.completed + batch.counts.failed + batch.counts.cancelled + skipped;
  const progressTasks = terminal ? resolvedTasks : batch.counts.completed;
  const progress = batch.counts.total > 0 ? Math.round((progressTasks / batch.counts.total) * 100) : 0;
  const estimatedInputTokens = batch.videos.reduce((total, video) => {
    const taskCount = batch.tasks.filter((task) => task.videoId === video.id).length;
    return total + Math.ceil((video.transcriptCharacters || 0) / 4) * taskCount;
  }, 0);
  return (
    <div className="batch-monitor">
      <div className="batch-monitor-header">
        <div><span className={`batch-status batch-status-${batch.status}`}>{statusLabel(batch.status)}</span><h3>{batch.counts.completed} completados{skipped ? ` · ${skipped} omitidos` : ""} de {batch.counts.total}</h3><p>Creado el {formatDate(batch.createdAt)}</p></div>
        <div className="batch-monitor-actions">
          {batch.status === "running" ? <Button type="button" disabled={isActing} onClick={onPause}><Pause size={16} /> Pausar</Button> : null}
          {batch.status === "paused" || batch.status === "interrupted" ? <Button variant="primary" type="button" disabled={isActing || Boolean(batch.resumeAt && Date.parse(batch.resumeAt) > Date.now())} onClick={onResume}><Play size={16} /> Reanudar</Button> : null}
          {terminal && batch.counts.failed > 0 ? <Button type="button" disabled={isActing} onClick={onRetry}><RotateCcw size={16} /> Reintentar fallidos</Button> : null}
          {!terminal ? <Button variant="danger" type="button" disabled={isActing || batch.status === "cancelling"} onClick={onCancel}><Square size={15} /> Cancelar</Button> : <Button variant="primary" type="button" onClick={onNewBatch}><Play size={16} /> Nuevo lote</Button>}
        </div>
      </div>
      <div className="batch-progress-track"><span style={{ width: `${progress}%` }} /></div>
      <div className="batch-kpis"><span><strong>{batch.counts.running}</strong> procesando</span><span><strong>{batch.counts.queued}</strong> en cola</span>{skipped ? <span><strong>{skipped}</strong> omitidos</span> : null}<span><strong>{batch.counts.failed}</strong> incidencias</span><span><strong>{batch.maxConcurrentAnalyses}</strong> concurrentes</span><span><strong>~{estimatedInputTokens.toLocaleString("es")}</strong> tokens de entrada estimados</span></div>
      {batch.pauseReason ? <div className="batch-pause-reason"><CircleAlert size={17} /><span><strong>{batch.pauseReason}</strong>{batch.resumeAt ? <small>Reanudación disponible: {formatDate(batch.resumeAt)}</small> : null}</span></div> : null}
      <div className="batch-video-list">
        {batch.videos.map((video) => {
          const tasks = batch.tasks.filter((task) => task.videoId === video.id);
          const complete = tasks.filter((task) => task.status === "completed").length;
          const expanded = expandedVideos.has(video.id);
          return (
            <article key={video.id} className={`batch-video-card is-${video.status}`}>
              <button type="button" className="batch-video-header" aria-expanded={expanded} onClick={() => onToggleVideo(video.id)}>
                {expanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                <span className="batch-video-position">{String(video.position).padStart(2, "0")}</span>
                <Video size={17} />
                <span className="batch-video-copy"><strong title={video.title || video.url}>{video.title || video.url}</strong><small>{video.step}{video.transcriptWords ? ` · ${video.transcriptWords.toLocaleString("es")} palabras` : ""}</small></span>
                <span className="batch-video-count">{complete}/{tasks.length}</span>
              </button>
              {expanded ? (
                <div className="batch-task-list">
                  {tasks.map((task) => (
                    <div key={task.id} className="batch-task-row">
                      <span className={`batch-task-indicator is-${taskTone(task.status)}`}>{task.status === "running" ? <Loader2 className="spin" size={14} /> : task.status === "completed" ? <CheckCircle2 size={14} /> : task.status === "skipped" ? <Ban size={14} /> : task.status === "error" || task.status === "blocked" ? <CircleAlert size={14} /> : <Clock3 size={14} />}</span>
                      <span className="batch-task-model" title={task.modelId}>{task.modelLabel}</span>
                      <span className="batch-task-prompt"><FileText size={13} />{task.promptName}</span>
                      <span className="batch-task-step" title={task.error?.message}>{task.error?.message || task.step}</span>
                      {task.result ? <a href={task.result.downloadUrl} download>TXT</a> : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </div>
  );
}

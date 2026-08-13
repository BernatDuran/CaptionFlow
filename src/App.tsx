import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowRight, BarChart3, CircleAlert, Loader2, Moon, Settings, Sun } from "lucide-react";
import { apiFetch } from "./api/client";
import type { Batch, ProcessingMode, ProcessResult } from "./api/types";
import { ProcessingStatus } from "./components/ProcessingStatus";
import { PromptSelector } from "./components/PromptSelector";
import { HistoryPanel } from "./components/HistoryPanel";
import { FavoriteModelSwitcher } from "./components/FavoriteModelSwitcher";
import { Button, IconButton } from "./components/ui";
import { BatchCompletionDialog, ExistingDiagramConfirmDialog, ProcessConfirmationDialog } from "./components/AppDialogs";
import { AppErrorSummary } from "./components/AppErrorSummary";
import { FeatureErrorBoundary } from "./components/FeatureErrorBoundary";
import { useCustomPrompt } from "./hooks/useCustomPrompt";
import { useDiagramActions } from "./hooks/useDiagramActions";
import { useDiagramPrompts } from "./hooks/useDiagramPrompts";
import { useHistory } from "./hooks/useHistory";
import { useProcessJob } from "./hooks/useProcessJob";
import { usePrompts } from "./hooks/usePrompts";
import { useProviderSummary } from "./hooks/useProviderSummary";
import { useTextDocumentModal } from "./hooks/useTextDocumentModal";
import { useTheme } from "./hooks/useTheme";
import { formatModelDisplayId, formatTokenLimitSummary } from "./utils/formatters";
import type { BatchSettingsView, SettingsTab } from "./components/settings/constants";

const AnalyticsDashboard = lazy(() =>
  import("./components/AnalyticsDashboard").then((module) => ({ default: module.AnalyticsDashboard }))
);
const SettingsModal = lazy(() => import("./components/SettingsModal").then((module) => ({ default: module.SettingsModal })));
const ResultPreview = lazy(() => import("./components/ResultPreview").then((module) => ({ default: module.ResultPreview })));
const DiagramModal = lazy(() => import("./components/DiagramModal").then((module) => ({ default: module.DiagramModal })));
const PromptEditorModal = lazy(() => import("./components/PromptEditorModal").then((module) => ({ default: module.PromptEditorModal })));
const TextDisplayModal = lazy(() => import("./components/TextDisplayModal").then((module) => ({ default: module.TextDisplayModal })));
const ACTIVE_BATCH_STATUSES = new Set<Batch["status"]>(["running", "paused", "interrupted", "cancelling"]);

function LazyFeatureFallback() {
  return <div className="feature-loading" role="status">Cargando...</div>;
}

export function App() {
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>("models");
  const [settingsBatchView, setSettingsBatchView] = useState<BatchSettingsView>("planner");
  const [settingsBatchTargetId, setSettingsBatchTargetId] = useState<string | undefined>(undefined);
  const [activeView, setActiveView] = useState<"main" | "analytics">("main");
  const [processingMode, setProcessingMode] = useState<ProcessingMode>({ mode: "idle", manualJobs: 0 });
  const [batchCompletion, setBatchCompletion] = useState<Batch | null>(null);
  const youtubeInputRef = useRef<HTMLInputElement>(null);
  const observedBatchIdRef = useRef<string | undefined>(undefined);
  const processingModePollInFlightRef = useRef(false);
  const notifiedBatchRunsRef = useRef(new Set<string>());
  const { theme, toggleTheme } = useTheme();

  const { error: promptsError, isLoadingPrompts, loadPrompts, prompts, selectedPrompt, setSelectedPrompt } = usePrompts();
  const { diagramPrompts, error: diagramPromptsError } = useDiagramPrompts();
  const historyState = useHistory();
  const { error: historyError, history, loadHistory } = historyState;
  const {
    activeProviderInfo,
    error: providerError,
    isAnalyticsEnabled,
    loadProviderSummary,
    setActiveProviderInfo,
    setIsAnalyticsEnabled
  } = useProviderSummary(isSettingsOpen);
  const customPrompt = useCustomPrompt(prompts, selectedPrompt);
  const {
    abandonTracking,
    cancelProcessConfirmation,
    cancelProcessing,
    confirmProcessWithUnknownLimits,
    error: processError,
    isProcessing,
    isCancelling,
    pendingProcessConfirmation,
    result,
    retryProcessing,
    canRetry,
    retryMode,
    setError: setProcessError,
    setResult,
    startProcess,
    status
  } = useProcessJob({ onCompleted: loadHistory });
  const diagramActions = useDiagramActions({ diagramPrompts, onDiagramChanged: loadHistory });
  const textModal = useTextDocumentModal(history);

  const handleBatchFinished = useCallback((batch: Batch) => {
    const runKey = `${batch.id}:${batch.completedAt || batch.updatedAt}:${batch.status}`;
    if (notifiedBatchRunsRef.current.has(runKey)) return;
    notifiedBatchRunsRef.current.add(runKey);
    setBatchCompletion(batch);
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (!isAnalyticsEnabled && activeView === "analytics") {
      setActiveView("main");
    }
  }, [activeView, isAnalyticsEnabled]);

  useEffect(() => {
    let mounted = true;
    const refresh = async () => {
      if (processingModePollInFlightRef.current) return;
      processingModePollInFlightRef.current = true;
      try {
        const mode = await apiFetch<ProcessingMode>("/api/processing-mode", { timeoutMs: 10_000 });
        if (!mounted) return;
        if (mode.mode === "batch" && mode.batchId) {
          observedBatchIdRef.current = mode.batchId;
        } else if (observedBatchIdRef.current) {
          const finishedBatchId = observedBatchIdRef.current;
          const current = await apiFetch<{ batch: Batch | null }>("/api/batches/current", { timeoutMs: 20_000 });
          if (mounted && current.batch?.id === finishedBatchId && !ACTIVE_BATCH_STATUSES.has(current.batch.status)) {
            handleBatchFinished(current.batch);
          }
          observedBatchIdRef.current = undefined;
        }
        if (mounted) setProcessingMode(mode);
      } catch {
        // El sondeo se reintentará; un fallo transitorio no debe bloquear la interfaz.
      } finally {
        processingModePollInFlightRef.current = false;
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1_500);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, [handleBatchFinished]);

  const isManualBlockedByBatch = processingMode.mode === "batch";

  const canProcess = useMemo(
    () => youtubeUrl.trim().length > 0 && Boolean(selectedPrompt) && !isProcessing && !isLoadingPrompts && !isManualBlockedByBatch,
    [isLoadingPrompts, isManualBlockedByBatch, isProcessing, selectedPrompt, youtubeUrl]
  );

  const visibleErrors = [
    { source: "Procesamiento", message: processError },
    { source: "Prompts", message: promptsError },
    { source: "Diagramas", message: diagramPromptsError },
    { source: "Historial", message: historyError },
    { source: "Proveedor", message: providerError },
    { source: "Diagrama", message: diagramActions.error },
    { source: "Documento", message: textModal.error }
  ];

  function handlePromptChange(value: string) {
    setSelectedPrompt(value);
    customPrompt.resetCustomPrompt();
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canProcess) return;
    void startProcess({
      youtubeUrl,
      promptId: selectedPrompt,
      customPromptContent: customPrompt.isCustomPromptEnabled ? customPrompt.customPromptContent : undefined
    });
  }

  function handleUseHistoryVideoUrl(url: string) {
    setYoutubeUrl(url);
    youtubeInputRef.current?.focus();
    youtubeInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function openSettings(tab: SettingsTab, batchView: BatchSettingsView = "planner", batchTargetId?: string) {
    setSettingsInitialTab(tab);
    setSettingsBatchView(batchView);
    setSettingsBatchTargetId(batchTargetId);
    setIsSettingsOpen(true);
  }

  async function handleOpenHistory(filename: string) {
    setProcessError("");
    try {
      const data = await apiFetch<
        Pick<ProcessResult, "filename" | "markdown" | "downloadUrl" | "pdfUrl"> & {
          metadata?: Partial<ProcessResult["metadata"]> & {
            promptName?: string;
            videoTitle?: string;
            transcriptLanguage?: string;
            transcriptWords?: number;
          };
        }
      >(`/api/results/${encodeURIComponent(filename)}`);
      setResult(textModal.metadataFromHistoryResult(data));
    } catch (err) {
      setProcessError(err instanceof Error ? err.message : "No se pudo abrir el documento.");
    }
  }

  return (
    <main className="app-shell">
      <div className="top-action-buttons">
        <IconButton type="button" aria-label={theme === "dark" ? "Activar modo claro" : "Activar modo oscuro"} onClick={toggleTheme}>
          {theme === "dark" ? <Sun size={20} /> : <Moon size={20} />}
        </IconButton>
        {activeView !== "analytics" ? (
          <>
          {isAnalyticsEnabled ? (
            <IconButton type="button" aria-label="Abrir analitica" onClick={() => setActiveView("analytics")}>
              <BarChart3 size={20} />
            </IconButton>
          ) : null}
          <IconButton type="button" aria-label="Abrir configuracion" onClick={() => openSettings("models")}>
            <Settings size={20} />
          </IconButton>
          </>
        ) : null}
      </div>

      {activeView === "analytics" && isAnalyticsEnabled ? (
        <FeatureErrorBoundary feature="la analitica" onRetry={() => window.location.reload()}>
          <Suspense fallback={<div className="analytics-loading" role="status">Cargando analitica...</div>}>
            <AnalyticsDashboard theme={theme} onBack={() => setActiveView("main")} />
          </Suspense>
        </FeatureErrorBoundary>
      ) : (
        <section className="workspace">
          <div className="title-block">
            <h1>CaptionFlow</h1>
            <p>Convierte transcripciones de YouTube en documentos Markdown listos para usar.</p>
          </div>

          <form className="process-panel" onSubmit={handleSubmit}>
            <div className="field youtube-url-field">
              <label htmlFor="youtube-url">URL de YouTube</label>
              <input
                id="youtube-url"
                ref={youtubeInputRef}
                type="url"
                value={youtubeUrl}
                onChange={(event) => setYoutubeUrl(event.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
                disabled={isProcessing || isManualBlockedByBatch}
              />
              {activeProviderInfo ? (
                <FavoriteModelSwitcher
                  activeProviderInfo={activeProviderInfo}
                  disabled={isProcessing || processingMode.mode !== "idle"}
                  onOpenSettings={() => openSettings("models")}
                  onModelChanged={(model) => {
                    setActiveProviderInfo({
                      providerId: model.provider,
                      providerName: model.providerName,
                      modelId: model.modelId,
                      modelLabel: formatModelDisplayId(model.modelId, model.provider),
                      maxInputTokens: model.maxInputTokens,
                      tokenSummary: formatTokenLimitSummary(model.maxInputTokens)
                    });
                  }}
                />
              ) : null}
            </div>

            <PromptSelector
              prompts={prompts}
              value={selectedPrompt}
              onChange={handlePromptChange}
              disabled={isProcessing || isLoadingPrompts || isManualBlockedByBatch}
              isCustomizing={customPrompt.isCustomPromptEnabled}
              onToggleCustomizing={customPrompt.handleToggleCustomPrompt}
            />

            <Button variant="primary" type="submit" disabled={!canProcess}>
              {isProcessing ? <Loader2 className="spin" size={18} /> : null}
              {isManualBlockedByBatch ? "Lote en curso" : "Procesar"}
            </Button>
          </form>

          {isManualBlockedByBatch ? (
            <div className="manual-processing-blocked" role="status">
              <CircleAlert size={19} aria-hidden="true" />
              <span>
                <strong>Procesamiento por lotes en curso</strong>
                <small>El procesamiento manual volverá a estar disponible cuando finalice o se cancele.</small>
              </span>
              <button type="button" onClick={() => openSettings("batch", "current", processingMode.batchId)}>
                Ver lote <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
          ) : null}

          <ProcessingStatus
            status={status}
            isProcessing={isProcessing}
            isCancelling={isCancelling}
            canRetry={canRetry}
            onCancel={() => void cancelProcessing()}
            onRetry={() => void retryProcessing()}
            retryLabel={retryMode === "tracking" ? "Reanudar seguimiento" : "Reintentar proceso"}
            onAbandon={abandonTracking}
          />

          <AppErrorSummary errors={visibleErrors} />

          <HistoryPanel
            historyState={historyState}
            activeVideoUrl={youtubeUrl}
            onOpen={handleOpenHistory}
            onDiagram={diagramActions.handleDiagram}
            onViewTranscript={textModal.handleViewTranscript}
            onUseVideoUrl={handleUseHistoryVideoUrl}
            diagramPrompts={diagramPrompts}
            diagramFilename={diagramActions.diagramFilename}
            onHistoryChanged={loadHistory}
          />
        </section>
      )}

      {result ? (
        <FeatureErrorBoundary feature="la vista del documento" onRetry={() => setResult(null)}>
          <Suspense fallback={<LazyFeatureFallback />}>
            <ResultPreview
              result={result}
              onClose={() => setResult(null)}
              onDiagram={diagramActions.handleDiagram}
              onViewPrompt={textModal.handleViewPrompt}
              onViewTranscript={textModal.handleViewTranscript}
              diagramPrompts={diagramPrompts}
              historyItem={history.find((item) => item.filename === result.filename)}
              isDiagramLoading={Boolean(diagramActions.diagramFilename)}
            />
          </Suspense>
        </FeatureErrorBoundary>
      ) : null}

      {diagramActions.diagram ? (
        <FeatureErrorBoundary feature="el diagrama" onRetry={diagramActions.closeDiagram}>
          <Suspense fallback={<LazyFeatureFallback />}>
            <DiagramModal
              title={diagramActions.diagram.title}
              mermaidCode={diagramActions.diagram.mermaidCode}
              warning={diagramActions.diagram.warning}
              onClose={diagramActions.closeDiagram}
            />
          </Suspense>
        </FeatureErrorBoundary>
      ) : null}

      <ProcessConfirmationDialog
        confirmation={pendingProcessConfirmation}
        onCancel={cancelProcessConfirmation}
        onConfirm={confirmProcessWithUnknownLimits}
      />

      <ExistingDiagramConfirmDialog
        choice={diagramActions.pendingDiagramChoice}
        onCancel={() => diagramActions.setPendingDiagramChoice(null)}
        onOpenExisting={(choice) => void diagramActions.handleOpenExistingDiagram(choice.filename, choice.promptId)}
        onGenerateNew={(choice) => void diagramActions.handleDiagram(choice.filename, choice.promptId, "generate")}
      />

      <BatchCompletionDialog
        batch={batchCompletion}
        onClose={() => setBatchCompletion(null)}
        onViewDetails={() => {
          const batchId = batchCompletion?.id;
          setBatchCompletion(null);
          openSettings("batch", "details", batchId);
        }}
      />

      {customPrompt.isEditorModalOpen ? (
        <Suspense fallback={<LazyFeatureFallback />}>
          <PromptEditorModal
            initialPrompt={customPrompt.customPromptContent}
            onSave={customPrompt.handleSaveCustomPrompt}
            onClose={customPrompt.resetCustomPrompt}
          />
        </Suspense>
      ) : null}

      {textModal.textModalConfig ? (
        <Suspense fallback={<LazyFeatureFallback />}>
          <TextDisplayModal {...textModal.textModalConfig} onClose={textModal.closeTextModal} />
        </Suspense>
      ) : null}

      {isSettingsOpen ? (
        <Suspense fallback={<LazyFeatureFallback />}>
          <SettingsModal
            key={`${settingsInitialTab}:${settingsBatchView}:${settingsBatchTargetId || "default"}`}
            initialTab={settingsInitialTab}
            batchInitialView={settingsBatchView}
            batchTargetId={settingsBatchTargetId}
            processingMode={processingMode}
            onClose={() => setIsSettingsOpen(false)}
            onPromptsChanged={loadPrompts}
            onBatchFinished={handleBatchFinished}
            onSettingsChanged={(settings) => {
              setIsAnalyticsEnabled(Boolean(settings.analyticsEnabled));
              void loadProviderSummary();
            }}
          />
        </Suspense>
      ) : null}

      {diagramActions.diagramFilename || diagramActions.canRetryDiagram ? (
        <div className="thinking-toast" role="status" aria-live="polite">
          <Loader2 className="spin" size={17} />
          <span>{diagramActions.diagramStatus || "Generando diagrama"}</span>
          {diagramActions.canRetryDiagram ? (
            <>
              <button type="button" onClick={() => void diagramActions.retryDiagram()}>Reintentar</button>
              <button type="button" onClick={diagramActions.abandonDiagramTracking}>Dejar de esperar</button>
            </>
          ) : (
            <button type="button" onClick={() => void diagramActions.cancelDiagram()}>Cancelar</button>
          )}
        </div>
      ) : null}
    </main>
  );
}

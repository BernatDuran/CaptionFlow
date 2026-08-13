import { useEffect, useId, useMemo, useState } from "react";
import {
  Archive,
  CheckSquare2,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  FileText,
  FolderArchive,
  Loader2,
  RotateCcw,
  SquareX
} from "lucide-react";
import { apiDownload, apiFetch } from "../../api/client";
import type { BulkDownloadLibraryResponse, BulkDownloadRequest, BulkDownloadVideo } from "../../api/types";
import { ConfirmModal, ModalHeader, ModalShell } from "../ModalShell";
import { Button, EmptyState } from "../ui";
import {
  EMPTY_BULK_DOWNLOAD_FILTERS,
  bulkDownloadFilterOptions,
  filterBulkDownloadVideos,
  type BulkDownloadFilters
} from "./bulkDownloadFilters";
import {
  emptyBulkDownloadSelection,
  selectEverything,
  setDocumentSelected,
  setVideoSelected
} from "./bulkDownloadSelection";

type BulkDownloadModalProps = {
  onClose: () => void;
};

function videoCode(position: number) {
  return String(position).padStart(2, "0");
}

function formatMonth(value: string) {
  const [year, month] = value.split("-").map(Number);
  if (!year || !month) return value;
  return new Intl.DateTimeFormat("es", { month: "long", year: "numeric" }).format(new Date(year, month - 1, 1));
}

function formatProcessedAt(value?: string) {
  if (!value) return "Fecha no disponible";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Fecha no disponible";
  return new Intl.DateTimeFormat("es", { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function BulkDownloadModal({ onClose }: BulkDownloadModalProps) {
  const titleId = useId();
  const treeId = useId();
  const [library, setLibrary] = useState<BulkDownloadLibraryResponse | null>(null);
  const [selection, setSelection] = useState(emptyBulkDownloadSelection);
  const [expandedVideoIds, setExpandedVideoIds] = useState<Set<string>>(new Set());
  const [filters, setFilters] = useState<BulkDownloadFilters>(EMPTY_BULK_DOWNLOAD_FILTERS);
  const [isLoading, setIsLoading] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState(false);
  const [isDownloadConfirmOpen, setIsDownloadConfirmOpen] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    apiFetch<BulkDownloadLibraryResponse>("/api/bulk-download/library", { signal: controller.signal })
      .then((response) => setLibrary(response))
      .catch((reason) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "No se pudo cargar la biblioteca.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, []);

  const videos = library?.videos || [];
  const options = useMemo(() => bulkDownloadFilterOptions(videos, filters), [filters, videos]);
  const filteredVideos = useMemo(() => filterBulkDownloadVideos(videos, filters), [filters, videos]);
  const selectedVideoCount = selection.videoIds.size;
  const selectedDocumentCount = selection.documentFilenames.size;

  function updateFilter(key: keyof BulkDownloadFilters, value: string) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  function toggleExpanded(videoId: string) {
    setExpandedVideoIds((current) => {
      const next = new Set(current);
      if (next.has(videoId)) next.delete(videoId);
      else next.add(videoId);
      return next;
    });
  }

  function requestCancel() {
    if (isGenerating) return;
    setIsCancelConfirmOpen(true);
  }

  function confirmCancel() {
    setSelection(emptyBulkDownloadSelection());
    setExpandedVideoIds(new Set());
    setIsCancelConfirmOpen(false);
    onClose();
  }

  async function confirmDownload() {
    if (!selectedVideoCount || isGenerating) return;
    setIsGenerating(true);
    setError("");
    setSuccess("");
    try {
      const payload: BulkDownloadRequest = {
        videoIds: [...selection.videoIds],
        documentFilenames: [...selection.documentFilenames]
      };
      const result = await apiDownload("/api/bulk-download/archive", {
        method: "POST",
        json: payload,
        timeoutMs: 120_000
      });
      const filename = result.filename || "CaptionFlow_Zip.zip";
      triggerBrowserDownload(result.blob, filename);
      setIsDownloadConfirmOpen(false);
      setSuccess(`${filename} se ha generado correctamente.`);
    } catch (reason) {
      setIsDownloadConfirmOpen(false);
      setError(reason instanceof Error ? reason.message : "No se pudo generar el archivo ZIP.");
    } finally {
      setIsGenerating(false);
    }
  }

  return (
    <ModalShell className="bulk-download-modal" labelledBy={titleId} nested onClose={requestCancel}>
      <ModalHeader
        title="Seleccionar contenido"
        subtitle="Elige vídeos, documentos procesados y construye una descarga ZIP trazable."
        titleId={titleId}
        onClose={requestCancel}
        className="bulk-download-header"
      >
        <div className="bulk-download-title-icon" aria-hidden="true"><FolderArchive size={20} /></div>
      </ModalHeader>

      <div className="bulk-download-filters" aria-label="Filtros de la biblioteca">
        <label>
          <span>Canal</span>
          <select value={filters.channel} onChange={(event) => updateFilter("channel", event.target.value)}>
            <option value="">Todos los canales</option>
            {options.channels.map((channel) => <option key={channel} value={channel}>{channel}</option>)}
          </select>
        </label>
        <label>
          <span>Fecha de procesamiento</span>
          <select value={filters.month} onChange={(event) => updateFilter("month", event.target.value)}>
            <option value="">Todos los meses</option>
            {options.months.map((month) => <option key={month} value={month}>{formatMonth(month)}</option>)}
          </select>
        </label>
        <label>
          <span>Modelo</span>
          <select value={filters.model} onChange={(event) => updateFilter("model", event.target.value)}>
            <option value="">Todos los modelos</option>
            {options.models.map((model) => <option key={model} value={model}>{model}</option>)}
          </select>
        </label>
        <label>
          <span>Prompt</span>
          <select value={filters.promptId} onChange={(event) => updateFilter("promptId", event.target.value)}>
            <option value="">Todos los prompts</option>
            {options.prompts.map((prompt) => (
              <option key={prompt.id} value={prompt.id}>{prompt.code} · {prompt.name}</option>
            ))}
          </select>
        </label>
        <Button
          type="button"
          variant="secondary"
          className="bulk-filter-reset"
          aria-label="Restablecer filtros"
          title="Restablecer filtros"
          onClick={() => setFilters(EMPTY_BULK_DOWNLOAD_FILTERS)}
          disabled={Object.values(filters).every((value) => !value)}
        >
          <RotateCcw size={16} />
        </Button>
      </div>

      <div className="bulk-download-toolbar">
        <div className="bulk-download-toolbar-group" aria-label="Acciones de selección">
          <Button type="button" compact onClick={() => setSelection(selectEverything(videos))} disabled={!videos.length || isLoading}>
            <CheckSquare2 size={16} /> Seleccionar todo
          </Button>
          <Button type="button" compact onClick={() => setSelection(emptyBulkDownloadSelection())} disabled={!selectedVideoCount && !selectedDocumentCount}>
            <SquareX size={16} /> Deseleccionar todo
          </Button>
        </div>
        <div className="bulk-download-toolbar-group" aria-label="Acciones de expansión">
          <Button type="button" compact onClick={() => setExpandedVideoIds(new Set(videos.map((video) => video.id)))} disabled={!videos.length}>
            <ChevronsUpDown size={16} /> Expandir todo
          </Button>
          <Button type="button" compact onClick={() => setExpandedVideoIds(new Set())} disabled={!expandedVideoIds.size}>
            <ChevronsDownUp size={16} /> Contraer todo
          </Button>
        </div>
        <span className="bulk-download-result-count">{filteredVideos.length} de {videos.length} vídeos</span>
      </div>

      <div className="bulk-download-content">
        {isLoading ? (
          <div className="bulk-download-loading" role="status"><Loader2 className="spin" size={22} /> Cargando biblioteca…</div>
        ) : filteredVideos.length ? (
          <div id={treeId} className="bulk-download-tree" role="tree" aria-label="Vídeos y documentos procesados" aria-multiselectable="true">
            {filteredVideos.map((video) => {
              const sourceVideo = videos.find((candidate) => candidate.id === video.id) || video;
              const isSelected = selection.videoIds.has(video.id);
              const isExpanded = expandedVideoIds.has(video.id);
              const childrenId = `${treeId}-${video.position}-documents`;
              const selectedChildren = sourceVideo.documents.filter((document) => selection.documentFilenames.has(document.filename)).length;
              return (
                <div key={video.id} className={`bulk-video${isSelected ? " is-selected" : ""}`}>
                  <div className="bulk-video-row" role="treeitem" aria-expanded={isExpanded} aria-selected={isSelected}>
                    <button
                      type="button"
                      className="bulk-tree-chevron"
                      aria-label={`${isExpanded ? "Contraer" : "Expandir"} ${video.title}`}
                      aria-controls={childrenId}
                      aria-expanded={isExpanded}
                      onClick={() => toggleExpanded(video.id)}
                    >
                      {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                    </button>
                    <label className="bulk-tree-checkbox" title={isSelected ? "Deseleccionar vídeo" : "Seleccionar vídeo"}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(event) => setSelection((current) => setVideoSelected(current, sourceVideo, event.target.checked))}
                      />
                      <span className="sr-only">Seleccionar vídeo {video.title}</span>
                    </label>
                    <span className="bulk-video-code">{videoCode(video.position)}</span>
                    <span className="bulk-video-title" title={video.title}>{video.title}</span>
                    <span className="bulk-video-meta">
                      {video.documents.length === sourceVideo.documents.length
                        ? `${sourceVideo.documents.length} documentos`
                        : `${video.documents.length} de ${sourceVideo.documents.length} documentos`}
                      {selectedChildren ? <em>{selectedChildren} seleccionados</em> : null}
                    </span>
                  </div>

                  {isExpanded ? (
                    <div id={childrenId} className="bulk-document-group" role="group">
                      {video.documents.length ? video.documents.map((document) => {
                        const documentSelected = selection.documentFilenames.has(document.filename);
                        return (
                          <label
                            key={document.filename}
                            className={`bulk-document-row${documentSelected ? " is-selected" : ""}${!isSelected ? " is-disabled" : ""}`}
                            role="treeitem"
                            aria-selected={documentSelected}
                            title={`${document.model} · Prompt ${document.promptCode}: ${document.promptName}`}
                          >
                            <span className="bulk-document-indent" aria-hidden="true" />
                            <input
                              type="checkbox"
                              checked={documentSelected}
                              disabled={!isSelected}
                              onChange={(event) => setSelection((current) =>
                                setDocumentSelected(current, sourceVideo, document.filename, event.target.checked)
                              )}
                            />
                            <FileText size={15} aria-hidden="true" />
                            <span className="bulk-document-model">{document.model}</span>
                            <span className="bulk-document-prompt">Prompt {document.promptCode} · {document.promptName}</span>
                            <time dateTime={document.processedAt}>{formatProcessedAt(document.processedAt)}</time>
                          </label>
                        );
                      }) : (
                        <div className="bulk-document-empty">No hay documentos que coincidan con los filtros actuales.</div>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState className="bulk-download-empty">No hay vídeos que coincidan con los filtros seleccionados.</EmptyState>
        )}
      </div>

      {error ? <div className="bulk-download-feedback is-error" role="alert">{error}</div> : null}
      {success ? <div className="bulk-download-feedback is-success" role="status">{success}</div> : null}

      <footer className="bulk-download-footer">
        <div className="bulk-download-summary" aria-live="polite">
          <strong>{selectedVideoCount} vídeos seleccionados</strong>
          <span>·</span>
          <strong>{selectedDocumentCount} documentos procesados seleccionados</strong>
        </div>
        <div className="bulk-download-actions">
          <Button type="button" onClick={requestCancel} disabled={isGenerating}>Cancelar</Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => setIsDownloadConfirmOpen(true)}
            disabled={!selectedVideoCount || isGenerating}
          >
            {isGenerating ? <Loader2 className="spin" size={17} /> : <Download size={17} />}
            {isGenerating ? "Generando ZIP…" : "Descargar"}
          </Button>
        </div>
      </footer>

      {isCancelConfirmOpen ? (
        <ConfirmModal
          nested
          className="bulk-download-confirm-modal"
          title="Cancelar selección"
          onClose={() => setIsCancelConfirmOpen(false)}
          actions={
            <>
              <Button type="button" onClick={() => setIsCancelConfirmOpen(false)}>Volver</Button>
              <Button type="button" variant="danger" onClick={confirmCancel}>Sí, cancelar</Button>
            </>
          }
        >
          <p>¿Seguro que quieres cancelar?</p>
          <p>Se perderá la selección realizada.</p>
        </ConfirmModal>
      ) : null}

      {isDownloadConfirmOpen ? (
        <ConfirmModal
          nested
          className="bulk-download-confirm-modal"
          title="Confirmar descarga"
          onClose={() => !isGenerating && setIsDownloadConfirmOpen(false)}
          actions={
            <>
              <Button type="button" onClick={() => setIsDownloadConfirmOpen(false)} disabled={isGenerating}>Cancelar</Button>
              <Button type="button" variant="primary" onClick={() => void confirmDownload()} disabled={isGenerating}>
                {isGenerating ? <Loader2 className="spin" size={16} /> : <Archive size={16} />}
                {isGenerating ? "Generando…" : "Sí, descargar"}
              </Button>
            </>
          }
        >
          <p>¿Quieres descargar {selectedVideoCount} vídeos con {selectedDocumentCount} documentos procesados?</p>
        </ConfirmModal>
      ) : null}
    </ModalShell>
  );
}

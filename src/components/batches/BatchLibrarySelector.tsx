import { useEffect, useMemo, useState } from "react";
import { CheckSquare2, CircleAlert, Database, Loader2, RotateCcw, Search, SquareX } from "lucide-react";
import { apiFetch } from "../../api/client";
import type { BulkDownloadLibraryResponse } from "../../api/types";
import {
  bulkDownloadFilterOptions,
  EMPTY_BULK_DOWNLOAD_FILTERS,
  filterBulkDownloadVideos,
  type BulkDownloadFilters
} from "../downloads/bulkDownloadFilters";

type BatchLibrarySelectorProps = {
  selectedVideoIds: Set<string>;
  onChange: (selection: Set<string>) => void;
  onLimitReached: () => void;
  disabled?: boolean;
  maxVideos?: number;
};

function formatMonth(value: string) {
  const [year, month] = value.split("-").map(Number);
  if (!year || !month) return value;
  return new Intl.DateTimeFormat("es", { month: "long", year: "numeric" }).format(new Date(year, month - 1, 1));
}

function formatDuration(seconds?: number) {
  if (!seconds) return "Duración desconocida";
  const minutes = Math.floor(seconds / 60);
  const remaining = Math.round(seconds % 60);
  return `${minutes}:${String(remaining).padStart(2, "0")}`;
}

export function BatchLibrarySelector({
  selectedVideoIds,
  onChange,
  onLimitReached,
  disabled,
  maxVideos = 20
}: BatchLibrarySelectorProps) {
  const [library, setLibrary] = useState<BulkDownloadLibraryResponse | null>(null);
  const [filters, setFilters] = useState<BulkDownloadFilters>(EMPTY_BULK_DOWNLOAD_FILTERS);
  const [query, setQuery] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setError("");
    apiFetch<BulkDownloadLibraryResponse>("/api/batches/library", { signal: controller.signal, timeoutMs: 30_000 })
      .then((response) => {
        setLibrary(response);
        const available = new Set(response.videos.map((video) => video.id));
        const next = new Set([...selectedVideoIds].filter((id) => available.has(id)));
        if (next.size !== selectedVideoIds.size) onChange(next);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "No se pudo cargar la biblioteca.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
    // La selección sólo se depura cuando llega una nueva biblioteca.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const videos = library?.videos || [];
  const options = useMemo(() => bulkDownloadFilterOptions(videos, filters, query), [filters, query, videos]);
  const filteredVideos = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase("es");
    return filterBulkDownloadVideos(videos, filters).filter((video) => {
      if (!normalizedQuery) return true;
      return [video.title, video.channelName, video.videoUrl]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("es")
        .includes(normalizedQuery);
    });
  }, [filters, query, videos]);

  function updateFilter(key: keyof BulkDownloadFilters, value: string) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  function toggleVideo(videoId: string) {
    const next = new Set(selectedVideoIds);
    if (next.has(videoId)) next.delete(videoId);
    else if (next.size < maxVideos) next.add(videoId);
    else {
      onLimitReached();
      return;
    }
    onChange(next);
  }

  function selectVisible() {
    const next = new Set(selectedVideoIds);
    for (const video of filteredVideos) {
      if (next.size >= maxVideos) break;
      next.add(video.id);
    }
    if (filteredVideos.some((video) => !next.has(video.id))) onLimitReached();
    onChange(next);
  }

  function deselectVisible() {
    const visible = new Set(filteredVideos.map((video) => video.id));
    onChange(new Set([...selectedVideoIds].filter((id) => !visible.has(id))));
  }

  const filtersActive = Boolean(query || Object.values(filters).some(Boolean));

  return (
    <div className="batch-library-selector">
      <div className="batch-library-filters" aria-label="Filtros de vídeos procesados">
        <label className="batch-library-search">
          <span className="sr-only">Buscar vídeos procesados</span>
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar por título, canal o URL..."
            disabled={disabled}
          />
        </label>
        <label><span>Canal</span><select value={filters.channel} onChange={(event) => updateFilter("channel", event.target.value)} disabled={disabled}><option value="">Todos</option>{options.channels.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
        <label><span>Fecha</span><select value={filters.month} onChange={(event) => updateFilter("month", event.target.value)} disabled={disabled}><option value="">Todas</option>{options.months.map((value) => <option key={value} value={value}>{formatMonth(value)}</option>)}</select></label>
        <label><span>Modelo previo</span><select value={filters.model} onChange={(event) => updateFilter("model", event.target.value)} disabled={disabled}><option value="">Todos</option>{options.models.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
        <label><span>Prompt previo</span><select value={filters.promptId} onChange={(event) => updateFilter("promptId", event.target.value)} disabled={disabled}><option value="">Todos</option>{options.prompts.map((prompt) => <option key={prompt.id} value={prompt.id}>{prompt.code} · {prompt.name}</option>)}</select></label>
        <label><span>N.º documentos</span><select value={filters.documentCount} onChange={(event) => updateFilter("documentCount", event.target.value)} disabled={disabled}><option value="">Cualquiera</option>{options.documentCounts.map((value) => <option key={value} value={value}>{value} {value === 1 ? "documento" : "documentos"}</option>)}</select></label>
        <button
          type="button"
          className="batch-library-reset"
          aria-label="Restablecer filtros de vídeos"
          title="Restablecer filtros"
          disabled={disabled || !filtersActive}
          onClick={() => { setFilters(EMPTY_BULK_DOWNLOAD_FILTERS); setQuery(""); }}
        ><RotateCcw size={15} /></button>
      </div>

      <div className="batch-library-toolbar">
        <div>
          <button type="button" onClick={selectVisible} disabled={disabled || filteredVideos.length === 0}><CheckSquare2 size={14} /> Seleccionar visibles</button>
          <button type="button" onClick={deselectVisible} disabled={disabled || !filteredVideos.some((video) => selectedVideoIds.has(video.id))}><SquareX size={14} /> Deseleccionar visibles</button>
          <button type="button" onClick={() => onChange(new Set())} disabled={disabled || selectedVideoIds.size === 0}>Limpiar selección</button>
        </div>
        <span><strong>{selectedVideoIds.size}/{maxVideos}</strong> seleccionados · {filteredVideos.length} de {videos.length} visibles</span>
      </div>

      {isLoading ? (
        <div className="batch-library-state" role="status"><Loader2 className="spin" size={18} /> Cargando vídeos procesados…</div>
      ) : error ? (
        <div className="batch-library-state is-error" role="alert"><CircleAlert size={18} /> {error}</div>
      ) : filteredVideos.length === 0 ? (
        <div className="batch-library-state"><Database size={20} /><strong>No hay vídeos que coincidan</strong><span>Ajusta los filtros o procesa primero un vídeo.</span></div>
      ) : (
        <div className="batch-library-list" role="group" aria-label="Vídeos procesados disponibles">
          {filteredVideos.map((video) => {
            const checked = selectedVideoIds.has(video.id);
            return (
              <label key={video.id} className={checked ? "is-selected" : ""} title={video.title}>
                <input type="checkbox" checked={checked} onChange={() => toggleVideo(video.id)} disabled={disabled} />
                <span className="batch-library-position">{String(video.position).padStart(2, "0")}</span>
                <span className="batch-library-video-copy"><strong>{video.title}</strong><small>{video.channelName || "Canal desconocido"} · {formatDuration(video.durationSeconds)}</small></span>
                <span className="batch-library-document-count">{video.documents.length} doc.</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

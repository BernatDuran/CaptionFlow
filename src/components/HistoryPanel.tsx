import { useMemo, useState } from "react";
import type { DiagramPromptOption, HistoryItem } from "../api/types";
import type { useHistory } from "../hooks/useHistory";
import { useHistoryDeletion } from "../hooks/useHistoryDeletion";
import { DeleteConfirmationModal } from "./history/DeleteConfirmationModal";
import { HistoryFilters } from "./history/HistoryFilters";
import { HistoryGroup } from "./history/HistoryGroup";
import { HistoryHeader } from "./history/HistoryHeader";
import type { HistoryGroup as HistoryGroupType } from "./history/types";

export type { HistoryItem };

type HistoryPanelProps = {
  historyState: ReturnType<typeof useHistory>;
  onOpen: (filename: string) => void;
  onDiagram: (filename: string, promptId: string, mode?: "confirm" | "generate") => void;
  onViewTranscript?: (filename: string) => void;
  onUseVideoUrl?: (url: string) => void;
  activeVideoUrl?: string;
  diagramPrompts: DiagramPromptOption[];
  diagramFilename?: string;
  onHistoryChanged?: () => void | Promise<void>;
};

function groupPageItems(items: HistoryItem[]) {
  const groups = new Map<string, HistoryGroupType>();
  for (const item of items) {
    const key = item.videoUrl || item.videoTitle || item.title || item.filename;
    const current = groups.get(key);
    if (current) {
      current.items.push(item);
      continue;
    }
    groups.set(key, {
      videoId: key,
      title: item.videoTitle || item.title,
      channelName: item.channelName,
      latestDate: item.processedAt || item.createdAt,
      uploadDate: item.uploadDate,
      durationSeconds: item.durationSeconds,
      items: [item]
    });
  }
  return [...groups.values()];
}

function getYoutubeVideoId(value?: string) {
  const rawUrl = value?.trim();
  if (!rawUrl) return undefined;

  try {
    const parsed = new URL(rawUrl.startsWith("http") ? rawUrl : `https://${rawUrl}`);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    if (host === "youtu.be") return parsed.pathname.split("/").filter(Boolean)[0];
    if (host !== "youtube.com" && host !== "m.youtube.com") return undefined;
    if (parsed.pathname === "/watch") return parsed.searchParams.get("v") || undefined;
    const [kind, id] = parsed.pathname.split("/").filter(Boolean);
    return kind === "shorts" ? id : undefined;
  } catch {
    return undefined;
  }
}

export function HistoryPanel({
  historyState,
  onOpen,
  onDiagram,
  onViewTranscript,
  onUseVideoUrl,
  activeVideoUrl,
  diagramPrompts,
  diagramFilename,
  onHistoryChanged
}: HistoryPanelProps) {
  const deletion = useHistoryDeletion({ onHistoryChanged });
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const groupedItems = useMemo(() => groupPageItems(historyState.history), [historyState.history]);
  const activeVideoId = getYoutubeVideoId(activeVideoUrl);

  function toggleGroup(videoId: string) {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(videoId)) next.delete(videoId);
      else next.add(videoId);
      return next;
    });
  }

  return (
    <section className="history-section" aria-label="Historial">
      <HistoryHeader
        documentCount={historyState.pagination.totalItems}
        groupCount={historyState.pagination.totalGroups}
        sortDirection={historyState.sortDirection}
        sortKey={historyState.sortKey}
        uniqueChannelsCount={historyState.summary.uniqueChannels}
        onSortDirectionChange={historyState.setSortDirection}
        onSortKeyChange={historyState.setSortKey}
      />

      <HistoryFilters
        channelFilter={historyState.channelFilter}
        channelOptions={historyState.channelOptions}
        diagramFilter={historyState.diagramFilter}
        modelFilter={historyState.modelFilter}
        modelOptions={historyState.modelOptions}
        monthFilter={historyState.monthFilter}
        monthOptions={historyState.monthOptions}
        query={historyState.query}
        onChannelChange={historyState.setChannelFilter}
        onDiagramChange={historyState.setDiagramFilter}
        onModelChange={historyState.setModelFilter}
        onMonthChange={historyState.setMonthFilter}
        onQueryChange={historyState.setQuery}
      />

      {historyState.isHistoryLoading && historyState.history.length === 0 ? (
        <div className="history-empty">Cargando historial...</div>
      ) : historyState.pagination.totalItems === 0 ? (
        <div className="history-empty">No hay documentos que coincidan con los filtros.</div>
      ) : (
        <>
          <div className={`history-list${historyState.isHistoryLoading ? " is-refreshing" : ""}`}>
            {groupedItems.map((group) => (
              <HistoryGroup
                key={group.videoId}
                diagramFilename={diagramFilename}
                diagramPrompts={diagramPrompts}
                group={group}
                isActiveVideo={Boolean(activeVideoId && getYoutubeVideoId(group.videoId) === activeVideoId)}
                isExpanded={expandedGroups.has(group.videoId)}
                onDeleteDiagram={deletion.requestDeleteDiagram}
                onDeleteResult={deletion.requestDeleteResult}
                onDeleteVideo={deletion.requestDeleteVideo}
                onDiagram={onDiagram}
                onOpen={onOpen}
                onToggle={toggleGroup}
                onUseVideoUrl={onUseVideoUrl}
                onViewTranscript={onViewTranscript}
              />
            ))}
          </div>
          <nav className="history-pagination" aria-label="Paginacion del historial">
            <button
              className="secondary-button small-action-button"
              type="button"
              disabled={historyState.pagination.page <= 1 || historyState.isHistoryLoading}
              onClick={() => historyState.setPage(historyState.pagination.page - 1)}
            >
              Anterior
            </button>
            <span>
              {historyState.pagination.page} de {historyState.pagination.totalPages} páginas
            </span>
            <button
              className="secondary-button small-action-button"
              type="button"
              disabled={historyState.pagination.page >= historyState.pagination.totalPages || historyState.isHistoryLoading}
              onClick={() => historyState.setPage(historyState.pagination.page + 1)}
            >
              Siguiente
            </button>
          </nav>
        </>
      )}

      <DeleteConfirmationModal
        deleteError={deletion.deleteError}
        deleteTarget={deletion.deleteTarget}
        description={deletion.description}
        isDeleting={deletion.isDeleting}
        subject={deletion.subject}
        title={deletion.title}
        onCancel={() => deletion.setDeleteTarget(null)}
        onConfirm={() => void deletion.confirmDelete()}
      />
    </section>
  );
}

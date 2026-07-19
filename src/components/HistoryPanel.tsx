import { useState } from "react";
import type { DiagramPromptOption, HistoryItem } from "../api/types";
import { useHistoryDeletion } from "../hooks/useHistoryDeletion";
import { useHistoryFiltersAndSort } from "../hooks/useHistoryFiltersAndSort";
import { DeleteConfirmationModal } from "./history/DeleteConfirmationModal";
import { HistoryFilters } from "./history/HistoryFilters";
import { HistoryGroup } from "./history/HistoryGroup";
import { HistoryHeader } from "./history/HistoryHeader";

export type { HistoryItem };

type HistoryPanelProps = {
  items: HistoryItem[];
  onOpen: (filename: string) => void;
  onDiagram: (filename: string, promptId: string, mode?: "confirm" | "generate") => void;
  onViewTranscript?: (filename: string) => void;
  diagramPrompts: DiagramPromptOption[];
  isLoading?: boolean;
  diagramFilename?: string;
  onHistoryChanged?: () => void | Promise<void>;
};

export function HistoryPanel({
  items,
  onOpen,
  onDiagram,
  onViewTranscript,
  diagramPrompts,
  isLoading,
  diagramFilename,
  onHistoryChanged
}: HistoryPanelProps) {
  const history = useHistoryFiltersAndSort(items);
  const deletion = useHistoryDeletion({ onHistoryChanged });
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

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
        documentCount={history.visibleItems.length}
        groupCount={history.groupedItems.length}
        sortDirection={history.sortDirection}
        sortKey={history.sortKey}
        uniqueChannelsCount={history.uniqueChannelsCount}
        onSortDirectionChange={history.setSortDirection}
        onSortKeyChange={history.setSortKey}
      />

      <HistoryFilters
        channelFilter={history.channelFilter}
        channelOptions={history.channelOptions}
        diagramFilter={history.diagramFilter}
        modelFilter={history.modelFilter}
        modelOptions={history.modelOptions}
        monthFilter={history.monthFilter}
        monthOptions={history.monthOptions}
        query={history.query}
        onChannelChange={history.setChannelFilter}
        onDiagramChange={history.setDiagramFilter}
        onModelChange={history.setModelFilter}
        onMonthChange={history.setMonthFilter}
        onQueryChange={history.setQuery}
      />

      {items.length === 0 ? (
        <div className="history-empty">{isLoading ? "Cargando historial..." : "Todavia no hay documentos generados."}</div>
      ) : history.visibleItems.length === 0 ? (
        <div className="history-empty">No hay documentos que coincidan con los filtros.</div>
      ) : (
        <div className="history-list">
          {history.groupedItems.map((group) => (
            <HistoryGroup
              key={group.videoId}
              diagramFilename={diagramFilename}
              diagramPrompts={diagramPrompts}
              group={group}
              isExpanded={expandedGroups.has(group.videoId)}
              onDeleteDiagram={deletion.requestDeleteDiagram}
              onDeleteResult={deletion.requestDeleteResult}
              onDeleteVideo={deletion.requestDeleteVideo}
              onDiagram={onDiagram}
              onOpen={onOpen}
              onToggle={toggleGroup}
              onViewTranscript={onViewTranscript}
            />
          ))}
        </div>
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

import { ArrowDown, ArrowUp } from "lucide-react";
import type { HistorySortDirection, HistorySortKey } from "./types";

type HistoryHeaderProps = {
  documentCount: number;
  groupCount: number;
  sortDirection: HistorySortDirection;
  sortKey: HistorySortKey;
  uniqueChannelsCount: number;
  onSortDirectionChange: (direction: HistorySortDirection) => void;
  onSortKeyChange: (key: HistorySortKey) => void;
};

export function HistoryHeader({
  documentCount,
  groupCount,
  sortDirection,
  sortKey,
  uniqueChannelsCount,
  onSortDirectionChange,
  onSortKeyChange
}: HistoryHeaderProps) {
  return (
    <div className="history-header">
      <div className="history-title-row">
        <h2>Historial</h2>
        <div className="history-header-stats" aria-label="Resumen de historial">
          <span className="count-badge">{uniqueChannelsCount} canales</span>
          <span className="count-badge">{groupCount} videos</span>
          <span className="count-badge">{documentCount} documentos</span>
        </div>
      </div>
      <div className="history-sort-controls" aria-label="Ordenar videos">
        <label className="history-sort-field">
          <span>Orden</span>
          <select value={sortKey} onChange={(event) => onSortKeyChange(event.target.value as HistorySortKey)}>
            <option value="processedAt">Fecha Procesamiento</option>
            <option value="uploadDate">Fecha Publicación</option>
            <option value="channelName">Canal</option>
            <option value="durationSeconds">Duración</option>
            <option value="executionCount">Número de ejecuciones</option>
          </select>
        </label>
        <button
          className="history-sort-direction"
          type="button"
          aria-label={`Orden ${sortDirection === "desc" ? "descendente" : "ascendente"}`}
          title={`Orden ${sortDirection === "desc" ? "descendente" : "ascendente"}`}
          onClick={() => onSortDirectionChange(sortDirection === "desc" ? "asc" : "desc")}
        >
          {sortDirection === "desc" ? <ArrowDown size={14} /> : <ArrowUp size={14} />}
        </button>
      </div>
    </div>
  );
}

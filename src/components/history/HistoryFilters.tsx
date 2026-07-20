import { Search } from "lucide-react";
import type { HistoryFilterOption } from "./types";
import { HistoryFilterCombobox } from "./HistoryFilterCombobox";

type HistoryFiltersProps = {
  channelFilter: string;
  channelOptions: HistoryFilterOption[];
  diagramFilter: string;
  modelFilter: string;
  modelOptions: HistoryFilterOption[];
  monthFilter: string;
  monthOptions: HistoryFilterOption[];
  query: string;
  onChannelChange: (value: string) => void;
  onDiagramChange: (value: string) => void;
  onModelChange: (value: string) => void;
  onMonthChange: (value: string) => void;
  onQueryChange: (value: string) => void;
};

export function HistoryFilters({
  channelFilter,
  channelOptions,
  diagramFilter,
  modelFilter,
  modelOptions,
  monthFilter,
  monthOptions,
  query,
  onChannelChange,
  onDiagramChange,
  onModelChange,
  onMonthChange,
  onQueryChange
}: HistoryFiltersProps) {
  return (
    <div className="history-filters" aria-label="Filtros de historial">
      <div className="history-filter-field">
        <span>Canal</span>
        <HistoryFilterCombobox ariaLabel="Filtrar por canal" options={channelOptions} value={channelFilter} searchPlaceholder="Buscar canal..." onChange={onChannelChange} />
      </div>
      <label>
        <span>Buscar</span>
        <div className="history-search">
          <Search size={13} />
          <input value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="Titulo..." />
        </div>
      </label>
      <div className="history-filter-field history-filter-month">
        <span>Mes</span>
        <HistoryFilterCombobox ariaLabel="Filtrar por mes" options={monthOptions} value={monthFilter} searchPlaceholder="Buscar mes..." onChange={onMonthChange} />
      </div>
      <div className="history-filter-field history-filter-model">
        <span>Modelo</span>
        <HistoryFilterCombobox ariaLabel="Filtrar por modelo" options={modelOptions} value={modelFilter} searchPlaceholder="Buscar modelo..." onChange={onModelChange} />
      </div>
      <label className="history-diagram-filter">
        <input
          type="checkbox"
          checked={diagramFilter === "true"}
          onChange={(event) => onDiagramChange(event.target.checked ? "true" : "")}
        />
        <span className="history-diagram-checkbox" aria-hidden="true" />
        <span className="history-diagram-toggle">Con diagrama</span>
      </label>
    </div>
  );
}

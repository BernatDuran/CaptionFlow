import { X } from "lucide-react";
import type { AnalyticsDimensionKey, AnalyticsRecord } from "../../shared/analytics";
import { facetOptions, formatDimensionValue, type AnalyticsFilters as AnalyticsFiltersState } from "../../analytics/analyticsUtils";
import { ANALYTICS_FILTERS } from "./constants";
import { getDimensionLabel } from "./chartUtils";

type AnalyticsSelectProps = {
  label: string;
  value: string;
  options: { value: string; label: string; count?: number }[];
  allLabel: string;
  onChange: (value: string) => void;
};

function AnalyticsSelect({ label, value, options, allLabel, onChange }: AnalyticsSelectProps) {
  return (
    <label className="analytics-filter">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
            {typeof option.count === "number" ? ` (${option.count})` : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

type AnalyticsFilterBarProps = {
  records: AnalyticsRecord[];
  filters: AnalyticsFiltersState;
  onSetFilter: (key: AnalyticsDimensionKey, value: string) => void;
};

export function AnalyticsFilterBar({ records, filters, onSetFilter }: AnalyticsFilterBarProps) {
  return (
    <div className="analytics-filter-bar">
      <label className="analytics-filter">
        <span>Tipo</span>
        <select value={filters.artifactType || "all"} onChange={(event) => onSetFilter("artifactType", event.target.value)}>
          <option value="all">Todos</option>
          <option value="document">Documento</option>
          <option value="diagram">Diagrama</option>
        </select>
      </label>
      {ANALYTICS_FILTERS.map((filter) => (
        <AnalyticsSelect
          key={filter.key}
          label={filter.label}
          allLabel={filter.allLabel}
          value={filters[filter.key] || ""}
          options={facetOptions(records, filters, filter.key)}
          onChange={(value) => onSetFilter(filter.key, value)}
        />
      ))}
    </div>
  );
}

type ActiveFilterChipsProps = {
  entries: [AnalyticsDimensionKey, string][];
  onClearFilter: (key: AnalyticsDimensionKey) => void;
};

export function ActiveFilterChips({ entries, onClearFilter }: ActiveFilterChipsProps) {
  if (!entries.length) return null;

  return (
    <div className="analytics-filter-chips" aria-label="Filtros activos">
      {entries.map(([key, value]) => (
        <button key={`${key}-${value}`} type="button" onClick={() => onClearFilter(key)}>
          <span>
            {getDimensionLabel(key)}: {formatDimensionValue(key, value)}
          </span>
          <X size={13} />
        </button>
      ))}
    </div>
  );
}

import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../api/client";
import type { AnalyticsChartConfig, AnalyticsDimensionKey, AnalyticsRecord } from "../shared/analytics";
import { filterRecords, type AnalyticsFilters } from "../analytics/analyticsUtils";
import { DEFAULT_ANALYTICS_CHARTS } from "../components/analytics/constants";
import type { AnalyticsDatasetResponse, ChartClickPayload } from "../components/analytics/types";

function ensureArtifactFilter(filters: AnalyticsFilters) {
  if (!filters.artifactType) filters.artifactType = "all";
  return filters;
}

let analyticsClientCache: { generatedAt: string; records: AnalyticsRecord[] } | null = null;

export function useAnalyticsDashboard() {
  const [records, setRecords] = useState<AnalyticsRecord[]>([]);
  const [filters, setFilters] = useState<AnalyticsFilters>({ artifactType: "all" });
  const [summaryCharts, setSummaryCharts] = useState<AnalyticsChartConfig[]>(DEFAULT_ANALYTICS_CHARTS);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function load() {
      setIsLoading(true);
      setError("");
      try {
        const suffix = analyticsClientCache ? `?since=${encodeURIComponent(analyticsClientCache.generatedAt)}` : "";
        const dataset = await apiFetch<AnalyticsDatasetResponse>(`/api/analytics/dataset${suffix}`);
        if (dataset.unchanged && analyticsClientCache) {
          setRecords(analyticsClientCache.records);
        } else {
          const nextRecords = dataset.records || [];
          analyticsClientCache = { generatedAt: dataset.generatedAt, records: nextRecords };
          setRecords(nextRecords);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "No se pudo cargar la analitica.");
      } finally {
        setIsLoading(false);
      }
    }

    void load();
  }, []);

  const filteredRecords = useMemo(() => filterRecords(records, filters), [filters, records]);
  const activeFilterEntries = useMemo(
    () =>
      Object.entries(filters).filter(([key, value]) => value && !(key === "artifactType" && value === "all")) as [
        AnalyticsDimensionKey,
        string
      ][],
    [filters]
  );

  function setFilter(key: AnalyticsDimensionKey, value: string) {
    setFilters((current) => {
      const next = { ...current };
      if (!value) delete next[key];
      else next[key] = value;
      return ensureArtifactFilter(next);
    });
  }

  function toggleChartFilter(payload: ChartClickPayload) {
    setFilters((current) => {
      const next = { ...current };
      if (next[payload.dimension] === payload.value) delete next[payload.dimension];
      else next[payload.dimension] = payload.value;
      return ensureArtifactFilter(next);
    });
  }

  function clearFilter(key: AnalyticsDimensionKey) {
    setFilters((current) => {
      const next = { ...current };
      delete next[key];
      return ensureArtifactFilter(next);
    });
  }

  function updateChart(nextChart: AnalyticsChartConfig) {
    setSummaryCharts((current) => current.map((item) => (item.id === nextChart.id ? nextChart : item)));
  }

  return {
    activeFilterEntries,
    clearFilter,
    error,
    filteredRecords,
    filters,
    isLoading,
    records,
    setFilter,
    summaryCharts,
    toggleChartFilter,
    updateChart
  };
}

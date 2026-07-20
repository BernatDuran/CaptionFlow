import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "../api/client";
import type { AnalyticsChartConfig, AnalyticsDashboardConfig, AnalyticsDimensionKey, AnalyticsRecord } from "../shared/analytics";
import { filterRecords, type AnalyticsFilters } from "../analytics/analyticsUtils";
import { DEFAULT_ANALYTICS_CHARTS } from "../components/analytics/constants";
import type { AnalyticsDatasetResponse, AnalyticsSettingsResponse, ChartClickPayload } from "../components/analytics/types";

function ensureArtifactFilter(filters: AnalyticsFilters) {
  if (!filters.artifactType) filters.artifactType = "all";
  return filters;
}

let analyticsClientCache: { generatedAt: string; records: AnalyticsRecord[] } | null = null;
const MAIN_DASHBOARD_ID = "captionflow-main-dashboard";
const MAIN_DASHBOARD_NAME = "Dashboard principal";

function defaultCharts() {
  return DEFAULT_ANALYTICS_CHARTS.map((chart) => ({ ...chart, localFilters: chart.localFilters ? { ...chart.localFilters } : undefined }));
}

export function useAnalyticsDashboard() {
  const [records, setRecords] = useState<AnalyticsRecord[]>([]);
  const [filters, setFilters] = useState<AnalyticsFilters>({ artifactType: "all" });
  const [summaryCharts, setSummaryCharts] = useState<AnalyticsChartConfig[]>(defaultCharts);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const dashboardIdRef = useRef<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let isCurrent = true;

    async function load() {
      setIsLoading(true);
      setError("");
      try {
        const suffix = analyticsClientCache ? `?since=${encodeURIComponent(analyticsClientCache.generatedAt)}` : "";
        const [dataset, settings] = await Promise.all([
          apiFetch<AnalyticsDatasetResponse>(`/api/analytics/dataset${suffix}`),
          apiFetch<AnalyticsSettingsResponse>("/api/analytics/settings")
        ]);
        if (!isCurrent) return;

        if (dataset.unchanged && analyticsClientCache) {
          setRecords(analyticsClientCache.records);
        } else {
          const nextRecords = dataset.records || [];
          analyticsClientCache = { generatedAt: dataset.generatedAt, records: nextRecords };
          setRecords(nextRecords);
        }

        const savedDashboard = settings.dashboards.find((dashboard) => dashboard.id === MAIN_DASHBOARD_ID)
          || settings.dashboards.find((dashboard) => dashboard.name === MAIN_DASHBOARD_NAME);
        if (savedDashboard) {
          if (!isCurrent) return;
          dashboardIdRef.current = savedDashboard.id;
          setSummaryCharts(savedDashboard.charts);
        } else {
          const created = await apiFetch<{ dashboard: AnalyticsDashboardConfig }>("/api/analytics/dashboards", {
            method: "POST",
            json: { id: MAIN_DASHBOARD_ID, name: MAIN_DASHBOARD_NAME, charts: defaultCharts() }
          });
          if (!isCurrent) return;
          dashboardIdRef.current = created.dashboard.id;
          setSummaryCharts(created.dashboard.charts);
        }
      } catch (err) {
        if (!isCurrent) return;
        setError(err instanceof Error ? err.message : "No se pudo cargar la analitica.");
      } finally {
        if (isCurrent) setIsLoading(false);
      }
    }

    void load();
    return () => {
      isCurrent = false;
    };
  }, []);

  useEffect(() => () => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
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

  const updateChart = useCallback((nextChart: AnalyticsChartConfig) => {
    const nextCharts = summaryCharts.map((item) => (item.id === nextChart.id ? nextChart : item));
    setSummaryCharts(nextCharts);
    const dashboardId = dashboardIdRef.current;
    if (!dashboardId) return;

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      void apiFetch<{ dashboard: AnalyticsDashboardConfig }>(`/api/analytics/dashboards/${encodeURIComponent(dashboardId)}`, {
        method: "PUT",
        json: { name: MAIN_DASHBOARD_NAME, charts: nextCharts }
      }).catch((saveError) => {
        setError(saveError instanceof Error ? `No se pudo guardar la configuracion: ${saveError.message}` : "No se pudo guardar la configuracion.");
      });
    }, 450);
  }, [summaryCharts]);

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

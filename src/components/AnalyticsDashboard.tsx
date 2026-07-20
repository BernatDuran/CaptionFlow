import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { useAnalyticsDashboard } from "../hooks/useAnalyticsDashboard";
import { ActiveFilterChips, AnalyticsFilterBar } from "./analytics/AnalyticsFilters";
import { KpiGrid } from "./analytics/KpiGrid";

const AnalyticsChart = lazy(() =>
  import("./analytics/AnalyticsChart").then((module) => ({ default: module.AnalyticsChart }))
);

type AnalyticsDashboardProps = {
  theme: "light" | "dark";
  onBack: () => void;
};

export function AnalyticsDashboard({ theme, onBack }: AnalyticsDashboardProps) {
  const dashboard = useAnalyticsDashboard();
  const [expandedChartId, setExpandedChartId] = useState<string | null>(null);
  const expandedChart = useMemo(
    () => dashboard.summaryCharts.find((chart) => chart.id === expandedChartId) || null,
    [dashboard.summaryCharts, expandedChartId]
  );

  useEffect(() => {
    if (!expandedChartId) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setExpandedChartId(null);
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [expandedChartId]);

  useEffect(() => {
    if (expandedChartId && !expandedChart) setExpandedChartId(null);
  }, [expandedChart, expandedChartId]);

  return (
    <section className="analytics-page">
      <header className="analytics-topbar">
        <button className="secondary-button compact-button" type="button" onClick={onBack}>
          <ArrowLeft size={16} />
          Volver
        </button>
        <div>
          <h1>Analitica</h1>
          <p>{dashboard.filteredRecords.length.toLocaleString("es")} registros filtrados</p>
        </div>
        <span className="analytics-view-pill">Dashboard</span>
      </header>

      <AnalyticsFilterBar records={dashboard.records} filters={dashboard.filters} onSetFilter={dashboard.setFilter} />
      <ActiveFilterChips entries={dashboard.activeFilterEntries} onClearFilter={dashboard.clearFilter} />

      {dashboard.error ? <div className="error-message compact analytics-error" role="alert">{dashboard.error}</div> : null}

      {dashboard.isLoading ? (
        <div className="analytics-empty">Cargando analitica...</div>
      ) : dashboard.records.length === 0 ? (
        <div className="analytics-empty">Todavia no hay resultados con metadatos para analizar.</div>
      ) : (
        <>
          <KpiGrid records={dashboard.filteredRecords} />
          {dashboard.filteredRecords.some((record) => record.unavailableUsageRuns > 0) ? (
            <div className="analytics-data-note">Hay ejecuciones sin uso de tokens informado por el proveedor.</div>
          ) : null}
          <div className="analytics-chart-grid">
            {dashboard.summaryCharts.map((chart) => (
              <Suspense key={chart.id} fallback={<div className="analytics-chart-panel analytics-chart-loading">Cargando grafico...</div>}>
                <AnalyticsChart
                  config={chart}
                  records={dashboard.filteredRecords}
                  theme={theme}
                  onSelect={dashboard.toggleChartFilter}
                  onChangeConfig={dashboard.updateChart}
                  onExpand={() => setExpandedChartId(chart.id)}
                />
              </Suspense>
            ))}
          </div>
          {expandedChart ? (
            <div
              className="analytics-expanded-backdrop"
              role="presentation"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) setExpandedChartId(null);
              }}
            >
              <div className="analytics-expanded-dialog" role="dialog" aria-modal="true" aria-label={`Grafico ampliado ${expandedChart.title}`}>
                <Suspense fallback={<div className="analytics-chart-panel analytics-chart-loading">Cargando grafico...</div>}>
                  <AnalyticsChart
                    config={expandedChart}
                    records={dashboard.filteredRecords}
                    theme={theme}
                    onSelect={dashboard.toggleChartFilter}
                    onChangeConfig={dashboard.updateChart}
                    isExpanded
                    onCloseExpanded={() => setExpandedChartId(null)}
                  />
                </Suspense>
              </div>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

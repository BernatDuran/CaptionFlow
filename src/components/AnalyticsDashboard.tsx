import { ArrowLeft } from "lucide-react";
import { useAnalyticsDashboard } from "../hooks/useAnalyticsDashboard";
import { ActiveFilterChips, AnalyticsFilterBar } from "./analytics/AnalyticsFilters";
import { AnalyticsChart } from "./analytics/AnalyticsChart";
import { KpiGrid } from "./analytics/KpiGrid";

type AnalyticsDashboardProps = {
  onBack: () => void;
};

export function AnalyticsDashboard({ onBack }: AnalyticsDashboardProps) {
  const dashboard = useAnalyticsDashboard();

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
              <AnalyticsChart
                key={chart.id}
                config={chart}
                records={dashboard.filteredRecords}
                onSelect={dashboard.toggleChartFilter}
                onChangeConfig={dashboard.updateChart}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

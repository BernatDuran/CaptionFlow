import { useMemo } from "react";
import type { AnalyticsRecord } from "../../shared/analytics";
import { formatCompact, formatDurationMs, formatDurationSeconds, summarizeRecords } from "../../analytics/analyticsUtils";

export function KpiGrid({ records }: { records: AnalyticsRecord[] }) {
  const summary = useMemo(() => summarizeRecords(records), [records]);
  const kpis = [
    { label: "Tokens", value: summary.totalTokens ? `${formatCompact(summary.totalTokens)} tok` : "Sin datos" },
    { label: "Tiempo total", value: summary.totalProcessingDurationMs ? formatDurationMs(summary.totalProcessingDurationMs) : "Sin datos" },
    { label: "Tiempo medio proceso", value: summary.averageProcessingDurationMs ? formatDurationMs(summary.averageProcessingDurationMs) : "Sin datos" },
    { label: "Duracion media", value: summary.averageVideoDurationSeconds ? formatDurationSeconds(summary.averageVideoDurationSeconds) : "Sin datos" },
    { label: "Palabras input", value: summary.transcriptWords ? formatCompact(summary.transcriptWords) : "Sin datos" },
    { label: "Palabras output", value: summary.outputWords ? formatCompact(summary.outputWords) : "Sin datos" },
    { label: "Documentos", value: summary.documentCount.toLocaleString("es") },
    { label: "Diagramas", value: summary.diagramCount.toLocaleString("es") }
  ];

  return (
    <div className="analytics-kpi-grid">
      {kpis.map((kpi) => (
        <div className="analytics-kpi" key={kpi.label}>
          <span>{kpi.label}</span>
          <strong>{kpi.value}</strong>
        </div>
      ))}
    </div>
  );
}

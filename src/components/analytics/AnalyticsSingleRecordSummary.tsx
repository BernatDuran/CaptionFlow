import type { AnalyticsRecord } from "../../shared/analytics";
import { formatDimensionValue, formatMetric } from "../../analytics/analyticsUtils";

export function AnalyticsSingleRecordSummary({ record }: { record: AnalyticsRecord }) {
  const details = [
    ["Video", record.videoTitle || record.title],
    ["Canal", record.channelName || "Sin datos"],
    ["Proveedor", record.provider || "Sin datos"],
    ["Modelo", record.model || "Sin datos"],
    ["Prompt", record.promptName || "Sin datos"],
    ["Mes", record.month ? formatDimensionValue("month", record.month) : "Sin datos"],
    ["Tokens", formatMetric(record.totalTokens, "totalTokens")],
    ["Tiempo de proceso", formatMetric(record.processingDurationMs, "processingDurationMs")],
    ["Palabras de transcripción", formatMetric(record.transcriptWords, "transcriptWords")],
    ["Palabras de salida", formatMetric(record.outputWords, "outputWords")]
  ];

  return (
    <section className="analytics-single-record-summary" aria-labelledby="single-record-title">
      <div>
        <h2 id="single-record-title">Resumen del único registro</h2>
        <p>Se mostrarán gráficos comparativos cuando haya más registros compatibles con los filtros actuales.</p>
      </div>
      <dl>{details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </section>
  );
}

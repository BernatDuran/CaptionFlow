import type { AnalyticsChartConfig } from "../../shared/analytics";
import type { AnalyticsFilterKey } from "../../analytics/analyticsUtils";

export const ANALYTICS_FILTERS: { key: AnalyticsFilterKey; label: string; allLabel: string }[] = [
  { key: "channelName", label: "Canal", allLabel: "Todos los canales" },
  { key: "provider", label: "Proveedor IA", allLabel: "Todos" },
  { key: "model", label: "Modelo", allLabel: "Todos" },
  { key: "promptName", label: "Prompt", allLabel: "Todos" },
  { key: "videoTitle", label: "Video/documento", allLabel: "Todos" },
  { key: "videoDocumentCount", label: "Documentos por vídeo", allLabel: "Cualquier cantidad" },
  { key: "month", label: "Mes", allLabel: "Todos los meses" }
];

export const DEFAULT_ANALYTICS_CHARTS: AnalyticsChartConfig[] = [
  {
    id: "default-tokens-month",
    title: "Tokens por mes",
    chartType: "bar-vertical",
    dimension: "month",
    metric: "totalTokens",
    aggregation: "sum"
  },
  {
    id: "default-tokens-channel",
    title: "Tokens por canal",
    chartType: "bar-horizontal",
    dimension: "channelName",
    metric: "totalTokens",
    aggregation: "sum"
  },
  {
    id: "default-duration-tokens",
    title: "Duracion video vs tokens",
    chartType: "scatter",
    dimension: "videoTitle",
    metricX: "videoDurationSeconds",
    metricY: "totalTokens",
    legendDimension: "channelName",
    aggregation: "sum"
  },
  {
    id: "default-model-month",
    title: "Modelo y mes por tokens",
    chartType: "heatmap",
    dimension: "month",
    secondaryDimension: "model",
    metric: "totalTokens",
    aggregation: "sum"
  },
  {
    id: "default-provider-share",
    title: "Distribucion por proveedor",
    chartType: "pie",
    dimension: "provider",
    metric: "totalTokens",
    aggregation: "sum"
  },
  {
    id: "default-prompt-efficiency",
    title: "Eficiencia por prompt",
    chartType: "bar-horizontal",
    dimension: "promptName",
    metric: "outputWordsPerInputWord",
    legendDimension: "model",
    aggregation: "average"
  }
];

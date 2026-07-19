import {
  ANALYTICS_DIMENSIONS,
  ANALYTICS_METRICS,
  type AnalyticsChartConfig,
  type AnalyticsDimensionKey,
  type AnalyticsMetricKey
} from "../../shared/analytics";

type ChartConfigControlsProps = {
  config: AnalyticsChartConfig;
  onChange?: (config: AnalyticsChartConfig) => void;
};

export function ChartConfigControls({ config, onChange }: ChartConfigControlsProps) {
  if (!onChange) return null;

  const update = (patch: Partial<AnalyticsChartConfig>) => onChange({ ...config, ...patch });
  const supportsLegend = config.chartType === "scatter" || config.chartType === "bar-horizontal" || config.chartType === "bar-vertical";
  const primaryDimension = config.chartType === "scatter" ? config.dimension || "videoTitle" : config.dimension;
  const legendDimensions = ANALYTICS_DIMENSIONS.filter((dimension) => dimension.key !== primaryDimension);

  return (
    <div className="analytics-chart-controls">
      {config.chartType !== "scatter" ? (
        <select
          aria-label="Dimension del grafico"
          value={config.dimension || "channelName"}
          onChange={(event) => {
            const dimension = event.target.value as AnalyticsDimensionKey;
            update({
              dimension,
              legendDimension: dimension === config.legendDimension ? undefined : config.legendDimension
            });
          }}
        >
          {ANALYTICS_DIMENSIONS.map((dimension) => (
            <option key={dimension.key} value={dimension.key}>
              {dimension.label}
            </option>
          ))}
        </select>
      ) : null}
      {config.chartType === "heatmap" ? (
        <select
          aria-label="Segunda dimension del grafico"
          value={config.secondaryDimension || "model"}
          onChange={(event) => update({ secondaryDimension: event.target.value as AnalyticsDimensionKey })}
        >
          {ANALYTICS_DIMENSIONS.map((dimension) => (
            <option key={dimension.key} value={dimension.key}>
              {dimension.label}
            </option>
          ))}
        </select>
      ) : null}
      {config.chartType === "scatter" ? (
        <>
          <select
            aria-label="Agrupar por"
            value={config.dimension || "videoTitle"}
            onChange={(event) => {
              const dimension = event.target.value as AnalyticsDimensionKey;
              update({
                dimension,
                legendDimension: dimension === config.legendDimension ? undefined : config.legendDimension
              });
            }}
          >
            {ANALYTICS_DIMENSIONS.map((dimension) => (
              <option key={dimension.key} value={dimension.key}>
                Agrupar: {dimension.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Metrica del eje X"
            value={config.metricX || "videoDurationSeconds"}
            onChange={(event) => update({ metricX: event.target.value as AnalyticsMetricKey })}
          >
            {ANALYTICS_METRICS.map((metric) => (
              <option key={metric.key} value={metric.key}>
                X: {metric.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Metrica del eje Y"
            value={config.metricY || "totalTokens"}
            onChange={(event) => update({ metricY: event.target.value as AnalyticsMetricKey })}
          >
            {ANALYTICS_METRICS.map((metric) => (
              <option key={metric.key} value={metric.key}>
                Y: {metric.label}
              </option>
            ))}
          </select>
        </>
      ) : (
        <select
          aria-label="Metrica del grafico"
          value={config.metric || "totalTokens"}
          onChange={(event) => update({ metric: event.target.value as AnalyticsMetricKey, ratioNumerator: undefined, ratioDenominator: undefined })}
        >
          {ANALYTICS_METRICS.map((metric) => (
            <option key={metric.key} value={metric.key}>
              {metric.label}
            </option>
          ))}
        </select>
      )}
      {supportsLegend ? (
        <select
          aria-label="Leyenda del grafico"
          value={config.legendDimension || ""}
          onChange={(event) => {
            const value = event.target.value as AnalyticsDimensionKey | "";
            update({ legendDimension: value || undefined });
          }}
        >
          <option value="">Sin leyenda</option>
          {legendDimensions.map((dimension) => (
            <option key={dimension.key} value={dimension.key}>
              Leyenda: {dimension.label}
            </option>
          ))}
        </select>
      ) : null}
      <select
        aria-label="Agregacion del grafico"
        value={config.aggregation}
        onChange={(event) => update({ aggregation: event.target.value as AnalyticsChartConfig["aggregation"] })}
      >
        <option value="sum">Suma</option>
        <option value="average">Promedio</option>
        <option value="min">Minimo</option>
        <option value="max">Maximo</option>
        <option value="count">Conteo</option>
      </select>
    </div>
  );
}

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
        <label className="analytics-chart-control-field">
          <span>Dimension</span>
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
        </label>
      ) : null}
      {config.chartType === "heatmap" ? (
        <label className="analytics-chart-control-field">
          <span>Segunda dimension</span>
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
        </label>
      ) : null}
      {config.chartType === "scatter" ? (
        <>
          <label className="analytics-chart-control-field">
            <span>Agrupar puntos</span>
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
                  {dimension.label}
                </option>
              ))}
            </select>
          </label>
          <label className="analytics-chart-control-field">
            <span>Eje X</span>
            <select
              aria-label="Metrica del eje X"
              value={config.metricX || "videoDurationSeconds"}
              onChange={(event) => update({ metricX: event.target.value as AnalyticsMetricKey })}
            >
              {ANALYTICS_METRICS.map((metric) => (
                <option key={metric.key} value={metric.key}>
                  {metric.label}
                </option>
              ))}
            </select>
          </label>
          <label className="analytics-chart-control-field">
            <span>Eje Y</span>
            <select
              aria-label="Metrica del eje Y"
              value={config.metricY || "totalTokens"}
              onChange={(event) => update({ metricY: event.target.value as AnalyticsMetricKey })}
            >
              {ANALYTICS_METRICS.map((metric) => (
                <option key={metric.key} value={metric.key}>
                  {metric.label}
                </option>
              ))}
            </select>
          </label>
        </>
      ) : (
        <label className="analytics-chart-control-field">
          <span>Metrica</span>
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
        </label>
      )}
      {supportsLegend ? (
        <label className="analytics-chart-control-field">
          <span>Leyenda</span>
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
                {dimension.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="analytics-chart-control-field">
        <span>Agregacion</span>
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
      </label>
    </div>
  );
}

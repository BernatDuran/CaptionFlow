import {
  ANALYTICS_DIMENSIONS,
  ANALYTICS_METRICS,
  type AnalyticsChartConfig,
  type AnalyticsDimensionKey,
  type AnalyticsMetricKey,
  type AnalyticsRecord
} from "../../shared/analytics";
import {
  aggregateByDimension,
  aggregateHeatmap,
  formatDimensionValue,
  formatMetric,
  getDimensionValues,
  getMetricValue
} from "../../analytics/analyticsUtils";
import type { ScatterPoint } from "./types";

export function getDimensionLabel(key?: AnalyticsDimensionKey) {
  return ANALYTICS_DIMENSIONS.find((dimension) => dimension.key === key)?.label || "Dimension";
}

export function getMetricLabel(key?: AnalyticsMetricKey) {
  return ANALYTICS_METRICS.find((metric) => metric.key === key)?.label || "Metrica";
}

export function buildChartTitle(config: AnalyticsChartConfig) {
  const metric = config.ratioNumerator
    ? `${getMetricLabel(config.ratioNumerator)} / ${getMetricLabel(config.ratioDenominator)}`
    : getMetricLabel(config.metric);

  if (config.chartType === "scatter") {
    return `${getMetricLabel(config.metricY || "totalTokens")} vs ${getMetricLabel(config.metricX || "videoDurationSeconds")}`;
  }
  if (config.chartType === "heatmap") {
    return `${metric} por ${getDimensionLabel(config.secondaryDimension)} y ${getDimensionLabel(config.dimension)}`;
  }
  return `${metric} por ${getDimensionLabel(config.dimension)}`;
}

export function getAggregationLabel(aggregation: AnalyticsChartConfig["aggregation"]) {
  if (aggregation === "average") return "Promedio";
  if (aggregation === "count") return "Conteo";
  if (aggregation === "max") return "Maximo";
  if (aggregation === "min") return "Minimo";
  return "Suma";
}

export function buildChartSubtitle(config: AnalyticsChartConfig) {
  const base =
    config.chartType === "scatter"
      ? `${getAggregationLabel(config.aggregation)}. Puntos por ${getDimensionLabel(config.dimension || "videoTitle")}`
      : getAggregationLabel(config.aggregation);
  if (config.chartType === "pie") return `${base}. Leyenda por ${getDimensionLabel(config.dimension)}`;
  if (config.chartType === "heatmap") return `${base}. Escala por intensidad`;
  if (config.legendDimension) return `${base}. Leyenda por ${getDimensionLabel(config.legendDimension)}`;
  return base;
}

export function buildAccessibleChartData(config: AnalyticsChartConfig, records: AnalyticsRecord[]) {
  const metric = config.ratioNumerator || config.metric;
  if (config.chartType === "scatter") {
    const dimension = config.dimension || "videoTitle";
    const xMetric = config.metricX || "videoDurationSeconds";
    const yMetric = config.metricY || "totalTokens";
    const points = aggregateByDimension(records, dimension, { ...config, metric: yMetric }).slice(0, 24);
    return {
      columns: [getDimensionLabel(dimension), getMetricLabel(xMetric), getMetricLabel(yMetric)],
      rows: points.map((point) => {
        const xValues = point.records.map((record) => getMetricValue(record, xMetric)).filter((value): value is number => typeof value === "number");
        const x = aggregateValues(xValues, config.aggregation);
        return [point.label, formatMetric(x, xMetric), formatMetric(point.value, yMetric)];
      })
    };
  }

  if (config.chartType === "heatmap") {
    const xDimension = config.dimension || "month";
    const yDimension = config.secondaryDimension || "model";
    const heatmap = aggregateHeatmap(records, xDimension, yDimension, config);
    return {
      columns: [getDimensionLabel(xDimension), getDimensionLabel(yDimension), getMetricLabel(metric)],
      rows: heatmap.cells.slice(0, 30).map((cell) => [
        formatDimensionValue(xDimension, cell.x),
        formatDimensionValue(yDimension, cell.y),
        formatMetric(cell.value, metric)
      ])
    };
  }

  const dimension = config.dimension || (config.chartType === "pie" ? "provider" : "channelName");
  const points = aggregateByDimension(records, dimension, config).slice(0, 24);
  return {
    columns: [getDimensionLabel(dimension), getMetricLabel(metric)],
    rows: points.map((point) => [point.label, formatMetric(point.value, metric)])
  };
}

function chartPalette(count: number, theme: "light" | "dark" = "light") {
  const colors = theme === "dark"
    ? ["#60a5fa", "#5eead4", "#fbbf24", "#fb7185", "#c084fc", "#4ade80", "#cbd5e1", "#22d3ee", "#fda4af"]
    : ["#2563eb", "#0f766e", "#f59e0b", "#e11d48", "#7c3aed", "#16a34a", "#475569", "#0891b2", "#be123c"];
  return colors.slice(0, Math.max(1, Math.min(count, colors.length)));
}

function aggregateValues(values: number[], aggregation: AnalyticsChartConfig["aggregation"]) {
  if (aggregation === "count") return values.length;
  if (values.length === 0) return null;
  if (aggregation === "average") return values.reduce((total, value) => total + value, 0) / values.length;
  if (aggregation === "min") return Math.min(...values);
  if (aggregation === "max") return Math.max(...values);
  return values.reduce((total, value) => total + value, 0);
}

function truncateLabel(value: string, maxLength: number) {
  return value.length > maxLength ? `${value.slice(0, maxLength - 3)}...` : value;
}

export function buildBarOption(config: AnalyticsChartConfig, records: AnalyticsRecord[], horizontal: boolean, theme: "light" | "dark" = "light", expanded = false) {
  const primaryDimension = config.dimension || "channelName";
  const legendDimension = config.legendDimension === primaryDimension ? undefined : config.legendDimension;
  const points = aggregateByDimension(records, primaryDimension, config).slice(0, expanded ? 28 : 14);
  const labels = points.map((point) => point.label);
  const metric = config.ratioNumerator ? config.ratioNumerator : config.metric;
  const legendPoints = legendDimension ? aggregateByDimension(records, legendDimension, config).slice(0, expanded ? 12 : 8) : [];
  const series =
    legendDimension && legendPoints.length > 0
      ? legendPoints.map((legendPoint) => ({
          name: legendPoint.label,
          type: "bar",
          stack: "total",
          data: points.map((point) => {
            const value =
              aggregateByDimension(point.records, legendDimension, config).find((candidate) => candidate.key === legendPoint.key)?.value || 0;
            return {
              value,
              dimensionKey: primaryDimension,
              dimensionValue: point.key
            };
          }),
          barMaxWidth: expanded ? 42 : 34,
          label: expanded ? { show: true, position: horizontal ? "right" : "top", formatter: ({ value }: { value: number }) => formatMetric(value, metric), fontSize: 11 } : undefined,
          emphasis: { focus: "series" }
        }))
      : [
          {
            type: "bar",
            data: points.map((point) => ({
              value: point.value,
              dimensionKey: primaryDimension,
              dimensionValue: point.key
            })),
            barMaxWidth: expanded ? 42 : 34,
            label: expanded ? { show: true, position: horizontal ? "right" : "top", formatter: ({ value }: { value: number }) => formatMetric(value, metric), fontSize: 11 } : undefined,
            emphasis: { focus: "series" }
          }
        ];

  return {
    empty: points.length === 0,
    option: {
      color: chartPalette(series.length, theme),
      legend: legendPoints.length ? { top: 0, type: "scroll", itemWidth: 10, itemHeight: 8, textStyle: { fontSize: 11 } } : undefined,
      grid: {
        top: legendPoints.length ? 44 : 22,
        right: expanded && horizontal ? 88 : expanded ? 32 : 14,
        bottom: horizontal ? 28 : expanded ? 74 : 46,
        left: horizontal ? (expanded ? 138 : 86) : 48,
        containLabel: true
      },
      tooltip: {
        trigger: "axis",
        valueFormatter: (value: number) => formatMetric(value, metric)
      },
      xAxis: horizontal
        ? { type: "value" }
        : { type: "category", data: labels, axisLabel: { interval: 0, rotate: labels.length > 5 ? (expanded ? 32 : 24) : 0, width: expanded ? 112 : 72, overflow: "truncate", hideOverlap: true } },
      yAxis: horizontal
        ? { type: "category", data: labels, inverse: true, axisLabel: { width: expanded ? 132 : 82, overflow: "truncate", hideOverlap: true } }
        : { type: "value" },
      series
    }
  };
}

export function buildPieOption(config: AnalyticsChartConfig, records: AnalyticsRecord[], theme: "light" | "dark" = "light", expanded = false) {
  const points = aggregateByDimension(records, config.dimension || "provider", config).slice(0, expanded ? 14 : 10);
  const metric = config.ratioNumerator ? config.ratioNumerator : config.metric;

  return {
    empty: points.length === 0,
    option: {
      color: chartPalette(7, theme),
      tooltip: {
        trigger: "item",
        formatter: (params: { name: string; value: number; percent: number }) =>
          `${params.name}<br/>${formatMetric(params.value, metric)} (${params.percent}%)`
      },
      legend: { bottom: 0, type: "scroll", itemWidth: 10, itemHeight: 8 },
      series: [
        {
          type: "pie",
          radius: expanded ? ["34%", "64%"] : ["42%", "68%"],
          center: expanded ? ["50%", "48%"] : ["50%", "44%"],
          label: expanded
            ? {
                show: true,
                formatter: ({ name, percent, value }: { name: string; percent: number; value: number }) =>
                  `${truncateLabel(name, 22)}\n${formatMetric(value, metric)} · ${percent}%`,
                fontSize: 11
              }
            : undefined,
          data: points.map((point) => ({
            name: point.label,
            value: point.value,
            dimensionKey: config.dimension,
            dimensionValue: point.key
          }))
        }
      ]
    }
  };
}

export function buildScatterOption(config: AnalyticsChartConfig, records: AnalyticsRecord[], theme: "light" | "dark" = "light", expanded = false) {
  const metricX = config.metricX || "videoDurationSeconds";
  const metricY = config.metricY || "totalTokens";
  const pointDimension = config.dimension || "videoTitle";
  const legendDimension = config.legendDimension === pointDimension ? undefined : config.legendDimension;
  const seriesBuckets = new Map<string, { label: string; groups: Map<string, { label: string; records: AnalyticsRecord[] }> }>();

  for (const record of records) {
    const pointValues = getDimensionValues(record, pointDimension);
    const legendValues = legendDimension ? getDimensionValues(record, legendDimension) : ["Registros"];
    for (const legendValue of legendValues) {
      const bucket = seriesBuckets.get(legendValue) || {
        label: legendDimension ? formatDimensionValue(legendDimension, legendValue) : "Registros",
        groups: new Map<string, { label: string; records: AnalyticsRecord[] }>()
      };
      for (const pointValue of pointValues) {
        const group = bucket.groups.get(pointValue) || {
          label: formatDimensionValue(pointDimension, pointValue),
          records: []
        };
        group.records.push(record);
        bucket.groups.set(pointValue, group);
      }
      seriesBuckets.set(legendValue, bucket);
    }
  }

  const series = Array.from(seriesBuckets.values())
    .sort((a, b) => {
      const aCount = Array.from(a.groups.values()).reduce((total, group) => total + group.records.length, 0);
      const bCount = Array.from(b.groups.values()).reduce((total, group) => total + group.records.length, 0);
      return bCount - aCount;
    })
    .slice(0, expanded ? 14 : 10)
    .map((bucket) => {
      const data = Array.from(bucket.groups.entries())
        .map(([pointValue, group]): ScatterPoint | null => {
          const x = aggregateValues(
            group.records.map((record) => getMetricValue(record, metricX)).filter((value): value is number => typeof value === "number"),
            config.aggregation
          );
          const y = aggregateValues(
            group.records.map((record) => getMetricValue(record, metricY)).filter((value): value is number => typeof value === "number"),
            config.aggregation
          );
          if (typeof x !== "number" || typeof y !== "number") return null;
          return {
            value: [x, y],
            name: group.label,
            dimensionKey: pointDimension,
            dimensionValue: pointValue,
            legendLabel: legendDimension ? bucket.label : undefined,
            recordCount: group.records.length
          };
        })
        .filter((point): point is ScatterPoint => point !== null)
        .sort((a, b) => b.recordCount - a.recordCount);

      return {
        name: bucket.label,
        type: "scatter",
        symbolSize: expanded ? 14 : 11,
        data,
        label: expanded
          ? {
              show: true,
              position: "top",
              formatter: ({ data }: { data: ScatterPoint }) => truncateLabel(data.name, 18),
              fontSize: 10
            }
          : undefined,
        labelLayout: expanded ? { hideOverlap: true } : undefined,
        emphasis: { focus: "series" }
      };
    })
    .filter((bucket) => bucket.data.length > 0);
  const pointCount = series.reduce((total, group) => total + group.data.length, 0);

  return {
    empty: pointCount === 0,
    option: {
      color: chartPalette(series.length, theme),
      legend: legendDimension ? { top: 0, type: "scroll", itemWidth: 10, itemHeight: 8, textStyle: { fontSize: 11 } } : undefined,
      grid: { top: legendDimension ? 48 : 28, right: expanded ? 38 : 18, bottom: expanded ? 62 : 48, left: expanded ? 70 : 50, containLabel: true },
      tooltip: {
        trigger: "item",
        formatter: (params: { data: ScatterPoint }) => {
          const legendLine = params.data.legendLabel ? `<br/>${getDimensionLabel(legendDimension)}: ${params.data.legendLabel}` : "";
          const countLine = params.data.recordCount > 1 ? `<br/>Registros: ${params.data.recordCount.toLocaleString("es")}` : "";
          return `${params.data.name}${legendLine}<br/>${getMetricLabel(metricX)}: ${formatMetric(params.data.value[0], metricX)}<br/>${getMetricLabel(metricY)}: ${formatMetric(params.data.value[1], metricY)}${countLine}`;
        }
      },
      xAxis: { type: "value", name: getMetricLabel(metricX), nameLocation: "middle", nameGap: expanded ? 42 : 30, nameTruncate: { maxWidth: expanded ? 220 : 130 } },
      yAxis: { type: "value", name: getMetricLabel(metricY), nameGap: expanded ? 48 : 34, nameTruncate: { maxWidth: expanded ? 180 : 120 } },
      series
    }
  };
}

export function buildHeatmapOption(config: AnalyticsChartConfig, records: AnalyticsRecord[], theme: "light" | "dark" = "light", expanded = false) {
  const xDimension = config.dimension || "month";
  const yDimension = config.secondaryDimension || "model";
  const heatmap = aggregateHeatmap(records, xDimension, yDimension, config);
  const max = Math.max(1, ...heatmap.cells.map((cell) => cell.value));
  const metric = config.ratioNumerator ? config.ratioNumerator : config.metric;

  return {
    empty: heatmap.cells.length === 0,
    option: {
      color: chartPalette(1, theme),
      grid: { top: expanded ? 28 : 18, right: expanded ? 44 : 20, bottom: expanded ? 72 : 48, left: expanded ? 128 : 88, containLabel: true },
      tooltip: {
        formatter: (params: { data: { value: [number, number, number]; dimensionKey: AnalyticsDimensionKey; dimensionValue: string } }) => {
          const [xIndex, yIndex, value] = params.data.value;
          return `${formatDimensionValue(yDimension, heatmap.yValues[yIndex])}<br/>${formatDimensionValue(xDimension, heatmap.xValues[xIndex])}: ${formatMetric(value, metric)}`;
        }
      },
      xAxis: { type: "category", data: heatmap.xValues.map((value) => formatDimensionValue(xDimension, value)), splitArea: { show: true }, axisLabel: { width: expanded ? 112 : 76, overflow: "truncate", hideOverlap: true } },
      yAxis: { type: "category", data: heatmap.yValues.map((value) => formatDimensionValue(yDimension, value)), splitArea: { show: true }, axisLabel: { width: expanded ? 122 : 84, overflow: "truncate", hideOverlap: true } },
      visualMap: { min: 0, max, calculable: true, orient: "horizontal", left: "center", bottom: 0, itemHeight: expanded ? 120 : 78, textGap: 6 },
      series: [
        {
          type: "heatmap",
          data: heatmap.cells.map((cell) => ({
            value: [heatmap.xValues.indexOf(cell.x), heatmap.yValues.indexOf(cell.y), cell.value],
            dimensionKey: xDimension,
            dimensionValue: cell.x
          })),
          label: expanded ? { show: true, formatter: ({ data }: { data: { value: [number, number, number] } }) => formatMetric(data.value[2], metric), fontSize: 10 } : undefined,
          emphasis: { itemStyle: { shadowBlur: 10, shadowColor: "rgba(15, 23, 42, 0.25)" } }
        }
      ]
    }
  };
}

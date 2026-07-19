import { useMemo } from "react";
import ReactECharts from "echarts-for-react";
import type { AnalyticsChartConfig, AnalyticsDimensionKey, AnalyticsRecord } from "../../shared/analytics";
import { filterRecords } from "../../analytics/analyticsUtils";
import { buildBarOption, buildChartSubtitle, buildChartTitle, buildHeatmapOption, buildPieOption, buildScatterOption } from "./chartUtils";
import { ChartConfigControls } from "./ChartConfigControls";
import type { ChartClickPayload } from "./types";

type AnalyticsChartProps = {
  config: AnalyticsChartConfig;
  records: AnalyticsRecord[];
  onSelect: (payload: ChartClickPayload) => void;
  onChangeConfig?: (config: AnalyticsChartConfig) => void;
};

export function AnalyticsChart({ config, records, onSelect, onChangeConfig }: AnalyticsChartProps) {
  const scopedRecords = useMemo(() => filterRecords(records, config.localFilters || {}), [config.localFilters, records]);
  const chart = useMemo(() => {
    if (config.chartType === "bar-horizontal") return buildBarOption(config, scopedRecords, true);
    if (config.chartType === "bar-vertical") return buildBarOption(config, scopedRecords, false);
    if (config.chartType === "pie") return buildPieOption(config, scopedRecords);
    if (config.chartType === "scatter") return buildScatterOption(config, scopedRecords);
    return buildHeatmapOption(config, scopedRecords);
  }, [config, scopedRecords]);

  const onEvents = useMemo(
    () => ({
      click: (params: { data?: { dimensionKey?: AnalyticsDimensionKey; dimensionValue?: string } }) => {
        const dimension = params.data?.dimensionKey;
        const value = params.data?.dimensionValue;
        if (dimension && value) onSelect({ dimension, value });
      }
    }),
    [onSelect]
  );

  return (
    <section className="analytics-chart-panel">
      <header>
        <div className="analytics-chart-title">
          <h3>{buildChartTitle(config)}</h3>
          <span>{buildChartSubtitle(config)}</span>
        </div>
        <ChartConfigControls config={config} onChange={onChangeConfig} />
      </header>
      {chart.empty ? (
        <div className="analytics-chart-empty">Sin datos</div>
      ) : (
        <ReactECharts option={chart.option} style={{ height: config.chartType === "heatmap" ? 330 : 292 }} notMerge lazyUpdate onEvents={onEvents} />
      )}
    </section>
  );
}

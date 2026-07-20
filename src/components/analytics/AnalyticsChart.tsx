import { useMemo } from "react";
import { Maximize2, Minimize2, SlidersHorizontal } from "lucide-react";
import ReactEChartsCore from "echarts-for-react/lib/core";
import * as echarts from "echarts/core";
import { BarChart, HeatmapChart, PieChart, ScatterChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent, VisualMapComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { AnalyticsChartConfig, AnalyticsDimensionKey, AnalyticsRecord } from "../../shared/analytics";
import { filterRecords } from "../../analytics/analyticsUtils";
import { buildBarOption, buildChartSubtitle, buildChartTitle, buildHeatmapOption, buildPieOption, buildScatterOption } from "./chartUtils";
import { ChartConfigControls } from "./ChartConfigControls";
import type { ChartClickPayload } from "./types";

echarts.use([
  BarChart,
  HeatmapChart,
  PieChart,
  ScatterChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  VisualMapComponent,
  CanvasRenderer
]);

type AnalyticsChartProps = {
  config: AnalyticsChartConfig;
  records: AnalyticsRecord[];
  theme: "light" | "dark";
  onSelect: (payload: ChartClickPayload) => void;
  onChangeConfig?: (config: AnalyticsChartConfig) => void;
  isExpanded?: boolean;
  onExpand?: () => void;
  onCloseExpanded?: () => void;
};

export function AnalyticsChart({ config, records, theme, onSelect, onChangeConfig, isExpanded = false, onExpand, onCloseExpanded }: AnalyticsChartProps) {
  const scopedRecords = useMemo(() => filterRecords(records, config.localFilters || {}), [config.localFilters, records]);
  const chart = useMemo(() => {
    if (config.chartType === "bar-horizontal") return buildBarOption(config, scopedRecords, true, theme, isExpanded);
    if (config.chartType === "bar-vertical") return buildBarOption(config, scopedRecords, false, theme, isExpanded);
    if (config.chartType === "pie") return buildPieOption(config, scopedRecords, theme, isExpanded);
    if (config.chartType === "scatter") return buildScatterOption(config, scopedRecords, theme, isExpanded);
    return buildHeatmapOption(config, scopedRecords, theme, isExpanded);
  }, [config, isExpanded, scopedRecords, theme]);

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
  const title = buildChartTitle(config);

  return (
    <section className={`analytics-chart-panel${isExpanded ? " is-expanded" : ""}`}>
      <header>
        <div className="analytics-chart-title">
          <h3>{title}</h3>
          <span>{buildChartSubtitle(config)}</span>
        </div>
        <div className="analytics-chart-actions">
          {onChangeConfig ? (
            <details className="analytics-chart-config">
              <summary aria-label={`Configurar ${title}`}>
                <SlidersHorizontal size={14} />
                Configurar
              </summary>
              <div className="analytics-chart-config-popover">
                <ChartConfigControls config={config} onChange={onChangeConfig} />
              </div>
            </details>
          ) : null}
          {isExpanded ? (
            <button className="analytics-chart-icon-button" type="button" aria-label={`Contraer ${title}`} onClick={onCloseExpanded}>
              <Minimize2 size={14} />
            </button>
          ) : onExpand ? (
            <button className="analytics-chart-icon-button" type="button" aria-label={`Expandir ${title}`} onClick={onExpand}>
              <Maximize2 size={14} />
            </button>
          ) : null}
        </div>
      </header>
      {chart.empty ? (
        <div className="analytics-chart-empty">Sin datos</div>
      ) : (
        <ReactEChartsCore
          echarts={echarts}
          key={theme}
          theme={theme === "dark" ? "dark" : undefined}
          option={{ ...chart.option, backgroundColor: "transparent" }}
          style={{ height: isExpanded ? "min(72vh, 720px)" : config.chartType === "heatmap" ? 330 : 292 }}
          notMerge
          lazyUpdate
          onEvents={onEvents}
        />
      )}
    </section>
  );
}

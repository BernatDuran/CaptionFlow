import { useId, useMemo } from "react";
import { Maximize2, Minimize2, SlidersHorizontal } from "lucide-react";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { dispose, getInstanceByDom, init, use } from "echarts/core";
import { BarChart, HeatmapChart, PieChart, ScatterChart } from "echarts/charts";
import { AriaComponent, GridComponent, LegendComponent, TooltipComponent, VisualMapComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { AnalyticsChartConfig, AnalyticsDimensionKey, AnalyticsRecord } from "../../shared/analytics";
import { filterRecords } from "../../analytics/analyticsUtils";
import { buildAccessibleChartData, buildBarOption, buildChartSubtitle, buildChartTitle, buildHeatmapOption, buildPieOption, buildScatterOption } from "./chartUtils";
import { ChartConfigControls } from "./ChartConfigControls";
import type { ChartClickPayload } from "./types";

use([
  BarChart,
  HeatmapChart,
  PieChart,
  ScatterChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  VisualMapComponent,
  CanvasRenderer,
  AriaComponent
]);

const echartsCore = { dispose, getInstanceByDom, init };

type AnalyticsChartProps = {
  config: AnalyticsChartConfig;
  records: AnalyticsRecord[];
  theme: "light" | "dark";
  onSelect: (payload: ChartClickPayload) => void;
  onChangeConfig?: (config: AnalyticsChartConfig) => void;
  isExpanded?: boolean;
  titleId?: string;
  onExpand?: () => void;
  onCloseExpanded?: () => void;
};

export function AnalyticsChart({ config, records, theme, onSelect, onChangeConfig, isExpanded = false, titleId, onExpand, onCloseExpanded }: AnalyticsChartProps) {
  const descriptionId = useId();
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
  const accessibleData = useMemo(() => buildAccessibleChartData(config, scopedRecords), [config, scopedRecords]);
  const accessibleDescription = `${title}. ${buildChartSubtitle(config)}. ${scopedRecords.length.toLocaleString("es")} registros incluidos.`;

  return (
    <section className={`analytics-chart-panel${isExpanded ? " is-expanded" : ""}`}>
      <header>
        <div className="analytics-chart-title">
          <h3 id={titleId}>{title}</h3>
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
        <>
          <p id={descriptionId} className="sr-only">{accessibleDescription}</p>
          <ReactEChartsCore
            echarts={echartsCore}
            key={theme}
            theme={theme === "dark" ? "dark" : undefined}
            option={{ ...chart.option, backgroundColor: "transparent", aria: { enabled: true, description: accessibleDescription } }}
            style={{ height: isExpanded ? "min(72vh, 720px)" : config.chartType === "heatmap" ? 330 : 292 }}
            notMerge
            lazyUpdate
            onEvents={onEvents}
            aria-describedby={descriptionId}
          />
          <details className="analytics-chart-data">
            <summary>Ver datos del gráfico</summary>
            <div className="analytics-chart-table-wrap">
              <table>
                <thead><tr>{accessibleData.columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
                <tbody>{accessibleData.rows.map((row, index) => <tr key={`${row.join("-")}-${index}`}>{row.map((cell, cellIndex) => <td key={`${cell}-${cellIndex}`}>{cell}</td>)}</tr>)}</tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}

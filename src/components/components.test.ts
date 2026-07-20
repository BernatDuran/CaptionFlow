import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppErrorSummary } from "./AppErrorSummary";
import { ChartConfigControls } from "./analytics/ChartConfigControls";
import { DEFAULT_ANALYTICS_CHARTS } from "./analytics/constants";
import { ProcessingStatus } from "./ProcessingStatus";

test("error summary renders concurrent errors instead of hiding all but one", () => {
  const html = renderToStaticMarkup(createElement(AppErrorSummary, {
    errors: [
      { source: "Historial", message: "No se pudo cargar" },
      { source: "Proveedor", message: "No configurado" }
    ]
  }));
  assert.match(html, /Historial/);
  assert.match(html, /Proveedor/);
});

test("processing status exposes a real cancellation control", () => {
  const html = renderToStaticMarkup(createElement(ProcessingStatus, {
    status: "Generando documento",
    isProcessing: true,
    onCancel: () => undefined
  }));
  assert.match(html, /Cancelar proceso/);
});

test("interrupted status explains recovery and exposes retry", () => {
  const html = renderToStaticMarkup(createElement(ProcessingStatus, {
    status: "Interrumpido",
    isProcessing: false,
    canRetry: true,
    onRetry: () => undefined
  }));
  assert.match(html, /conserva los datos necesarios/);
  assert.match(html, /Reintentar proceso/);
});

test("analytics exposes labeled chart controls and six default charts", () => {
  assert.equal(DEFAULT_ANALYTICS_CHARTS.length, 6);
  assert.ok(DEFAULT_ANALYTICS_CHARTS.some((chart) => chart.id === "default-prompt-efficiency"));

  const html = renderToStaticMarkup(createElement(ChartConfigControls, {
    config: {
      id: "scatter",
      title: "Dispersion",
      chartType: "scatter",
      dimension: "videoTitle",
      metricX: "videoDurationSeconds",
      metricY: "totalTokens",
      aggregation: "sum"
    },
    onChange: () => undefined
  }));

  assert.match(html, /Agrupar puntos/);
  assert.match(html, /Eje X/);
  assert.match(html, /Eje Y/);
  assert.match(html, /Agregacion/);
});

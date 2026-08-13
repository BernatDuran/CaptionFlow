import { expect, test } from "@playwright/test";
import { installMockApi } from "./mockApi";

test("mantiene compactos los filtros, acciones del historial y controles de configuracion", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");

  const channelFilter = page.getByRole("button", { name: "Filtrar por canal" });
  expect((await channelFilter.boundingBox())?.height).toBeLessThanOrEqual(32);

  await page.getByText("Video de prueba", { exact: true }).click();
  const external = page.locator(".history-external-link");
  const remove = page.locator(".history-group-delete");
  const externalBox = await external.boundingBox();
  const removeBox = await remove.boundingBox();
  expect(externalBox?.height).toBeLessThanOrEqual(26);
  expect(removeBox?.height).toBeLessThanOrEqual(26);
  expect((removeBox?.x || 0) - ((externalBox?.x || 0) + (externalBox?.width || 0))).toBeLessThanOrEqual(2);

  const historyOptions = page.locator(".history-item.nested .compact-options-button");
  expect((await historyOptions.boundingBox())?.height).toBeLessThanOrEqual(36);

  await page.getByRole("button", { name: "Abrir configuracion" }).click();
  const settings = page.getByRole("dialog");
  expect((await settings.getByRole("button", { name: "Guardar" }).boundingBox())?.height).toBeLessThanOrEqual(38);
  expect((await settings.locator("select").first().boundingBox())?.height).toBeLessThanOrEqual(42);
});

test("oculta la configuracion avanzada de los graficos hasta solicitarla", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Abrir analitica" }).click();
  await expect(page.getByRole("heading", { name: "Analitica" })).toBeVisible({ timeout: 20_000 });

  const configButtons = page.getByText("Configurar", { exact: true });
  await expect(configButtons.first()).toBeVisible({ timeout: 20_000 });
  const chartSelects = page.locator(".analytics-chart-controls select");
  await configButtons.first().click();
  await expect(chartSelects.first()).toBeVisible();
});

test("filtra la analitica por numero de documentos procesados por video", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Abrir analitica" }).click();
  await expect(page.getByRole("heading", { name: "Analitica" })).toBeVisible({ timeout: 20_000 });

  const documentCountFilter = page.getByLabel("Documentos por vídeo");
  await expect(documentCountFilter).toContainText("1 documento (2)");
  await documentCountFilter.selectOption("1");
  await expect(page.getByText("2 registros filtrados", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Documentos por vídeo: 1 documento" })).toBeVisible();
});

test("guarda la configuracion del dashboard principal tras recargar", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Abrir analitica" }).click();
  await expect(page.getByRole("heading", { name: "Analitica" })).toBeVisible({ timeout: 20_000 });

  await page.getByText("Configurar", { exact: true }).first().click();
  const dimension = page.getByRole("combobox", { name: "Dimension del grafico" }).first();
  await dimension.selectOption("channelName");
  await page.waitForTimeout(600);

  await page.reload();
  await page.getByRole("button", { name: "Abrir analitica" }).click();
  await expect(page.getByRole("heading", { name: "Analitica" })).toBeVisible({ timeout: 20_000 });
  await page.getByText("Configurar", { exact: true }).first().click();
  await expect(page.getByRole("combobox", { name: "Dimension del grafico" }).first()).toHaveValue("channelName");
});

test("muestra un resumen compacto cuando solo hay un registro analitico", async ({ page }) => {
  await installMockApi(page, { analyticsRecordCount: 1 });
  await page.goto("/");
  await page.getByRole("button", { name: "Abrir analitica" }).click();
  await expect(page.getByRole("heading", { name: "Resumen del único registro" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Se mostrarán gráficos comparativos", { exact: false })).toBeVisible();
  await expect(page.getByText("Configurar", { exact: true })).toHaveCount(0);
});

test("iguala el boton Opciones con las acciones compactas del resultado", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await page.getByPlaceholder("https://www.youtube.com/watch?v=...").fill("https://www.youtube.com/watch?v=abcdefghijk");
  await page.getByRole("button", { name: "Procesar" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Documento de prueba", { timeout: 10_000 });

  const copyBox = await dialog.getByRole("button", { name: "Copiar" }).boundingBox();
  const optionsBox = await dialog.getByRole("button", { name: "Opciones" }).boundingBox();
  expect(optionsBox?.height).toBeLessThanOrEqual(32);
  expect(Math.abs((optionsBox?.height || 0) - (copyBox?.height || 0))).toBeLessThanOrEqual(2);
});

import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { installMockApi } from "./mockApi";

test("procesa un video y presenta el resultado completo", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await page.getByPlaceholder("https://www.youtube.com/watch?v=...").fill("https://www.youtube.com/watch?v=abcdefghijk");
  await page.getByRole("button", { name: "Procesar" }).click();
  await expect(page.getByRole("dialog")).toContainText("Documento de prueba", { timeout: 10_000 });
  await expect(page.getByRole("dialog")).toContainText("Contenido generado correctamente");
});

test("notifica la finalización del lote e informa de los documentos con error", async ({ page }) => {
  await installMockApi(page, { batchCompletion: "partial" });
  await page.goto("/");

  const dialog = page.getByRole("dialog", { name: "Lote terminado con incidencias" });
  await expect(dialog).toBeVisible({ timeout: 6_000 });
  await expect(dialog).toContainText("8 de 10 documentos completados y 2 con error");
  await expect(dialog.getByText("8", { exact: true })).toBeVisible();
  await expect(dialog.getByText("2", { exact: true })).toBeVisible();

  const closeButton = dialog.getByRole("button", { name: "Cerrar" });
  const detailsButton = dialog.getByRole("button", { name: "Ver detalles" });
  const closeBox = await closeButton.boundingBox();
  const detailsBox = await detailsButton.boundingBox();
  expect(closeBox?.height).toBe(detailsBox?.height);

  await detailsButton.click();
  const settings = page.getByRole("dialog", { name: "Configuración" });
  await expect(settings.getByRole("tab", { name: "Procesamiento por lotes" })).toHaveAttribute("aria-selected", "true");
  await expect(settings.getByRole("heading", { name: /8 completados de 10/ })).toBeVisible();

  await settings.getByRole("button", { name: "Cerrar configuración" }).click();
  await page.getByRole("button", { name: "Abrir configuracion" }).click();
  const reopenedSettings = page.getByRole("dialog", { name: "Configuración" });
  await reopenedSettings.getByRole("tab", { name: "Procesamiento por lotes" }).click();
  await expect(reopenedSettings.getByText("Tipo de lote y vídeos", { exact: true })).toBeVisible();
  await expect(reopenedSettings.getByRole("heading", { name: /8 completados de 10/ })).toHaveCount(0);
});

test("abre el lote activo desde el aviso principal con un diseño accesible", async ({ page }) => {
  await installMockApi(page, { configurationLockedMode: "batch" });
  await page.goto("/");

  const notice = page.locator(".manual-processing-blocked");
  await expect(notice).toContainText("Procesamiento por lotes en curso", { timeout: 6_000 });
  const accessibility = await new AxeBuilder({ page }).include(".manual-processing-blocked").analyze();
  expect(accessibility.violations.filter((violation) => ["serious", "critical"].includes(violation.impact || ""))).toEqual([]);

  await notice.getByRole("button", { name: "Ver lote" }).click();
  const settings = page.getByRole("dialog", { name: "Configuración" });
  await expect(settings.getByRole("tab", { name: "Procesamiento por lotes" })).toHaveAttribute("aria-selected", "true");
  await expect(settings.getByRole("heading", { name: "0 completados de 1" })).toBeVisible();
  await expect(settings.getByRole("button", { name: "Pausar" })).toBeVisible();
});

test("bloquea la configuración de procesamiento mientras hay una ejecución activa", async ({ page }) => {
  await installMockApi(page, { configurationLockedMode: "manual" });
  await page.goto("/");
  await page.getByRole("button", { name: "Abrir configuracion" }).click();

  const dialog = page.getByRole("dialog", { name: "Configuración" });
  await expect(dialog.getByText(/configuración de procesamiento está bloqueada.*manual/i)).toBeVisible();
  await expect(dialog.getByLabel("Proveedor de IA")).toBeDisabled();

  await dialog.getByRole("tab", { name: "Almacenamiento" }).click();
  await expect(dialog.getByLabel("Ruta raíz de almacenamiento")).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Guardar" })).toBeDisabled();
});

test("cancela realmente un proceso largo", async ({ page }) => {
  const state = await installMockApi(page, { processMode: "running" });
  await page.goto("/");
  await page.getByPlaceholder("https://www.youtube.com/watch?v=...").fill("https://www.youtube.com/watch?v=abcdefghijk");
  await page.getByRole("button", { name: "Procesar" }).click();
  await page.getByRole("button", { name: "Cancelar proceso" }).click();
  await expect(page.getByText("Cancelado", { exact: true })).toBeVisible();
  expect(state.cancelled).toBe(true);
});

test("permite continuar tras advertir que el modelo no informa su contexto", async ({ page }) => {
  const state = await installMockApi(page, { processMode: "unknownLimits" });
  await page.goto("/");
  await page.getByPlaceholder("https://www.youtube.com/watch?v=...").fill("https://www.youtube.com/watch?v=abcdefghijk");
  await page.getByRole("button", { name: "Procesar" }).click();

  const dialog = page.getByRole("dialog", { name: "Limites de contexto desconocidos" });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await dialog.getByRole("button", { name: "Continuar de todos modos" }).click();
  await expect(page.getByRole("dialog")).toContainText("Contenido generado correctamente", { timeout: 10_000 });
  expect(state.processAllowsUnknownLimits).toBe(true);
});

test("carga desde historial la URL del video para reprocesarlo", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");

  await page.getByRole("button", { name: "Cargar URL de Video de prueba en el formulario" }).click();
  await expect(page.getByPlaceholder("https://www.youtube.com/watch?v=...")).toHaveValue("https://www.youtube.com/watch?v=abcdefghijk");
  await expect(page.locator(".history-group")).toHaveClass(/is-active-video/);
});

test("actualiza el catálogo de modelos al cambiar de proveedor", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Abrir configuracion" }).click();

  await page.getByLabel("Proveedor de IA").selectOption("nanogpt");
  await expect(page.locator(".model-combobox-trigger")).toContainText("qwen3.5-397b-a17b");
  await page.getByRole("button", { name: "Seleccionar modelo" }).click();
  await expect(page.locator(".model-option-select", { hasText: "qwen3.5-397b-a17b" })).toBeVisible();
  await expect(page.locator(".model-option-select", { hasText: "gpt-4.1-mini" })).toHaveCount(0);
});

test("cambia de proveedor y modelo desde los favoritos", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");

  await page.getByRole("button", { name: /Cambiar modelo\. Actual:/ }).click();
  const favorites = page.getByRole("dialog", { name: "Modelos favoritos" });
  await expect(favorites.getByText("Google Gemini", { exact: true })).toBeVisible();
  await favorites.getByRole("button", { name: /Gemini 2\.0 Flash/ }).click();

  await expect(page.getByRole("button", { name: /Actual: Google Gemini/ })).toBeVisible();
});

test("guarda las estrellas de favoritos inmediatamente", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Abrir configuracion" }).click();
  await page.getByLabel("Proveedor de IA").selectOption("nanogpt");
  await page.getByRole("button", { name: "Seleccionar modelo" }).click();
  await page.getByRole("button", { name: /Añadir qwen3\.5-397b-a17b a favoritos/ }).click();
  await expect(page.getByText("3/10 favoritos", { exact: true })).toBeVisible();
});

test("reprocesa vídeos guardados y permite omitir combinaciones existentes", async ({ page }) => {
  const state = await installMockApi(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Abrir configuracion" }).click();
  await page.getByLabel("Proveedor de IA").selectOption("nanogpt");
  await page.getByRole("tab", { name: "Procesamiento por lotes" }).click();

  await page.getByRole("radio", { name: /Vídeos ya procesados/ }).check();
  const documentCountFilter = page.getByLabel("N.º documentos");
  await expect(documentCountFilter).toContainText("1 documento");
  await documentCountFilter.selectOption("1");
  const storedVideo = page.getByRole("checkbox", { name: /Video de prueba/ });
  await expect(storedVideo).toBeVisible();
  await storedVideo.check();
  await page.getByRole("button", { name: "Revisar e iniciar" }).click();

  const conflicts = page.getByRole("dialog", { name: "Combinaciones ya procesadas" });
  await expect(conflicts).toContainText("1 de 1");
  await expect(conflicts.getByRole("button", { name: "Reprocesar igualmente" })).toBeVisible();
  await expect(conflicts.getByRole("button", { name: "Omitir existentes" })).toBeVisible();
  const conflictAccessibility = await new AxeBuilder({ page }).include(".batch-existing-results-modal").analyze();
  expect(conflictAccessibility.violations.filter((violation) => ["serious", "critical"].includes(violation.impact || ""))).toEqual([]);
  await conflicts.getByRole("button", { name: "Cancelar" }).click();
  await expect(storedVideo).toBeChecked();

  await page.getByRole("button", { name: "Revisar e iniciar" }).click();
  await page.getByRole("dialog", { name: "Combinaciones ya procesadas" })
    .getByRole("button", { name: "Omitir existentes" })
    .click();

  await expect(page.getByRole("dialog", { name: "No había documentos nuevos" })).toBeVisible();
  expect(state.batchCreatedPayload).toMatchObject({
    source: "library",
    libraryVideoIds: ["video-abcdefghijk"],
    modelIds: ["qwen/qwen3.5-397b-a17b"],
    promptIds: ["summary"],
    existingResultPolicy: "skip"
  });
});

test("construye una descarga múltiple jerárquica sin estados inconsistentes", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Abrir configuracion" }).click();
  await page.getByRole("tab", { name: "Descargas" }).click();
  await page.getByRole("button", { name: "Descarga múltiple" }).click();

  const selector = page.getByRole("dialog", { name: "Seleccionar contenido" });
  await expect(selector).toBeVisible();
  const selectorBox = await selector.boundingBox();
  const viewport = page.viewportSize();
  expect(selectorBox?.width).toBeGreaterThan((viewport?.width || 1) * 0.85);
  expect(selectorBox?.height).toBeGreaterThan((viewport?.height || 1) * 0.8);
  await selector.getByRole("button", { name: "Expandir Video de prueba" }).click();
  const documentCheckbox = selector.getByRole("checkbox", { name: /gpt-4\.1-mini/ });
  await expect(documentCheckbox).toBeDisabled();

  await selector.getByRole("checkbox", { name: "Seleccionar vídeo Video de prueba" }).check();
  await expect(documentCheckbox).toBeEnabled();
  await expect(documentCheckbox).toBeChecked();
  await expect(selector.getByRole("checkbox", { name: /gemini-2\.0-flash/ })).toBeChecked();
  await expect(selector.getByText("2 documentos procesados seleccionados", { exact: true })).toBeVisible();

  await selector.getByRole("button", { name: "Cancelar", exact: true }).click();
  const cancelConfirm = page.getByRole("dialog", { name: "Cancelar selección" });
  await cancelConfirm.getByRole("button", { name: "Volver" }).click();
  await expect(documentCheckbox).toBeChecked();

  await selector.getByRole("button", { name: "Seleccionar todo", exact: true }).click();
  await expect(selector.getByText("2 vídeos seleccionados", { exact: true })).toBeVisible();
  await expect(selector.getByText("2 documentos procesados seleccionados", { exact: true })).toBeVisible();
  const accessibility = await new AxeBuilder({ page }).include(".bulk-download-modal").analyze();
  expect(accessibility.violations.filter((violation) => ["serious", "critical"].includes(violation.impact || ""))).toEqual([]);
  await selector.getByRole("button", { name: "Descargar", exact: true }).click();
  const downloadConfirm = page.getByRole("dialog", { name: "Confirmar descarga" });
  await expect(downloadConfirm).toContainText("¿Quieres descargar 2 vídeos con 2 documentos procesados?");
  const downloadPromise = page.waitForEvent("download");
  await downloadConfirm.getByRole("button", { name: "Sí, descargar" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("CaptionFlow_Zip_260720_120000.zip");
});

test("recupera un trabajo interrumpido y permite reintentarlo", async ({ page }) => {
  const state = await installMockApi(page, { processMode: "interrupted" });
  await page.addInitScript(() => sessionStorage.setItem("captionflow.activeProcessJob", "job-process"));
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Reintentar proceso" })).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "Reintentar proceso" }).click();
  await expect(page.getByRole("dialog")).toContainText("Documento de prueba", { timeout: 10_000 });
  expect(state.retried).toBe(true);
});

test("genera un diagrama desde el historial y mantiene accesibilidad en oscuro", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Activar modo oscuro" }).click();
  await page.getByText("Video de prueba", { exact: true }).click();
  await page.getByRole("button", { name: "Opciones" }).click();
  await page.getByRole("menuitem", { name: "Diagrama" }).click();
  await page.getByRole("menuitem", { name: "Flujo" }).click();
  await expect(page.getByRole("dialog")).toContainText("Inicio", { timeout: 10_000 });

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.filter((violation) => ["serious", "critical"].includes(violation.impact || ""))).toEqual([]);
});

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

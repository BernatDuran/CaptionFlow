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

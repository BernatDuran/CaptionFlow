import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { installMockApi } from "./mockApi";

test("main flow, dark mode and settings remain keyboard accessible", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "CaptionFlow" })).toBeVisible();

  await page.getByRole("button", { name: "Activar modo oscuro" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.getByRole("button", { name: "Abrir configuracion" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("tab", { name: "General" }).press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Almacenamiento" })).toHaveAttribute("aria-selected", "true");

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.filter((violation) => ["serious", "critical"].includes(violation.impact || ""))).toEqual([]);
});

test("dark mode keeps the main view and analytics visually stable", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Activar modo oscuro" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page).toHaveScreenshot("dark-main.png", { fullPage: true, animations: "disabled" });

  await page.getByRole("button", { name: "Abrir analitica" }).click();
  await expect(page.getByRole("heading", { name: "Analitica" })).toBeVisible({ timeout: 20_000 });
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.filter((violation) => ["serious", "critical"].includes(violation.impact || ""))).toEqual([]);
  await expect(page).toHaveScreenshot("dark-analytics.png", { fullPage: true, animations: "disabled" });
});

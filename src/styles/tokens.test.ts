import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");

function variables(block: string) {
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((match) => [match[1], match[2]])
  );
}

function luminance(hex: string) {
  const value = Number.parseInt(hex.slice(1), 16);
  const channels = [value >> 16, (value >> 8) & 255, value & 255].map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(foreground: string, background: string) {
  const foregroundLuminance = luminance(foreground);
  const backgroundLuminance = luminance(background);
  return (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
    (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
}

function assertContrast(theme: Record<string, string>, foreground: string, background: string, minimum: number) {
  const ratio = contrast(theme[foreground], theme[background]);
  assert.ok(ratio >= minimum, `${foreground}/${background}: ${ratio.toFixed(2)} debe ser >= ${minimum}`);
}

const lightBlock = css.match(/:root\s*{([\s\S]*?)}/)?.[1] || "";
const darkBlock = css.match(/:root\[data-theme="dark"\]\s*{([\s\S]*?)}/)?.[1] || "";

for (const [name, theme] of [["claro", variables(lightBlock)], ["oscuro", variables(darkBlock)]] as const) {
  test(`el tema ${name} mantiene contraste WCAG AA en texto y estados`, () => {
    assertContrast(theme, "color-text", "color-surface", 4.5);
    assertContrast(theme, "color-text-muted", "color-surface", 4.5);
    assertContrast(theme, "color-on-primary", "color-primary", 4.5);
    assertContrast(theme, "color-danger", "color-danger-bg", 4.5);
    assertContrast(theme, "color-success", "color-success-bg", 4.5);
    assertContrast(theme, "color-warning", "color-warning-bg", 4.5);
    assertContrast(theme, "color-accent", "color-accent-bg", 4.5);
  });

  test(`el tema ${name} diferencia los límites de controles y estados`, () => {
    assertContrast(theme, "color-border-strong", "color-surface", 3);
    assertContrast(theme, "color-danger-border", "color-danger-bg", 3);
    assertContrast(theme, "color-success-border", "color-success-bg", 3);
    assertContrast(theme, "color-warning-border", "color-warning-bg", 3);
    assertContrast(theme, "color-accent-border", "color-accent-bg", 3);
  });
}

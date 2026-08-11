import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(new URL("./components.css", import.meta.url), "utf8");

test("favorite switcher stays below modal backdrops", () => {
  assert.match(css, /\.favorite-model-switcher\s*\{[^}]*z-index:\s*10;/s);
  assert.match(css, /\.modal-backdrop\s*\{[^}]*z-index:\s*20;/s);
});

test("provider summary does not animate font weight", () => {
  const rule = css.match(/\.field \.provider-summary\s*\{([^}]*)\}/s)?.[1] || "";
  assert.match(rule, /transition:\s*color 0\.16s ease;/);
  assert.doesNotMatch(rule, /transition:[^;]*font-weight/);
});

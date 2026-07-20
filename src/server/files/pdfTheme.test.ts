import assert from "node:assert/strict";
import test from "node:test";
import { getPdfTheme } from "./pdfTheme";

test("offers distinct PDF presets and falls back safely", () => {
  assert.equal(getPdfTheme("modern").name, "Moderno");
  assert.equal(getPdfTheme("unknown").name, "Compacto");
});

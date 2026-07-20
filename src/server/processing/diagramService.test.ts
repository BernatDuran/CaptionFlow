import assert from "node:assert/strict";
import test from "node:test";
import { buildDocumentExcerpt, cleanMermaid, validateMermaid } from "./diagramService";

test("does not replace an invalid provider response with a generic diagram", () => {
  const cleaned = cleanMermaid("No puedo generar el diagrama");
  assert.equal(cleaned, "No puedo generar el diagrama");
  assert.match(validateMermaid(cleaned) || "", /no empieza/i);
});

test("accepts only the diagram types exposed by CaptionFlow", () => {
  assert.equal(validateMermaid("flowchart TD\n  A --> B"), null);
  assert.equal(validateMermaid("sequenceDiagram\n  A->>B: Hola"), null);
  assert.match(validateMermaid("classDiagram\n  class A") || "", /compatible/i);
});

test("keeps the beginning and conclusion when a document is truncated", () => {
  const markdown = `INICIO-${"a".repeat(50_000)}-FINAL`;
  const excerpt = buildDocumentExcerpt(markdown);
  assert.equal(excerpt.truncated, true);
  assert.match(excerpt.content, /^INICIO-/);
  assert.match(excerpt.content, /-FINAL$/);
  assert.match(excerpt.content, /contenido intermedio omitido/);
});

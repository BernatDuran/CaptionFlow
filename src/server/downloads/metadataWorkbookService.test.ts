import assert from "node:assert/strict";
import test from "node:test";
import { inflateRawSync } from "node:zlib";
import { createMetadataWorkbookBuffer } from "./metadataWorkbookService";

function readLocalEntries(zip: Buffer) {
  const entries = new Map<string, Buffer>();
  let offset = 0;
  while (offset + 30 <= zip.length && zip.readUInt32LE(offset) === 0x04034b50) {
    const method = zip.readUInt16LE(offset + 8);
    const compressedSize = zip.readUInt32LE(offset + 18);
    const nameLength = zip.readUInt16LE(offset + 26);
    const extraLength = zip.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const name = zip.subarray(nameStart, nameStart + nameLength).toString("utf8");
    const contentStart = nameStart + nameLength + extraLength;
    const compressed = zip.subarray(contentStart, contentStart + compressedSize);
    entries.set(name, method === 8 ? inflateRawSync(compressed) : compressed);
    offset = contentStart + compressedSize;
  }
  return entries;
}

test("creates a formatted two-sheet XLSX with the exact metadata schema", () => {
  const workbook = createMetadataWorkbookBuffer({
    videos: [{
      videoKey: "abc123",
      videoId: "abc123",
      videoUrl: "https://www.youtube.com/watch?v=abc123&list=uno",
      videoTitle: "Vídeo de análisis <principal>",
      durationSeconds: 1815,
      transcriptLanguage: "es-orig",
      transcriptWords: 5751,
      transcriptCharacters: 30354
    }],
    documents: [{
      modelId: "moonshotai/kimi-k2.6",
      videoId: "abc123",
      outputWords: 1085,
      documentInputTokens: 10644,
      documentOutputTokens: 2135,
      documentDurationMs: 74123
    }]
  }, new Date("2026-08-13T10:20:30.000Z"));
  const entries = readLocalEntries(workbook);

  assert.ok(entries.has("[Content_Types].xml"));
  assert.ok(entries.has("xl/workbook.xml"));
  assert.ok(entries.has("xl/styles.xml"));
  assert.ok(entries.has("xl/worksheets/sheet1.xml"));
  assert.ok(entries.has("xl/worksheets/sheet2.xml"));
  assert.ok(entries.has("xl/tables/table1.xml"));
  assert.ok(entries.has("xl/tables/table2.xml"));

  const workbookXml = entries.get("xl/workbook.xml")?.toString("utf8") || "";
  const videoSheet = entries.get("xl/worksheets/sheet1.xml")?.toString("utf8") || "";
  const documentSheet = entries.get("xl/worksheets/sheet2.xml")?.toString("utf8") || "";
  const videoTable = entries.get("xl/tables/table1.xml")?.toString("utf8") || "";

  assert.match(workbookXml, /sheet name="Video"/);
  assert.match(workbookXml, /sheet name="Doc procesado"/);
  assert.match(videoSheet, /<pane ySplit="1"[^>]+state="frozen"/);
  assert.match(videoSheet, /Videokey/);
  assert.match(videoSheet, /Transcript characters/);
  assert.match(videoSheet, /https:\/\/www\.youtube\.com\/watch\?v=abc123&amp;list=uno/);
  assert.match(videoSheet, /Vídeo de análisis &lt;principal&gt;/);
  assert.match(videoSheet, /<c r="E2" s="3"><v>1815<\/v><\/c>/);
  assert.match(documentSheet, /Document input tokens/);
  assert.match(documentSheet, /moonshotai\/kimi-k2\.6/);
  assert.match(documentSheet, /<c r="F2" s="3"><v>74123<\/v><\/c>/);
  assert.match(videoTable, /name="VideoTable"/);
  assert.match(videoTable, /ref="A1:H2"/);
  assert.match(videoTable, /TableStyleMedium2/);
});

test("keeps unavailable metrics blank and creates a valid empty documents table", () => {
  const workbook = createMetadataWorkbookBuffer({
    videos: [{ videoKey: "abc123", videoId: "abc123", videoTitle: "Solo transcripción" }],
    documents: []
  });
  const entries = readLocalEntries(workbook);
  const videoSheet = entries.get("xl/worksheets/sheet1.xml")?.toString("utf8") || "";
  const documentSheet = entries.get("xl/worksheets/sheet2.xml")?.toString("utf8") || "";
  const documentTable = entries.get("xl/tables/table2.xml")?.toString("utf8") || "";

  assert.match(videoSheet, /<c r="E2" s="3"\/>/);
  assert.match(videoSheet, /<c r="G2" s="3"\/>/);
  assert.match(documentSheet, /<dimension ref="A1:F1"\/>/);
  assert.match(documentTable, /ref="A1:F1"/);
});

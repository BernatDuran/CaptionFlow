import assert from "node:assert/strict";
import test from "node:test";
import type { HistoryItem, OperationRun, PromptDefinition, ResultMetadata } from "../types";
import { buildBulkDownloadLibraryFromRecords, buildMetadataWorkbookData, sanitizeArchiveSegment } from "./bulkDownloadService";

function historyItem(input: Partial<HistoryItem> & Pick<HistoryItem, "filename">): HistoryItem {
  return {
    downloadUrl: `/api/download/${input.filename}`,
    pdfUrl: `/api/pdf/${input.filename}`,
    hasDiagram: false,
    title: "Resultado",
    createdAt: "2026-08-12T10:00:00.000Z",
    size: 100,
    ...input
  };
}

const prompts: PromptDefinition[] = [
  { id: "prompt-a", filename: "a.md", name: "Resumen", description: "", outputFilenamePrefix: "x", temperature: 0.3, content: "A" },
  { id: "prompt-b", filename: "b.md", name: "Crítica", description: "", outputFilenamePrefix: "x", temperature: 0.3, content: "B" }
];

function documentRun(inputTokens: number, outputTokens: number, durationMs: number): OperationRun {
  return {
    runId: "run-document",
    operation: "document_generation",
    scope: "document",
    provider: "nanogpt",
    model: "model/selected",
    promptId: "prompt-a",
    diagramPromptId: null,
    diagramType: null,
    startedAt: "2026-08-12T10:00:00.000Z",
    finishedAt: "2026-08-12T10:01:00.000Z",
    durationMs,
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    usageSource: "provider_reported"
  };
}

test("groups documents into exactly two levels and assigns stable video and prompt codes", () => {
  const records: Array<{ item: HistoryItem; metadata: Partial<ResultMetadata> }> = [
    {
      item: historyItem({
        filename: "one.md",
        videoTitle: "Vídeo uno",
        videoUrl: "https://youtu.be/abc123",
        model: "model/one",
        promptName: "Resumen",
        processedAt: "2026-08-12T11:00:00.000Z"
      }),
      metadata: { videoId: "abc123", promptId: "prompt-a", promptContent: "A" }
    },
    {
      item: historyItem({
        filename: "two.md",
        videoTitle: "Vídeo uno",
        videoUrl: "https://www.youtube.com/watch?v=abc123",
        model: "model/two",
        promptName: "Crítica",
        processedAt: "2026-08-12T10:00:00.000Z"
      }),
      metadata: { videoId: "abc123", promptId: "prompt-b", promptContent: "B" }
    },
    {
      item: historyItem({ filename: "three.md", videoTitle: "Vídeo dos", videoUrl: "https://youtu.be/def456", model: "model/one", promptName: "Resumen" }),
      metadata: { videoId: "def456", promptId: "prompt-a", promptContent: "A" }
    }
  ];

  const library = buildBulkDownloadLibraryFromRecords(records, prompts, new Date("2026-08-12T12:00:00.000Z"));
  assert.equal(library.videos.length, 2);
  assert.equal(library.videos[0].position, 1);
  assert.equal(library.videos[0].documents.length, 2);
  assert.equal(library.videos[0].documents[0].promptCode, "A");
  assert.equal(library.videos[0].documents[1].promptCode, "B");
  assert.equal(library.videos[1].position, 2);
  assert.equal(library.videos[1].documents[0].promptCode, "A");
});

test("archive segment sanitization preserves Unicode while removing only unsafe filename characters", () => {
  assert.equal(sanitizeArchiveSegment("Optimización: ¿DAX/Power BI?", "Video"), "Optimización- ¿DAX-Power BI-");
  assert.equal(sanitizeArchiveSegment("CON", "Video"), "_CON");
  assert.equal(sanitizeArchiveSegment("  Título fiel.  ", "Video"), "Título fiel");
});

test("treats customized prompt contents as distinct prompts even when the base prompt id matches", () => {
  const records: Array<{ item: HistoryItem; metadata: Partial<ResultMetadata> }> = [
    {
      item: historyItem({ filename: "custom-one.md", videoTitle: "Uno", model: "Model", promptName: "Resumen" }),
      metadata: { videoId: "one", promptId: "prompt-a", promptContent: "Versión personalizada uno" }
    },
    {
      item: historyItem({ filename: "custom-two.md", videoTitle: "Dos", model: "Model", promptName: "Resumen" }),
      metadata: { videoId: "two", promptId: "prompt-a", promptContent: "Versión personalizada dos" }
    }
  ];
  const library = buildBulkDownloadLibraryFromRecords(records, prompts);
  const documents = library.videos.flatMap((video) => video.documents);
  assert.notEqual(documents[0].promptId, documents[1].promptId);
  assert.notEqual(documents[0].promptCode, documents[1].promptCode);
});

test("maps only selected documents into the workbook and keeps the real video id as the shared key", () => {
  const records: Array<{ item: HistoryItem; metadata: Partial<ResultMetadata> }> = [
    {
      item: historyItem({ filename: "selected.md", videoTitle: "Vídeo uno", videoUrl: "https://youtu.be/abc123", model: "model/selected", promptName: "Resumen" }),
      metadata: {
        videoId: "abc123",
        promptId: "prompt-a",
        outputWords: 1085,
        transcriptWords: 5751,
        transcriptChars: 30354,
        aiRuns: [documentRun(10644, 2135, 74123)]
      }
    },
    {
      item: historyItem({ filename: "not-selected.md", videoTitle: "Vídeo uno", videoUrl: "https://youtu.be/abc123", model: "model/not-selected", promptName: "Crítica" }),
      metadata: { videoId: "abc123", promptId: "prompt-b", outputWords: 900, aiRuns: [documentRun(9000, 1500, 30000)] }
    }
  ];
  const library = buildBulkDownloadLibraryFromRecords(records, prompts);
  const metadataByFilename = new Map(records.map((record) => [record.item.filename, record.metadata]));
  const workbook = buildMetadataWorkbookData(library.videos, new Set(["selected.md"]), metadataByFilename);

  assert.equal(workbook.videos.length, 1);
  assert.deepEqual(workbook.videos[0], {
    videoKey: "abc123",
    videoId: "abc123",
    videoUrl: "https://youtu.be/abc123",
    videoTitle: "Vídeo uno",
    durationSeconds: undefined,
    transcriptLanguage: undefined,
    transcriptWords: 5751,
    transcriptCharacters: 30354
  });
  assert.deepEqual(workbook.documents, [{
    modelId: "model/selected",
    videoId: "abc123",
    outputWords: 1085,
    documentInputTokens: 10644,
    documentOutputTokens: 2135,
    documentDurationMs: 74123
  }]);
});

test("keeps document duration unavailable when no run reports it", () => {
  const runWithoutDuration = {
    ...documentRun(1200, 300, 1),
    durationMs: undefined
  } as unknown as OperationRun;
  const records: Array<{ item: HistoryItem; metadata: Partial<ResultMetadata> }> = [{
    item: historyItem({
      filename: "without-duration.md",
      videoTitle: "Vídeo sin duración",
      videoUrl: "https://youtu.be/no-duration",
      model: "model/selected",
      promptName: "Resumen"
    }),
    metadata: {
      videoId: "no-duration",
      promptId: "prompt-a",
      aiRuns: [runWithoutDuration]
    }
  }];
  const library = buildBulkDownloadLibraryFromRecords(records, prompts);
  const workbook = buildMetadataWorkbookData(
    library.videos,
    new Set(["without-duration.md"]),
    new Map(records.map((record) => [record.item.filename, record.metadata]))
  );

  assert.equal(workbook.documents[0].documentDurationMs, undefined);
});

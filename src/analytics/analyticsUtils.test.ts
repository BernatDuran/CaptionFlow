import assert from "node:assert/strict";
import test from "node:test";
import { aggregateByDimension, facetOptions, filterRecords, safeDivide } from "./analyticsUtils";
import type { AnalyticsRecord } from "../shared/analytics";

function record(patch: Partial<AnalyticsRecord>): AnalyticsRecord {
  return {
    filename: "a.md",
    title: "A",
    videoTitle: "Video A",
    videoUrl: null,
    channelName: "Canal A",
    provider: "openai",
    model: "gpt-a",
    promptName: "Resumen",
    artifactType: "all",
    hasDiagram: false,
    diagramCount: 0,
    diagramKinds: [],
    processedAt: "2026-06-18T10:00:00.000Z",
    month: "2026-06",
    transcriptLanguage: "es",
    transcriptSource: "official",
    totalTokens: 100,
    inputTokens: 80,
    outputTokens: 20,
    processingDurationMs: 1000,
    videoDurationSeconds: 60,
    transcriptWords: 100,
    outputWords: 30,
    documentCount: 1,
    tokensPerVideoMinute: 100,
    tokensPerInputWord: 1,
    tokensPerOutputWord: 100 / 30,
    processingSecondsPerVideoMinute: 1,
    outputWordsPerInputWord: 0.3,
    unavailableUsageRuns: 0,
    ...patch
  };
}

test("safeDivide protects generated ratios", () => {
  assert.equal(safeDivide(4, 2), 2);
  assert.equal(safeDivide(4, 0), null);
  assert.equal(safeDivide(null, 2), null);
});

test("filters records by selected dimensions", () => {
  const records = [
    record({ filename: "a.md", channelName: "Canal A", provider: "openai" }),
    record({ filename: "b.md", channelName: "Canal B", provider: "google" })
  ];

  assert.deepEqual(filterRecords(records, { channelName: "Canal B" }).map((item) => item.filename), ["b.md"]);
});

test("filters complete videos by their exact number of processed documents", () => {
  const records = [
    record({ filename: "a-1.md", videoUrl: "https://youtu.be/video-a", videoTitle: "Video A", channelName: "Canal A" }),
    record({ filename: "a-2.md", videoUrl: "https://youtu.be/video-a", videoTitle: "Video A", channelName: "Canal A" }),
    record({ filename: "a-3.md", videoUrl: "https://youtu.be/video-a", videoTitle: "Video A", channelName: "Canal A" }),
    record({ filename: "b-1.md", videoUrl: "https://youtu.be/video-b", videoTitle: "Video B", channelName: "Canal B" })
  ];

  assert.deepEqual(
    filterRecords(records, { videoDocumentCount: "3" }).map((item) => item.filename),
    ["a-1.md", "a-2.md", "a-3.md"]
  );
  assert.deepEqual(
    facetOptions(records, {}, "videoDocumentCount").map(({ value, label, count }) => ({ value, label, count })),
    [
      { value: "1", label: "1 documento", count: 1 },
      { value: "3", label: "3 documentos", count: 1 }
    ]
  );
  assert.deepEqual(
    facetOptions(records, { channelName: "Canal A" }, "videoDocumentCount").map((option) => option.value),
    ["3"]
  );
});

test("builds facet options excluding the active facet key", () => {
  const records = [
    record({ channelName: "Canal A", provider: "openai" }),
    record({ channelName: "Canal B", provider: "openai" }),
    record({ channelName: "Canal C", provider: "google" })
  ];

  const options = facetOptions(records, { channelName: "Canal A", provider: "openai" }, "channelName");
  assert.equal(options.length, 2);
  assert.deepEqual(options.map((option) => option.value).sort(), ["Canal A", "Canal B"]);
});

test("aggregates sum, average and count by dimension", () => {
  const records = [
    record({ channelName: "Canal A", totalTokens: 100 }),
    record({ channelName: "Canal A", totalTokens: 300 }),
    record({ channelName: "Canal B", totalTokens: 50 })
  ];

  assert.equal(aggregateByDimension(records, "channelName", { metric: "totalTokens", aggregation: "sum" })[0].value, 400);
  assert.equal(aggregateByDimension(records, "channelName", { metric: "totalTokens", aggregation: "average" })[0].value, 200);
  assert.equal(aggregateByDimension(records, "channelName", { aggregation: "count" })[0].value, 2);
});

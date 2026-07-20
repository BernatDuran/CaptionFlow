import assert from "node:assert/strict";
import test from "node:test";
import type { HistoryItem } from "../types";
import { buildHistoryPage } from "./historyService";

function item(index: number, channel = "Canal A"): HistoryItem {
  return {
    filename: `result-${index}.md`,
    downloadUrl: `/download/${index}`,
    pdfUrl: `/pdf/${index}`,
    hasDiagram: index % 2 === 0,
    title: `Resultado ${index}`,
    videoTitle: `Video ${index}`,
    videoUrl: `https://youtu.be/video-${index}`,
    channelName: channel,
    model: index % 2 ? "model-a" : "model-b",
    processedAt: new Date(2026, 0, index + 1).toISOString(),
    createdAt: new Date(2026, 0, index + 1).toISOString(),
    size: 100
  };
}

test("paginates exactly 10 videos while keeping totals and facets global", () => {
  const items = Array.from({ length: 75 }, (_, index) => item(index, index < 60 ? "Canal A" : "Canal B"));
  const page = buildHistoryPage(items, { page: 2 });
  assert.equal(page.items.length, 10);
  assert.equal(page.pagination.pageSize, 10);
  assert.equal(page.pagination.totalItems, 75);
  assert.equal(page.pagination.totalGroups, 75);
  assert.equal(page.pagination.totalPages, 8);
  assert.deepEqual(page.facets.channels, [
    { value: "Canal A", count: 60 },
    { value: "Canal B", count: 15 }
  ]);
});

test("keeps every document from each of the 10 videos on the selected page", () => {
  const items = Array.from({ length: 12 }, (_, videoIndex) =>
    Array.from({ length: (videoIndex % 3) + 1 }, (_, documentIndex) => ({
      ...item(videoIndex),
      filename: `result-${videoIndex}-${documentIndex}.md`,
      title: `Resultado ${videoIndex}-${documentIndex}`,
      processedAt: new Date(2026, 0, videoIndex + 1, documentIndex).toISOString(),
      createdAt: new Date(2026, 0, videoIndex + 1, documentIndex).toISOString()
    }))
  ).flat();

  const firstPage = buildHistoryPage(items, { page: 1 });
  const secondPage = buildHistoryPage(items, { page: 2 });

  assert.equal(firstPage.pagination.pageSize, 10);
  assert.equal(firstPage.pagination.totalGroups, 12);
  assert.equal(firstPage.pagination.totalPages, 2);
  assert.equal(new Set(firstPage.items.map((entry) => entry.videoUrl)).size, 10);
  assert.equal(firstPage.items.length, 21);
  assert.equal(new Set(secondPage.items.map((entry) => entry.videoUrl)).size, 2);
  assert.equal(secondPage.items.length, 3);
});

test("applies filters to totals but computes the active facet without itself", () => {
  const page = buildHistoryPage([item(1, "Canal A"), item(2, "Canal B")], { channel: "Canal B", diagram: true });
  assert.equal(page.pagination.totalItems, 1);
  assert.equal(page.facets.channels.length, 1);
  assert.equal(page.facets.channels[0].value, "Canal B");
});

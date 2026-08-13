import assert from "node:assert/strict";
import test from "node:test";
import type { BulkDownloadVideo } from "../../api/types";
import { bulkDownloadFilterOptions, EMPTY_BULK_DOWNLOAD_FILTERS, filterBulkDownloadVideos } from "./bulkDownloadFilters";

function video(id: string, documentCount: number): BulkDownloadVideo {
  return {
    id,
    position: Number(id.replace(/\D/g, "")) || 1,
    title: `Vídeo ${id}`,
    channelName: "Canal",
    processedAt: "2026-08-13T10:00:00.000Z",
    documents: Array.from({ length: documentCount }, (_, index) => ({
      filename: `${id}-${index}.md`,
      provider: "nanogpt",
      model: index === 0 ? "model-a" : "model-b",
      promptId: "summary",
      promptName: "Resumen",
      promptCode: "A"
    }))
  };
}

test("filters library videos by their total processed document count", () => {
  const videos = [video("video-1", 1), video("video-2", 5), video("video-3", 5)];
  const filtered = filterBulkDownloadVideos(videos, { ...EMPTY_BULK_DOWNLOAD_FILTERS, documentCount: "5" });

  assert.deepEqual(filtered.map((item) => item.id), ["video-2", "video-3"]);
  assert.deepEqual(bulkDownloadFilterOptions(videos).documentCounts, [1, 5]);
});

test("keeps document-count filtering based on the video total when another document filter is active", () => {
  const videos = [video("video-1", 1), video("video-2", 5)];
  const filtered = filterBulkDownloadVideos(videos, {
    ...EMPTY_BULK_DOWNLOAD_FILTERS,
    documentCount: "5",
    model: "model-a"
  });

  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, "video-2");
  assert.equal(filtered[0].documents.length, 1);
});

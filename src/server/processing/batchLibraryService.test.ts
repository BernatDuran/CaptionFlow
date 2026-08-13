import assert from "node:assert/strict";
import test from "node:test";
import type { BulkDownloadLibraryResponse } from "../../api/types";
import { buildBatchPreview, filterReprocessableBatchLibrary, type ResolvedBatchVideo } from "./batchLibraryService";

const library: BulkDownloadLibraryResponse = {
  generatedAt: "2026-08-14T10:00:00.000Z",
  videos: [
    {
      id: "video-a",
      position: 1,
      title: "Vídeo A",
      videoUrl: "https://youtu.be/abcdefghijk",
      documents: [{
        filename: "a.md",
        provider: "nanogpt",
        model: "model-a",
        promptId: "prompt-a",
        promptName: "Prompt A",
        promptCode: "A",
        processedAt: "2026-08-13T10:00:00.000Z"
      }]
    },
    {
      id: "video-without-url",
      position: 2,
      title: "Sin URL",
      documents: []
    }
  ]
};

test("keeps only library videos that can be reprocessed", () => {
  const filtered = filterReprocessableBatchLibrary(library);
  assert.deepEqual(filtered.videos.map((video) => video.id), ["video-a"]);
});

test("detects existing video-model-prompt combinations without counting other providers", () => {
  const video: ResolvedBatchVideo = {
    url: "https://youtu.be/abcdefghijk",
    libraryVideoId: "video-a",
    title: "Vídeo A",
    documents: [
      ...library.videos[0].documents,
      {
        filename: "custom.md",
        provider: "nanogpt",
        model: "model-b",
        promptId: "prompt-a--custom-123456abcdef",
        promptName: "Prompt A personalizado",
        promptCode: "B"
      },
      {
        filename: "other-provider.md",
        provider: "openai",
        model: "model-c",
        promptId: "prompt-a",
        promptName: "Prompt A",
        promptCode: "A"
      }
    ]
  };
  const preview = buildBatchPreview(
    [video],
    ["model-a", "model-b", "model-c"],
    [{ id: "prompt-a", name: "Prompt A" }]
  );

  assert.equal(preview.totalCombinations, 3);
  assert.equal(preview.existingCombinations, 2);
  assert.equal(preview.newCombinations, 1);
  assert.deepEqual(preview.conflicts.map((conflict) => conflict.modelId), ["model-a", "model-b"]);
});

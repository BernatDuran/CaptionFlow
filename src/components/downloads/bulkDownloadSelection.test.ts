import assert from "node:assert/strict";
import test from "node:test";
import type { BulkDownloadVideo } from "../../api/types";
import {
  emptyBulkDownloadSelection,
  isSelectionConsistent,
  selectEverything,
  setDocumentSelected,
  setVideoSelected
} from "./bulkDownloadSelection";

const videos: BulkDownloadVideo[] = [
  {
    id: "video-1",
    position: 1,
    title: "Vídeo 1",
    documents: [
      { filename: "one.md", model: "Model A", promptId: "prompt-a", promptName: "Prompt A", promptCode: "A" },
      { filename: "two.md", model: "Model B", promptId: "prompt-a", promptName: "Prompt A", promptCode: "A" }
    ]
  },
  { id: "video-2", position: 2, title: "Vídeo 2", documents: [] }
];

test("a child cannot be selected until its parent video is selected", () => {
  const empty = emptyBulkDownloadSelection();
  const invalidAttempt = setDocumentSelected(empty, videos[0], "one.md", true);
  assert.equal(invalidAttempt.documentFilenames.size, 0);

  const parentSelected = setVideoSelected(empty, videos[0], true);
  const childDeselected = setDocumentSelected(parentSelected, videos[0], "one.md", false);
  const childSelected = setDocumentSelected(childDeselected, videos[0], "one.md", true);
  assert.equal(childSelected.documentFilenames.has("one.md"), true);
  assert.equal(isSelectionConsistent(childSelected, videos), true);
});

test("selecting a video automatically selects all of its documents", () => {
  const selection = setVideoSelected(emptyBulkDownloadSelection(), videos[0], true);
  assert.equal(selection.videoIds.has("video-1"), true);
  assert.equal(selection.documentFilenames.has("one.md"), true);
  assert.equal(selection.documentFilenames.has("two.md"), true);
  assert.equal(selection.documentFilenames.size, 2);
  assert.equal(isSelectionConsistent(selection, videos), true);
});

test("deselecting a video always clears all of its selected children", () => {
  const everything = selectEverything(videos);
  const next = setVideoSelected(everything, videos[0], false);
  assert.equal(next.videoIds.has("video-1"), false);
  assert.equal(next.documentFilenames.has("one.md"), false);
  assert.equal(next.documentFilenames.has("two.md"), false);
  assert.equal(next.videoIds.has("video-2"), true);
  assert.equal(isSelectionConsistent(next, videos), true);
});

test("select all includes videos with zero documents and every available child", () => {
  const selection = selectEverything(videos);
  assert.equal(selection.videoIds.size, 2);
  assert.equal(selection.documentFilenames.size, 2);
  assert.equal(isSelectionConsistent(selection, videos), true);
});

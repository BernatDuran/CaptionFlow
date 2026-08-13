import assert from "node:assert/strict";
import test from "node:test";
import { parseBatchUrls } from "./BatchProcessingSettings";

test("normalizes batch URL input and removes duplicate YouTube videos", () => {
  const parsed = parseBatchUrls([
    "https://youtu.be/DpP2tq74gf4?feature=share",
    "https://www.youtube.com/watch?v=DpP2tq74gf4",
    "https://youtube.com/shorts/HwYrJTroUGg",
    "https://example.com/not-youtube"
  ].join(","));

  assert.deepEqual(parsed.valid, [
    "https://youtu.be/DpP2tq74gf4?feature=share",
    "https://youtube.com/shorts/HwYrJTroUGg"
  ]);
  assert.equal(parsed.duplicates, 1);
  assert.deepEqual(parsed.invalid, ["https://example.com/not-youtube"]);
});

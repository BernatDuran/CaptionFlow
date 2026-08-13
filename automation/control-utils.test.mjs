import assert from "node:assert/strict";
import test from "node:test";
import { isAllowedControlOrigin, parseVideoUrls } from "./control-utils.mjs";

test("accepts only bounded HTTPS YouTube URLs and removes duplicates", () => {
  assert.deepEqual(
    parseVideoUrls("https://youtu.be/abc, https://youtu.be/abc\nhttps://www.youtube.com/watch?v=def"),
    ["https://youtu.be/abc", "https://www.youtube.com/watch?v=def"]
  );
  assert.throws(() => parseVideoUrls("https://example.com/video"), /YouTube/);
  assert.throws(() => parseVideoUrls(Array.from({ length: 21 }, (_, index) => `https://youtu.be/${index}`)), /máximo/);
});

test("allows only the local control origin", () => {
  assert.equal(isAllowedControlOrigin(undefined, 8791), true);
  assert.equal(isAllowedControlOrigin("http://127.0.0.1:8791", 8791), true);
  assert.equal(isAllowedControlOrigin("http://localhost:8791", 8791), true);
  assert.equal(isAllowedControlOrigin("https://example.com", 8791), false);
  assert.equal(isAllowedControlOrigin("null", 8791), false);
});

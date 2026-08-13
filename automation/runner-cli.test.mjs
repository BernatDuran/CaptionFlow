import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const runnerPath = fileURLToPath(new URL("./captionflow-runner.mjs", import.meta.url));

function run(args) {
  return spawnSync(process.execPath, [runnerPath, ...args], { encoding: "utf8", windowsHide: true });
}

test("refuses to execute a real model without explicit confirmation", () => {
  const result = run(["--direct-videos", "https://youtu.be/example"]);
  assert.notEqual(result.status, 0);
  assert.match(`${result.stdout}${result.stderr}`, /--yes/);
});

test("prints help without connecting to a browser", () => {
  const result = run(["--help"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /--yes/);
});

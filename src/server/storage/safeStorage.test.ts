import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { AppError } from "../types";
import { atomicWriteJson, readJsonFile, updateJsonFile } from "./safeStorage";

test("writes atomically, keeps a backup and serializes concurrent updates", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "captionflow-storage-"));
  const target = path.join(dir, "metadata.json");
  try {
    await atomicWriteJson(target, { count: 0 });
    await Promise.all(Array.from({ length: 20 }, () =>
      updateJsonFile<{ count: number }>(target, "Los metadatos", { count: 0 }, (current) => ({ count: current.count + 1 }))
    ));
    const stored = await readJsonFile<{ count: number }>(target, "Los metadatos");
    assert.equal(stored.state, "found");
    if (stored.state === "found") assert.equal(stored.value.count, 20);
    assert.equal(JSON.parse(await fs.readFile(`${target}.bak`, "utf8")).count, 19);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("distinguishes a missing JSON file from a corrupt one", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "captionflow-storage-"));
  const target = path.join(dir, "metadata.json");
  try {
    assert.deepEqual(await readJsonFile(target, "Los metadatos"), { state: "missing" });
    await fs.writeFile(target, "{not-json", "utf8");
    await assert.rejects(
      () => readJsonFile(target, "Los metadatos"),
      (error: unknown) => error instanceof AppError && error.code === "DATA_CORRUPT"
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import { inflateRawSync } from "node:zlib";
import { createZipBuffer } from "./zipService";

function readLocalEntries(zip: Buffer) {
  const entries = new Map<string, Buffer>();
  let offset = 0;
  while (zip.readUInt32LE(offset) === 0x04034b50) {
    const method = zip.readUInt16LE(offset + 8);
    const compressedSize = zip.readUInt32LE(offset + 18);
    const nameLength = zip.readUInt16LE(offset + 26);
    const extraLength = zip.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const name = zip.subarray(nameStart, nameStart + nameLength).toString("utf8");
    const contentStart = nameStart + nameLength + extraLength;
    const compressed = zip.subarray(contentStart, contentStart + compressedSize);
    entries.set(name, method === 8 ? inflateRawSync(compressed) : compressed);
    offset = contentStart + compressedSize;
  }
  return entries;
}

test("creates a readable UTF-8 ZIP with explicit empty directories", () => {
  const zip = createZipBuffer([
    { name: "output", directory: true },
    { name: "Prompts", directory: true },
    { name: "01-video-Introducción.txt", content: "Transcripción íntegra" },
    { name: "output/01-Modelo-A-Introducción.txt", content: "Output íntegro" }
  ], new Date(2026, 7, 12, 23, 45, 21));
  const entries = readLocalEntries(zip);

  assert.deepEqual([...entries.keys()], [
    "output/",
    "Prompts/",
    "01-video-Introducción.txt",
    "output/01-Modelo-A-Introducción.txt"
  ]);
  assert.equal(entries.get("01-video-Introducción.txt")?.toString("utf8"), "Transcripción íntegra");
  assert.equal(entries.get("output/01-Modelo-A-Introducción.txt")?.toString("utf8"), "Output íntegro");
  assert.equal(zip.subarray(zip.length - 22, zip.length - 18).readUInt32LE(0), 0x06054b50);
});

test("rejects traversal and duplicate paths", () => {
  assert.throws(() => createZipBuffer([{ name: "../escape.txt", content: "x" }]));
  assert.throws(() => createZipBuffer([
    { name: "output/file.txt", content: "one" },
    { name: "OUTPUT/FILE.TXT", content: "two" }
  ]));
});

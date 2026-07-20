import assert from "node:assert/strict";
import test from "node:test";
import { stripCaptions } from "./transcriptService";

test("keeps tagged caption text and only removes adjacent duplicate cues", () => {
  const transcript = stripCaptions(`WEBVTT

00:00:00.000 --> 00:00:01.000
<c.colorE5E5E5>Hola mundo</c>
Hola mundo

00:00:02.000 --> 00:00:03.000
Otra frase

00:00:04.000 --> 00:00:05.000
Hola mundo`);

  assert.equal(transcript, "Hola mundo\nOtra frase\nHola mundo");
});

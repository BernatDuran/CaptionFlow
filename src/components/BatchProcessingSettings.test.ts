import assert from "node:assert/strict";
import test from "node:test";
import type { Batch } from "../api/types";
import { getBatchCompletionSummary } from "./AppDialogs";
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

function terminalBatch(status: Batch["status"], counts: Partial<Batch["counts"]>): Batch {
  return {
    status,
    counts: { videos: 1, videosReady: 1, total: 5, completed: 5, running: 0, queued: 0, failed: 0, cancelled: 0, ...counts }
  } as Batch;
}

test("summarizes successful, partial and cancelled batches without hiding document errors", () => {
  assert.deepEqual(getBatchCompletionSummary(terminalBatch("completed", {})), {
    title: "Lote completado",
    tone: "success",
    message: "Todo listo: se han completado correctamente los 5 documentos, sin incidencias."
  });
  assert.match(
    getBatchCompletionSummary(terminalBatch("partial", { completed: 3, failed: 2 })).message,
    /3 de 5 documentos completados y 2 con error/
  );
  assert.match(
    getBatchCompletionSummary(terminalBatch("cancelled", { completed: 2, cancelled: 3 })).message,
    /2 de 5 documentos completados y 3 cancelados/
  );
  assert.deepEqual(
    getBatchCompletionSummary(terminalBatch("completed", { completed: 0, skipped: 5 })),
    {
      title: "No había documentos nuevos",
      tone: "success",
      message: "No se ha reprocesado ningún documento: las 5 combinaciones seleccionadas ya existían."
    }
  );
});

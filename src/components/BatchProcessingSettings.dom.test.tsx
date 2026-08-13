import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import type { Batch } from "../api/types";
import { BatchCompletionDialog } from "./AppDialogs";
import { BatchProcessingSettings } from "./BatchProcessingSettings";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost" });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Node: dom.window.Node,
  MutationObserver: dom.window.MutationObserver,
  getComputedStyle: dom.window.getComputedStyle,
  requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(callback, 0)
});
Object.defineProperty(globalThis, "navigator", { configurable: true, value: dom.window.navigator });
Object.defineProperty(dom.window, "requestAnimationFrame", {
  configurable: true,
  value: (callback: FrameRequestCallback) => setTimeout(callback, 0)
});

const { cleanup, fireEvent, render, screen, waitFor } = await import("@testing-library/react");

test.afterEach(() => cleanup());

test("renders an active batch monitor with per-video task progress", async () => {
  const originalFetch = globalThis.fetch;
  const timestamp = "2026-08-13T12:00:00.000Z";
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url === "/api/prompts") {
      return Response.json({ prompts: [{ id: "prompt-a", name: "Resumen ejecutivo", description: "", outputFilenamePrefix: "resumen", temperature: 0.2, content: "Resume" }] });
    }
    if (url === "/api/batches/subscription") {
      return Response.json({ available: true, active: true, daily: { remaining: 42 } });
    }
    if (url === "/api/batches/current") {
      return Response.json({
        processingMode: { mode: "batch", manualJobs: 0, batchId: "batch-1" },
        batch: {
          id: "batch-1",
          status: "running",
          concurrencyMode: "automatic",
          maxConcurrentAnalyses: 4,
          continueOnError: true,
          reuseExistingResults: false,
          videos: [{
            id: "video-1",
            position: 1,
            url: "https://youtu.be/DpP2tq74gf4",
            title: "Vídeo de prueba",
            status: "ready",
            step: "Transcripción local obtenida",
            transcriptWords: 1_200,
            transcriptCharacters: 6_000
          }],
          tasks: [
            { id: "task-1", videoId: "video-1", modelId: "model-a", modelLabel: "Modelo A", modelContextTokens: 128_000, promptId: "prompt-a", promptName: "Resumen ejecutivo", status: "completed", step: "Completado", attempts: 1, createdAt: timestamp, updatedAt: timestamp },
            { id: "task-2", videoId: "video-1", modelId: "model-b", modelLabel: "Modelo B", modelContextTokens: 128_000, promptId: "prompt-a", promptName: "Resumen ejecutivo", status: "running", step: "Generando documento", attempts: 1, createdAt: timestamp, updatedAt: timestamp }
          ],
          counts: { videos: 1, videosReady: 1, total: 2, completed: 1, running: 1, queued: 0, failed: 0, cancelled: 0 },
          createdAt: timestamp,
          startedAt: timestamp,
          updatedAt: timestamp
        }
      });
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  try {
    render(
      <BatchProcessingSettings
        models={[{ id: "model-a", label: "Modelo A", contextTokens: 128_000 }]}
        favoriteModels={[{ provider: "nanogpt", modelId: "model-a" }]}
        selectedModel="model-a"
        isLoadingModels={false}
      />
    );

    await waitFor(() => assert.ok(screen.getByRole("heading", { name: "1 completados de 2" })));
    assert.ok(screen.getByRole("button", { name: "Pausar" }));
    assert.ok(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => assert.ok(screen.getByText("Modelo A")));
    assert.ok(screen.getByText("Modelo B"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("announces a finished batch with its exact document state", () => {
  const batch = {
    id: "batch-finished",
    status: "partial",
    counts: { videos: 2, videosReady: 2, total: 10, completed: 8, running: 0, queued: 0, failed: 2, cancelled: 0 }
  } as Batch;

  render(<BatchCompletionDialog batch={batch} onClose={() => undefined} onViewDetails={() => undefined} />);

  assert.ok(screen.getByRole("dialog", { name: "Lote terminado con incidencias" }));
  assert.match(screen.getByText(/Proceso terminado/).textContent || "", /8 de 10 documentos completados y 2 con error/);
  assert.ok(screen.getByText("8", { selector: "strong" }));
  assert.ok(screen.getByText("2", { selector: "strong" }));
  assert.ok(screen.getByRole("button", { name: "Ver detalles" }));
});

test("selects the available NanoGPT favorites by default", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url === "/api/prompts") {
      return Response.json({ prompts: [{ id: "prompt-a", name: "Prompt A", description: "", outputFilenamePrefix: "prompt", temperature: 0.2, content: "Prompt" }] });
    }
    if (url === "/api/batches/subscription") {
      return Response.json({ available: true, active: true, daily: { remaining: 200 } });
    }
    if (url === "/api/batches/current") {
      return Response.json({ processingMode: { mode: "idle", manualJobs: 0 }, batch: null });
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  try {
    render(
      <BatchProcessingSettings
        models={[
          { id: "model-a", label: "Modelo A", contextTokens: 128_000 },
          { id: "model-b", label: "Modelo B", contextTokens: 128_000 },
          { id: "model-c", label: "Modelo C", contextTokens: 128_000 }
        ]}
        favoriteModels={[
          { provider: "nanogpt", modelId: "model-a" },
          { provider: "nanogpt", modelId: "model-b" },
          { provider: "google", modelId: "model-c" },
          { provider: "nanogpt", modelId: "model-no-disponible" }
        ]}
        selectedModel="model-c"
        isLoadingModels={false}
      />
    );

    const modelA = await screen.findByRole("checkbox", { name: /Modelo A/ });
    const modelB = screen.getByRole("checkbox", { name: /Modelo B/ });
    assert.equal((modelA as HTMLInputElement).checked, true);
    assert.equal((modelB as HTMLInputElement).checked, true);

    fireEvent.click(screen.getByRole("button", { name: "Sólo favoritos" }));
    const modelC = screen.getByRole("checkbox", { name: /Modelo C/ });
    assert.equal((modelC as HTMLInputElement).checked, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("allows exactly 200 queued processes and disables larger selections", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url === "/api/prompts") {
      return Response.json({ prompts: [
        { id: "prompt-a", name: "Prompt A", description: "", outputFilenamePrefix: "prompt-a", temperature: 0.2, content: "Prompt A" },
        { id: "prompt-b", name: "Prompt B", description: "", outputFilenamePrefix: "prompt-b", temperature: 0.2, content: "Prompt B" }
      ] });
    }
    if (url === "/api/batches/subscription") {
      return Response.json({ available: true, active: true, daily: { remaining: 200 } });
    }
    if (url === "/api/batches/current") {
      return Response.json({ processingMode: { mode: "idle", manualJobs: 0 }, batch: null });
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  const models = Array.from({ length: 10 }, (_, index) => ({
    id: `model-${index}`,
    label: `Modelo ${index}`,
    contextTokens: 128_000
  }));
  try {
    render(
      <BatchProcessingSettings
        models={models}
        favoriteModels={models.map((model) => ({ provider: "nanogpt" as const, modelId: model.id }))}
        selectedModel={models[0].id}
        isLoadingModels={false}
      />
    );

    const urls = Array.from({ length: 20 }, (_, index) => `https://youtu.be/video${String(index).padStart(6, "0")}`).join("\n");
    const textarea = await screen.findByRole("textbox", { name: "URLs de YouTube para el lote" });
    fireEvent.change(textarea, { target: { value: urls } });

    await waitFor(() => assert.ok(screen.getByText("200 de 200 procesos máximos en cola")));
    assert.equal((screen.getByRole("button", { name: "Revisar e iniciar" }) as HTMLButtonElement).disabled, false);

    fireEvent.click(screen.getByRole("button", { name: "Seleccionar todos" }));
    await waitFor(() => assert.ok(screen.getByText("400 de 200 procesos máximos en cola")));
    assert.equal((screen.getByRole("button", { name: "Revisar e iniciar" }) as HTMLButtonElement).disabled, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("selects stored videos and offers reprocess, skip or cancel for existing combinations", async () => {
  const originalFetch = globalThis.fetch;
  let createdPayload: Record<string, unknown> | undefined;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === "/api/prompts") {
      return Response.json({ prompts: [{ id: "prompt-a", name: "Prompt A", description: "", outputFilenamePrefix: "prompt-a", temperature: 0.2, content: "Prompt A" }] });
    }
    if (url === "/api/batches/subscription") {
      return Response.json({ available: true, active: true, daily: { remaining: 200 } });
    }
    if (url === "/api/batches/current") {
      return Response.json({ processingMode: { mode: "idle", manualJobs: 0 }, batch: null });
    }
    if (url === "/api/batches/library") {
      return Response.json({
        generatedAt: "2026-08-14T10:00:00.000Z",
        videos: [{
          id: "video-library-a",
          position: 1,
          title: "Vídeo guardado",
          videoUrl: "https://youtu.be/abcdefghijk",
          channelName: "Canal local",
          durationSeconds: 600,
          processedAt: "2026-08-13T10:00:00.000Z",
          documents: [{ filename: "stored.md", provider: "nanogpt", model: "model-a", promptId: "prompt-a", promptName: "Prompt A", promptCode: "A" }]
        }]
      });
    }
    if (url === "/api/batches/preview") {
      return Response.json({
        totalCombinations: 1,
        existingCombinations: 1,
        newCombinations: 0,
        conflicts: [{ videoId: "video-library-a", videoTitle: "Vídeo guardado", modelId: "model-a", promptId: "prompt-a", promptName: "Prompt A", existingDocuments: 1 }]
      });
    }
    if (url === "/api/batches") {
      createdPayload = JSON.parse(String(init?.body || "{}"));
      return Response.json({
        id: "batch-skipped",
        status: "completed",
        source: "library",
        existingResultPolicy: "skip",
        concurrencyMode: "automatic",
        maxConcurrentAnalyses: 4,
        continueOnError: true,
        reuseExistingResults: false,
        videos: [],
        tasks: [],
        counts: { videos: 1, videosReady: 1, total: 1, completed: 0, running: 0, queued: 0, failed: 0, cancelled: 0, skipped: 1 },
        createdAt: "2026-08-14T10:00:00.000Z",
        startedAt: "2026-08-14T10:00:00.000Z",
        updatedAt: "2026-08-14T10:00:00.000Z",
        completedAt: "2026-08-14T10:00:00.000Z"
      });
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  try {
    render(
      <BatchProcessingSettings
        models={[{ id: "model-a", label: "Modelo A", contextTokens: 128_000 }]}
        favoriteModels={[{ provider: "nanogpt", modelId: "model-a" }]}
        selectedModel="model-a"
        isLoadingModels={false}
      />
    );

    fireEvent.click(await screen.findByRole("radio", { name: /Vídeos ya procesados/ }));
    const storedVideo = await screen.findByRole("checkbox", { name: /Vídeo guardado/ });
    fireEvent.click(storedVideo);
    fireEvent.click(screen.getByRole("button", { name: "Revisar e iniciar" }));

    const conflictDialog = await screen.findByRole("dialog", { name: "Combinaciones ya procesadas" });
    assert.match(conflictDialog.textContent || "", /1 de 1/);
    assert.ok(screen.getByRole("button", { name: "Reprocesar igualmente" }));
    assert.ok(screen.getByRole("button", { name: "Omitir existentes" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    assert.equal((storedVideo as HTMLInputElement).checked, true);

    fireEvent.click(screen.getByRole("button", { name: "Revisar e iniciar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Omitir existentes" }));
    await waitFor(() => assert.equal(createdPayload?.existingResultPolicy, "skip"));
    assert.equal(createdPayload?.source, "library");
    assert.deepEqual(createdPayload?.libraryVideoIds, ["video-library-a"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

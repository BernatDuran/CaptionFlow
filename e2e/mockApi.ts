import type { Page, Route } from "@playwright/test";
import type { AnalyticsDashboardConfig } from "../src/shared/analytics";
import type { Settings } from "../src/api/types";

export type MockApiState = {
  processMode?: "complete" | "running" | "interrupted" | "unknownLimits";
  batchCompletion?: "completed" | "partial" | "cancelled";
  configurationLockedMode?: "manual" | "batch";
  batchModePolls: number;
  processPolls: number;
  processAllowsUnknownLimits: boolean;
  retried: boolean;
  cancelled: boolean;
  diagramPolls: number;
  analyticsRecordCount?: 1 | 2;
  batchCreatedPayload?: Record<string, unknown>;
};

const result = {
  markdown: "# Documento de prueba\n\nContenido generado correctamente.",
  filename: "documento-prueba.md",
  downloadUrl: "/api/download/documento-prueba.md",
  pdfUrl: "/api/pdf/documento-prueba.md",
  metadata: {
    provider: "openai",
    model: "gpt-4.1-mini",
    prompt: "Resumen",
    title: "Video de prueba",
    videoUrl: "https://www.youtube.com/watch?v=abcdefghijk",
    channelName: "Canal local",
    durationSeconds: 600,
    durationText: "10:00",
    transcriptLanguage: "es",
    transcriptWords: 1200,
    outputWords: 240,
    transcriptRef: "by-video/abcdefghijk.es.official.txt",
    transcriptSource: "official",
    processedAt: "2026-07-19T10:00:00.000Z"
  }
};

const historyItem = {
  filename: result.filename,
  downloadUrl: result.downloadUrl,
  pdfUrl: result.pdfUrl,
  hasDiagram: false,
  title: "Resumen",
  videoTitle: "Video de prueba",
  videoUrl: result.metadata.videoUrl,
  channelName: "Canal local",
  provider: "openai",
  model: "gpt-4.1-mini",
  promptName: "Resumen",
  transcriptWords: 1200,
  outputWords: 240,
  durationSeconds: 600,
  durationText: "10:00",
  transcriptLanguage: "es",
  transcriptSource: "official",
  processedAt: "2026-07-19T10:00:00.000Z",
  createdAt: "2026-07-19T10:00:00.000Z",
  size: 2048
};

const bulkDownloadLibrary = {
  generatedAt: "2026-07-20T10:00:00.000Z",
  videos: [
    {
      id: "video-abcdefghijk",
      position: 1,
      title: "Video de prueba",
      videoUrl: result.metadata.videoUrl,
      channelName: "Canal local",
      durationSeconds: 600,
      transcriptLanguage: "es",
      processedAt: "2026-07-19T10:00:00.000Z",
      documents: [
        {
          filename: "documento-prueba.md",
          provider: "openai",
          model: "gpt-4.1-mini",
          promptId: "summary",
          promptName: "Resumen",
          promptCode: "A",
          processedAt: "2026-07-19T10:00:00.000Z"
        },
        {
          filename: "documento-segundo.md",
          provider: "google",
          model: "gemini-2.0-flash",
          promptId: "technical",
          promptName: "Análisis técnico",
          promptCode: "B",
          processedAt: "2026-07-19T09:00:00.000Z"
        }
      ]
    },
    {
      id: "video-empty",
      position: 2,
      title: "Video sin documentos",
      channelName: "Canal remoto",
      processedAt: "2026-06-19T10:00:00.000Z",
      documents: []
    }
  ]
};

const batchProcessingLibrary = {
  generatedAt: "2026-07-20T10:00:00.000Z",
  videos: [
    {
      ...bulkDownloadLibrary.videos[0],
      documents: [
        {
          filename: "documento-nanogpt.md",
          provider: "nanogpt",
          model: "qwen/qwen3.5-397b-a17b",
          promptId: "summary",
          promptName: "Resumen",
          promptCode: "A",
          processedAt: "2026-07-19T11:00:00.000Z"
        }
      ]
    }
  ]
};

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

export async function installMockApi(page: Page, input: Partial<MockApiState> = {}) {
  const state: MockApiState = {
    processMode: "complete",
    batchModePolls: 0,
    processPolls: 0,
    processAllowsUnknownLimits: false,
    retried: false,
    cancelled: false,
    diagramPolls: 0,
    analyticsRecordCount: 2,
    ...input
  };
  let dashboards: AnalyticsDashboardConfig[] = [];
  let settings: Settings = {
    activeProvider: input.batchCompletion || input.configurationLockedMode === "batch" ? "nanogpt" : "openai",
    selectedModels: {
      openai: "gpt-4.1-mini",
      google: "gemini-2.0-flash",
      nanogpt: "qwen/qwen3.5-397b-a17b"
    },
    favoriteModels: [
      { provider: "openai", modelId: "gpt-4.1-mini" },
      { provider: "google", modelId: "gemini-2.0-flash" }
    ],
    minimumModelContextTokens: 4000,
    analyticsEnabled: true
  };
  const providers = [
    { id: "openai", name: "OpenAI", configured: true },
    { id: "google", name: "Google Gemini", configured: true },
    { id: "nanogpt", name: "Nano-GPT", configured: true }
  ];
  const modelsByProvider = {
    openai: [{ id: "gpt-4.1-mini", label: "GPT-4.1 mini", limits: { maxInputTokens: 100000 } }],
    google: [{ id: "gemini-2.0-flash", label: "Gemini 2.0 Flash", limits: { maxInputTokens: 1000000 } }],
    nanogpt: [{ id: "qwen/qwen3.5-397b-a17b", label: "Qwen 3.5", limits: { maxInputTokens: 32000 } }]
  };

  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const pathname = url.pathname;

    if (pathname === "/api/prompts") {
      return json(route, { prompts: [{ id: "summary", name: "Resumen", description: "Resumen", outputFilenamePrefix: "resumen", temperature: 0.2, content: "Resume" }] });
    }
    if (pathname === "/api/processing-mode") {
      state.batchModePolls += 1;
      if (state.configurationLockedMode === "manual") {
        return json(route, { mode: "manual", manualJobs: 1 });
      }
      if (state.configurationLockedMode === "batch") {
        return json(route, { mode: "batch", manualJobs: 0, batchId: "batch-active" });
      }
      if (state.batchCompletion && state.batchModePolls <= 2) {
        return json(route, { mode: "batch", manualJobs: 0, batchId: "batch-finished" });
      }
      return json(route, { mode: "idle", manualJobs: 0 });
    }
    if (pathname === "/api/batches/current") {
      if (state.configurationLockedMode === "batch") {
        return json(route, {
          processingMode: { mode: "batch", manualJobs: 0, batchId: "batch-active" },
          batch: {
            id: "batch-active",
            status: "running",
            concurrencyMode: "automatic",
            maxConcurrentAnalyses: 4,
            continueOnError: true,
            reuseExistingResults: false,
            videos: [{
              id: "batch-video-active",
              position: 1,
              url: result.metadata.videoUrl,
              title: result.metadata.title,
              status: "processing",
              step: "Generando documentos",
              transcriptWords: result.metadata.transcriptWords,
              transcriptCharacters: 6_000
            }],
            tasks: [{
              id: "batch-task-active",
              videoId: "batch-video-active",
              modelId: "qwen/qwen3.5-397b-a17b",
              modelLabel: "Qwen 3.5",
              modelContextTokens: 32_000,
              promptId: "summary",
              promptName: "Resumen",
              status: "running",
              step: "Generando documento",
              attempts: 1,
              createdAt: "2026-08-13T10:00:00.000Z",
              updatedAt: "2026-08-13T10:01:00.000Z"
            }],
            counts: { videos: 1, videosReady: 1, total: 1, completed: 0, running: 1, queued: 0, failed: 0, cancelled: 0, skipped: 0 },
            createdAt: "2026-08-13T10:00:00.000Z",
            startedAt: "2026-08-13T10:00:00.000Z",
            updatedAt: "2026-08-13T10:01:00.000Z"
          }
        });
      }
      if (!state.batchCompletion && !state.batchCreatedPayload) {
        return json(route, {
          processingMode: { mode: "idle", manualJobs: 0 },
          batch: null
        });
      }
      const status = state.batchCompletion || "completed";
      const failed = status === "partial" ? 2 : 0;
      const cancelled = status === "cancelled" ? 3 : 0;
      const completed = 10 - failed - cancelled;
      return json(route, {
        processingMode: { mode: "idle", manualJobs: 0 },
        batch: {
          id: "batch-finished",
          status,
          concurrencyMode: "automatic",
          maxConcurrentAnalyses: 4,
          continueOnError: true,
          reuseExistingResults: false,
          videos: [],
          tasks: [],
          counts: state.batchCreatedPayload
            ? { videos: 1, videosReady: 1, total: 1, completed: 0, running: 0, queued: 0, failed: 0, cancelled: 0, skipped: 1 }
            : { videos: 2, videosReady: 2, total: 10, completed, running: 0, queued: 0, failed, cancelled, skipped: 0 },
          createdAt: "2026-08-13T10:00:00.000Z",
          startedAt: "2026-08-13T10:00:00.000Z",
          updatedAt: "2026-08-13T10:10:00.000Z",
          completedAt: "2026-08-13T10:10:00.000Z"
        }
      });
    }
    if (pathname === "/api/batches/subscription") {
      return json(route, { available: true, active: true, daily: { remaining: 950 } });
    }
    if (pathname === "/api/batches/library") {
      return json(route, batchProcessingLibrary);
    }
    if (pathname === "/api/batches/preview" && method === "POST") {
      return json(route, {
        totalCombinations: 1,
        existingCombinations: 1,
        newCombinations: 0,
        conflicts: [{
          videoId: "video-abcdefghijk",
          videoTitle: "Video de prueba",
          modelId: "qwen/qwen3.5-397b-a17b",
          promptId: "summary",
          promptName: "Resumen",
          existingDocuments: 1,
          latestProcessedAt: "2026-07-19T11:00:00.000Z"
        }]
      });
    }
    if (pathname === "/api/batches" && method === "POST") {
      state.batchCreatedPayload = JSON.parse(request.postData() || "{}") as Record<string, unknown>;
      return json(route, {
        id: "batch-library-skip",
        status: "completed",
        concurrencyMode: "automatic",
        maxConcurrentAnalyses: 4,
        continueOnError: true,
        reuseExistingResults: false,
        source: "library",
        existingResultPolicy: "skip",
        videos: [{
          id: "batch-video-1",
          libraryVideoId: "video-abcdefghijk",
          position: 1,
          url: result.metadata.videoUrl,
          status: "ready",
          step: "Transcripción histórica disponible",
          title: "Video de prueba"
        }],
        tasks: [{
          id: "batch-task-1",
          videoId: "batch-video-1",
          modelId: "qwen/qwen3.5-397b-a17b",
          modelLabel: "Qwen 3.5",
          modelContextTokens: 32000,
          promptId: "summary",
          promptName: "Resumen",
          status: "skipped",
          step: "Omitido: la combinación ya existe",
          attempts: 0,
          createdAt: "2026-08-13T10:00:00.000Z",
          updatedAt: "2026-08-13T10:00:00.000Z"
        }],
        counts: { videos: 1, videosReady: 1, total: 1, completed: 0, running: 0, queued: 0, failed: 0, cancelled: 0, skipped: 1 },
        createdAt: "2026-08-13T10:00:00.000Z",
        startedAt: "2026-08-13T10:00:00.000Z",
        updatedAt: "2026-08-13T10:00:00.000Z",
        completedAt: "2026-08-13T10:00:00.000Z"
      }, 201);
    }
    if (pathname === "/api/diagram-prompts") {
      return json(route, { prompts: [{ id: "flowchart", name: "Flujo", description: "Flujo principal", diagramType: "flowchart", temperature: 0.2 }] });
    }
    if (pathname === "/api/providers") {
      return json(route, { providers, ...settings });
    }
    if (pathname === "/api/models") {
      const provider = url.searchParams.get("provider") as keyof typeof modelsByProvider;
      return json(route, { models: modelsByProvider[provider] || [] });
    }
    if (pathname === "/api/favorite-models") {
      const favorites = (settings.favoriteModels || []).map((favorite) => {
        const provider = providers.find((item) => item.id === favorite.provider);
        const model = modelsByProvider[favorite.provider].find((item) => item.id === favorite.modelId);
        return {
          ...favorite,
          providerName: provider?.name || favorite.provider,
          modelLabel: model?.label || favorite.modelId,
          configured: Boolean(provider?.configured),
          available: Boolean(model),
          meetsMinimumContext: !model?.limits.maxInputTokens || model.limits.maxInputTokens >= (settings.minimumModelContextTokens || 0),
          maxInputTokens: model?.limits.maxInputTokens ?? null
        };
      });
      return json(route, { favorites });
    }
    if (pathname === "/api/settings/favorites" && method === "PUT") {
      const body = JSON.parse(request.postData() || "{}") as Pick<Settings, "favoriteModels">;
      settings = { ...settings, favoriteModels: body.favoriteModels || [] };
      return json(route, { favoriteModels: settings.favoriteModels });
    }
    if (pathname === "/api/settings/active-model" && method === "PUT") {
      const body = JSON.parse(request.postData() || "{}") as { provider: Settings["activeProvider"]; modelId: string };
      settings = {
        ...settings,
        activeProvider: body.provider,
        selectedModels: { ...settings.selectedModels, [body.provider]: body.modelId }
      };
      return json(route, settings);
    }
    if (pathname === "/api/settings") {
      if (method === "POST") {
        settings = JSON.parse(request.postData() || "{}") as Settings;
      }
      return json(route, settings);
    }
    if (pathname === "/api/analytics/settings") {
      return json(route, { analyticsEnabled: true, dashboards });
    }
    if (pathname === "/api/analytics/dashboards" && method === "POST") {
      const body = JSON.parse(request.postData() || "{}") as Pick<AnalyticsDashboardConfig, "id" | "name" | "charts">;
      const now = "2026-07-20T10:00:00.000Z";
      const dashboard: AnalyticsDashboardConfig = {
        id: body.id || "dashboard-principal",
        name: body.name,
        charts: body.charts,
        createdAt: now,
        updatedAt: now
      };
      const index = dashboards.findIndex((item) => item.id === dashboard.id);
      dashboards = index < 0 ? [...dashboards, dashboard] : dashboards.map((item, itemIndex) => itemIndex === index ? dashboard : item);
      return json(route, { dashboard }, 201);
    }
    if (pathname.startsWith("/api/analytics/dashboards/") && method === "PUT") {
      const id = decodeURIComponent(pathname.split("/").pop() || "");
      const body = JSON.parse(request.postData() || "{}") as Pick<AnalyticsDashboardConfig, "name" | "charts">;
      const existing = dashboards.find((item) => item.id === id);
      if (!existing) return json(route, { error: { code: "NOT_FOUND", message: "Dashboard no encontrado." } }, 404);
      const dashboard = { ...existing, ...body, updatedAt: "2026-07-20T10:01:00.000Z" };
      dashboards = dashboards.map((item) => item.id === id ? dashboard : item);
      return json(route, { dashboard });
    }
    if (pathname === "/api/history") {
      return json(route, {
        items: [historyItem],
        pagination: { page: 1, pageSize: 10, totalPages: 1, totalGroups: 1, totalItems: 1 },
        summary: { uniqueChannels: 1 },
        facets: { channels: [{ value: "Canal local", count: 1 }], models: [{ value: "gpt-4.1-mini", count: 1 }], months: [{ value: "2026-07", count: 1 }] }
      });
    }
    if (pathname === "/api/bulk-download/library") {
      return json(route, bulkDownloadLibrary);
    }
    if (pathname === "/api/bulk-download/archive" && method === "POST") {
      return route.fulfill({
        status: 200,
        contentType: "application/zip",
        headers: { "content-disposition": "attachment; filename=\"CaptionFlow_Zip_260720_120000.zip\"" },
        body: Buffer.from("PK\u0005\u0006".padEnd(22, "\u0000"), "binary")
      });
    }
    if (pathname === "/api/analytics/dataset") {
      return json(route, {
        generatedAt: "2026-07-19T10:00:00.000Z",
        records: [{
          filename: result.filename, title: "Resumen", videoTitle: "Video de prueba", videoUrl: result.metadata.videoUrl,
          channelName: "Canal local", provider: "openai", model: "gpt-4.1-mini", promptName: "Resumen", artifactType: "all",
          hasDiagram: false, diagramCount: 0, diagramKinds: [], processedAt: "2026-07-19T10:00:00.000Z", month: "2026-07",
          transcriptLanguage: "es", transcriptSource: "official", totalTokens: 2400, inputTokens: 2000, outputTokens: 400,
          processingDurationMs: 8000, videoDurationSeconds: 600, transcriptWords: 1200, outputWords: 240, documentCount: 1,
          tokensPerVideoMinute: 240, tokensPerInputWord: 2, tokensPerOutputWord: 10, processingSecondsPerVideoMinute: 0.8,
          outputWordsPerInputWord: 0.2, unavailableUsageRuns: 0
        }, ...(state.analyticsRecordCount === 2 ? [{
          filename: "documento-segundo.md", title: "Guia", videoTitle: "Segundo video", videoUrl: "https://www.youtube.com/watch?v=lmnopqrstuv",
          channelName: "Canal remoto", provider: "openai", model: "gpt-4.1-mini", promptName: "Resumen", artifactType: "all",
          hasDiagram: true, diagramCount: 1, diagramKinds: ["flowchart"], processedAt: "2026-06-19T10:00:00.000Z", month: "2026-06",
          transcriptLanguage: "es", transcriptSource: "official", totalTokens: 1800, inputTokens: 1500, outputTokens: 300,
          processingDurationMs: 6000, videoDurationSeconds: 480, transcriptWords: 900, outputWords: 180, documentCount: 1,
          tokensPerVideoMinute: 225, tokensPerInputWord: 2, tokensPerOutputWord: 10, processingSecondsPerVideoMinute: 0.75,
          outputWordsPerInputWord: 0.2, unavailableUsageRuns: 0
        }] : [])]
      });
    }
    if (pathname === "/api/process" && method === "POST") {
      const body = JSON.parse(request.postData() || "{}") as { allowUnknownLimits?: boolean };
      state.processAllowsUnknownLimits = Boolean(body.allowUnknownLimits);
      return json(route, { jobId: "job-process", status: "queued", step: "En cola" }, 202);
    }
    if (pathname === "/api/process/job-process/retry" && method === "POST") {
      state.retried = true;
      return json(route, { id: "job-process", status: "queued", step: "En cola para reintento" }, 202);
    }
    if (pathname === "/api/process/job-process" && method === "DELETE") {
      state.cancelled = true;
      return json(route, { id: "job-process", status: "cancelled", step: "Cancelado" });
    }
    if (pathname === "/api/process/job-process") {
      state.processPolls += 1;
      if (state.processMode === "interrupted" && !state.retried) {
        return json(route, { id: "job-process", status: "interrupted", step: "Proceso interrumpido", canRetry: true, error: { code: "PROCESS_INTERRUPTED", message: "El servidor se reinicio durante el proceso." } });
      }
      if (state.processMode === "running" && !state.cancelled) {
        return json(route, { id: "job-process", status: "running", step: "Enviando a IA (5/6)" });
      }
      if (state.processMode === "unknownLimits" && !state.processAllowsUnknownLimits) {
        return json(route, {
          id: "job-process",
          status: "error",
          step: "Error",
          canRetry: true,
          error: {
            code: "UNKNOWN_LIMITS",
            message: "El modelo seleccionado no tiene limites de contexto registrados."
          }
        });
      }
      return json(route, { id: "job-process", status: state.cancelled ? "cancelled" : "completed", step: state.cancelled ? "Cancelado" : "Completado", result: state.cancelled ? undefined : result });
    }
    if (pathname === "/api/results/documento-prueba.md") return json(route, result);
    if (pathname === "/api/diagram" && method === "POST") return json(route, { jobId: "job-diagram", status: "queued", step: "En cola" }, 202);
    if (pathname === "/api/diagram-jobs/job-diagram") {
      state.diagramPolls += 1;
      return json(route, { id: "job-diagram", status: "completed", step: "Completado", result: { mermaid: "flowchart TD\n  A[Inicio] --> B[Fin]" } });
    }

    return json(route, { error: { code: "MOCK_NOT_FOUND", message: `Ruta no simulada: ${method} ${pathname}` } }, 404);
  });

  return state;
}

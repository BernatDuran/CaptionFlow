import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import path from "node:path";
import fs from "node:fs/promises";
import { PROVIDERS } from "./config/modelCatalog";
import { listModels } from "./config/modelService";
import {
  deleteDiagramForResult,
  deleteResultRecord,
  deleteVideoRecords,
  getDownloadPath,
  listResultHistory,
  readDiagramForResult,
  readResultFile,
  readTranscriptMetadataForResult,
  readResultMetadata,
  readTranscriptTextForResult,
  sanitizeFilename
} from "./files/fileService";
import { markdownToPdfBuffer } from "./files/pdfService";
import { listDiagramPrompts, listPrompts, savePrompt, deletePrompt } from "./prompts/promptService";
import { cancelProcessJob, getProcessJob, getProcessJobByClientRequestId, retryProcessJob, startProcessJob } from "./processing/jobService";
import { cancelDiagramJob, getDiagramJob, getDiagramJobByClientRequestId, retryDiagramJob, startDiagramJob } from "./processing/diagramJobService";
import { AppError, type LocalSettings, type ProviderId } from "./types";
import { getApiKey, getRootDir, readLocalSettings, reloadEnvironment, writeLocalSettings } from "./config/configService";
import { activateFavoriteModel, resolveFavoriteModels, saveFavoriteModels } from "./config/favoriteModelService";
import {
  createAnalyticsDashboard,
  listAnalyticsDataset,
  readAnalyticsDashboards,
  updateAnalyticsDashboard
} from "./analytics/analyticsService";
import { createRateLimiter } from "./rateLimit";
import {
  assertDashboardPayload,
  parseActiveModelInput,
  parseBatchInput,
  parseFavoriteModels,
  parseFilename,
  parseId,
  parseProcessInput,
  parsePromptInput,
  parseSettingsInput,
  parseStringArray
} from "./validation";
import { listHistoryPage, type HistoryQuery } from "./history/historyService";
import { logServerError } from "./logger";
import { createBulkDownloadArchive, listBulkDownloadLibrary } from "./downloads/bulkDownloadService";
import {
  cancelBatch,
  createBatch,
  ensureBatchServiceLoaded,
  getBatch,
  getBatchLibrary,
  getCurrentBatch,
  getNanoGPTSubscriptionStatus,
  pauseBatch,
  previewBatch,
  resumeBatch,
  retryFailedBatchTasks,
  validateBatchInput
} from "./processing/batchService";
import { acquireProcessingConfigurationMutation, getProcessingMode } from "./processing/executionCoordinator";

export const app = express();
const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || "127.0.0.1";
const allowedOrigins = new Set([
  "http://127.0.0.1:5174",
  "http://localhost:5174",
  "http://[::1]:5174",
  `http://127.0.0.1:${port}`,
  `http://localhost:${port}`,
  `http://[::1]:${port}`
]);

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) {
      callback(null, true);
      return;
    }

    callback(new AppError("VALIDATION_ERROR", "Origen no permitido.", 403));
  }
}));
app.use(express.json({ limit: "1mb" }));
app.use("/api", createRateLimiter({ windowMs: 60_000, max: 300 }));
const processRateLimiter = createRateLimiter({ windowMs: 60_000, max: 10 });

function isProvider(value: unknown): value is ProviderId {
  return value === "openai" || value === "google" || value === "nanogpt";
}

async function withProcessingConfigurationMutation<T>(operation: () => Promise<T>) {
  await ensureBatchServiceLoaded();
  const release = acquireProcessingConfigurationMutation();
  try {
    return await operation();
  } finally {
    release();
  }
}

app.get("/api/providers", async (_req, res) => {
  const settings = await readLocalSettings();
  res.json({
    providers: PROVIDERS.map((provider) => ({
      ...provider,
      configured: Boolean(getApiKey(provider.id))
    })),
    activeProvider: settings.activeProvider,
    selectedModels: settings.selectedModels,
    favoriteModels: settings.favoriteModels || [],
    minimumModelContextTokens: settings.minimumModelContextTokens ?? 0,
    outputRootDir: settings.outputRootDir,
    analyticsEnabled: settings.analyticsEnabled
  });
});

app.get("/api/models", async (req, res) => {
  const provider = String(req.query.provider || "");
  if (!isProvider(provider)) {
    throw new AppError("PROVIDER_NOT_CONFIGURED", "Proveedor no válido.", 400);
  }

  res.json({ provider, models: await listModels(provider) });
});

app.get("/api/favorite-models", async (_req, res) => {
  res.json({ favorites: await resolveFavoriteModels() });
});

app.put("/api/settings/favorites", async (req, res) => {
  const favoriteModels = parseFavoriteModels(req.body?.favoriteModels);
  res.json({
    favoriteModels: await withProcessingConfigurationMutation(() => saveFavoriteModels(favoriteModels))
  });
});

app.put("/api/settings/active-model", async (req, res) => {
  const favorite = parseActiveModelInput(req.body);
  res.json(await withProcessingConfigurationMutation(() => activateFavoriteModel(favorite)));
});

app.get("/api/prompts", async (_req, res) => {
  const prompts = await listPrompts();
  if (prompts.length === 0) {
    throw new AppError("NO_PROMPTS", "No hay prompts disponibles en la carpeta /prompts.", 400);
  }

  res.json({
    prompts: prompts.map(({ id, name, description, outputFilenamePrefix, temperature, content }) => ({
      id,
      name,
      description,
      outputFilenamePrefix,
      temperature,
      content
    }))
  });
});

app.post("/api/prompts", async (req, res) => {
  const prompt = await savePrompt(parsePromptInput(req.body));
  res.json({ prompt });
});

app.delete("/api/prompts/:id", async (req, res) => {
  await deletePrompt(parseId(req.params.id, "el ID del prompt"));
  res.json({ success: true });
});

app.get("/api/diagram-prompts", async (_req, res) => {
  const prompts = await listDiagramPrompts();
  if (prompts.length === 0) {
    throw new AppError("NO_PROMPTS", "No hay prompts de diagrama disponibles en la carpeta /prompts/diagrams.", 400);
  }

  res.json({
    prompts: prompts.map(({ id, name, description, diagramType, temperature }) => ({
      id,
      name,
      description,
      diagramType,
      temperature
    }))
  });
});

app.get("/api/settings", async (_req, res) => {
  res.json(await readLocalSettings());
});

app.post("/api/settings", async (req, res) => {
  const body = parseSettingsInput(req.body);
  const saved = await withProcessingConfigurationMutation(async () => {
    const outputRootDir = body.outputRootDir;

    if (outputRootDir) {
      try {
        await fs.mkdir(outputRootDir, { recursive: true });
      } catch {
        throw new AppError("VALIDATION_ERROR", "La ruta de almacenamiento no es válida o no se tienen permisos de escritura.", 400);
      }
    }

    return writeLocalSettings({
      activeProvider: body.activeProvider,
      selectedModels: body.selectedModels,
      favoriteModels: body.favoriteModels,
      minimumModelContextTokens: body.minimumModelContextTokens,
      outputRootDir,
      analyticsEnabled: body.analyticsEnabled
    });
  });

  res.json(saved);
});

app.post("/api/restart", async (_req, res) => {
  const settings = await withProcessingConfigurationMutation(async () => {
    reloadEnvironment();
    return readLocalSettings();
  });

  res.json({
    ok: true,
    message: "Configuracion recargada.",
    providers: PROVIDERS.map((provider) => ({
      ...provider,
      configured: Boolean(getApiKey(provider.id))
    })),
    activeProvider: settings.activeProvider,
    selectedModels: settings.selectedModels,
    favoriteModels: settings.favoriteModels || [],
    minimumModelContextTokens: settings.minimumModelContextTokens ?? 0,
    outputRootDir: settings.outputRootDir,
    analyticsEnabled: settings.analyticsEnabled
  });
});

app.get("/api/analytics/settings", async (_req, res) => {
  const settings = await readLocalSettings();
  res.json({
    analyticsEnabled: Boolean(settings.analyticsEnabled),
    dashboards: await readAnalyticsDashboards()
  });
});

app.get("/api/analytics/dataset", async (req, res) => {
  const knownGeneratedAt = typeof req.query.since === "string" ? req.query.since.slice(0, 40) : undefined;
  res.json(await listAnalyticsDataset(knownGeneratedAt));
});

app.post("/api/analytics/dashboards", async (req, res) => {
  try {
    res.status(201).json({ dashboard: await createAnalyticsDashboard(assertDashboardPayload(req.body)) });
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError("VALIDATION_ERROR", err instanceof Error ? err.message : "No se pudo guardar el dashboard.", 400);
  }
});

app.put("/api/analytics/dashboards/:id", async (req, res) => {
  try {
    res.json({ dashboard: await updateAnalyticsDashboard(parseId(req.params.id), assertDashboardPayload(req.body)) });
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError("VALIDATION_ERROR", err instanceof Error ? err.message : "No se pudo actualizar el dashboard.", 400);
  }
});

app.post("/api/process", processRateLimiter, async (req, res) => {
  const job = await startProcessJob(parseProcessInput(req.body));
  res.status(202).json({ jobId: job.id, status: job.status, step: job.step });
});

app.get("/api/process/:jobId", async (req, res) => {
  res.json(await getProcessJob(parseId(req.params.jobId, "el ID del proceso")));
});

app.get("/api/processing-mode", async (_req, res) => {
  await ensureBatchServiceLoaded();
  res.setHeader("Cache-Control", "no-store");
  res.json(getProcessingMode());
});

app.get("/api/batches/current", async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(await getCurrentBatch());
});

app.get("/api/batches/subscription", async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(await getNanoGPTSubscriptionStatus());
});

app.get("/api/batches/library", async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(await getBatchLibrary());
});

app.post("/api/batches/preview", async (req, res) => {
  res.json(await previewBatch(validateBatchInput(parseBatchInput(req.body))));
});

app.post("/api/batches", async (req, res) => {
  res.status(202).json(await createBatch(validateBatchInput(parseBatchInput(req.body))));
});

app.get("/api/batches/:batchId", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(await getBatch(parseId(req.params.batchId, "el ID del lote")));
});

app.post("/api/batches/:batchId/pause", async (req, res) => {
  res.json(await pauseBatch(parseId(req.params.batchId, "el ID del lote")));
});

app.post("/api/batches/:batchId/resume", async (req, res) => {
  res.status(202).json(await resumeBatch(parseId(req.params.batchId, "el ID del lote")));
});

app.post("/api/batches/:batchId/retry", async (req, res) => {
  res.status(202).json(await retryFailedBatchTasks(parseId(req.params.batchId, "el ID del lote")));
});

app.delete("/api/batches/:batchId", async (req, res) => {
  res.json(await cancelBatch(parseId(req.params.batchId, "el ID del lote")));
});

app.get("/api/process-requests/:clientRequestId", async (req, res) => {
  res.json(await getProcessJobByClientRequestId(parseId(req.params.clientRequestId, "el identificador de solicitud")));
});

app.delete("/api/process/:jobId", async (req, res) => {
  res.json(await cancelProcessJob(parseId(req.params.jobId, "el ID del proceso")));
});

app.post("/api/process/:jobId/retry", async (req, res) => {
  res.status(202).json(await retryProcessJob(parseId(req.params.jobId, "el ID del proceso")));
});

app.get("/api/history", async (_req, res) => {
  const req = _req;
  const sortKeys = new Set(["processedAt", "uploadDate", "channelName", "durationSeconds", "executionCount"]);
  const sortDirections = new Set(["asc", "desc"]);
  const sortKey = String(req.query.sortKey || "processedAt");
  const sortDirection = String(req.query.sortDirection || "desc");
  const query: HistoryQuery = {
    page: Number(req.query.page) || 1,
    channel: typeof req.query.channel === "string" ? req.query.channel.slice(0, 200) : undefined,
    model: typeof req.query.model === "string" ? req.query.model.slice(0, 200) : undefined,
    month: typeof req.query.month === "string" ? req.query.month.slice(0, 7) : undefined,
    diagram: req.query.diagram === "true",
    query: typeof req.query.query === "string" ? req.query.query.slice(0, 200) : undefined,
    sortKey: sortKeys.has(sortKey) ? sortKey as HistoryQuery["sortKey"] : "processedAt",
    sortDirection: sortDirections.has(sortDirection) ? sortDirection as HistoryQuery["sortDirection"] : "desc"
  };
  res.json(await listHistoryPage(query));
});

app.get("/api/bulk-download/library", async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(await listBulkDownloadLibrary());
});

app.post("/api/bulk-download/archive", async (req, res) => {
  const archive = await createBulkDownloadArchive(req.body);
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Length", String(archive.buffer.length));
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${archive.filename}"; filename*=UTF-8''${encodeURIComponent(archive.filename)}`
  );
  res.send(archive.buffer);
});

app.delete("/api/history/videos", async (req, res) => {
  const filenames = parseStringArray(req.body?.filenames, "La lista de documentos");
  res.json(await deleteVideoRecords(filenames));
});

app.get("/api/results/:filename", async (req, res) => {
  const markdown = await readResultFile(req.params.filename);
  const transcriptMetadata = await readTranscriptMetadataForResult(req.params.filename);
  res.json({
    filename: path.basename(req.params.filename),
    markdown,
    downloadUrl: `/api/download/${encodeURIComponent(path.basename(req.params.filename))}`,
    pdfUrl: `/api/pdf/${encodeURIComponent(path.basename(req.params.filename))}`,
    metadata: transcriptMetadata
  });
});

app.get("/api/results/:filename/prompt", async (req, res) => {
  const metadata = await readResultMetadata(req.params.filename);
  res.json({ promptContent: metadata.promptContent || null });
});

app.get("/api/results/:filename/transcript", async (req, res) => {
  const text = await readTranscriptTextForResult(req.params.filename);
  res.json({ transcript: text });
});

app.delete("/api/results/:filename", async (req, res) => {
  res.json(await deleteResultRecord(req.params.filename));
});

app.get("/api/pdf/:filename", async (req, res) => {
  const filename = path.basename(req.params.filename);
  const markdown = await readResultFile(filename);
  const title = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim() || filename.replace(/\.md$/i, "");
  const pdf = await markdownToPdfBuffer(markdown, title, typeof req.query.theme === "string" ? req.query.theme : undefined);
  const pdfFilename = `${sanitizeFilename(filename.replace(/\.md$/i, ""))}.pdf`;

  const isPreview = req.query.preview === "true";

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `${isPreview ? "inline" : "attachment"}; filename="${pdfFilename}"`);
  res.send(pdf);
});

app.post("/api/diagram", async (req, res) => {
  const filename = parseFilename(req.body?.filename);
  const promptId = req.body?.promptId === undefined ? "flowchart" : parseId(req.body.promptId, "el prompt de diagrama");
  const clientRequestId = req.body?.clientRequestId === undefined
    ? undefined
    : parseId(req.body.clientRequestId, "el identificador de solicitud");
  const job = await startDiagramJob({ filename, promptId, clientRequestId });
  res.status(202).json({ jobId: job.id, status: job.status, step: job.step });
});

app.get("/api/diagram-requests/:clientRequestId", async (req, res) => {
  res.json(await getDiagramJobByClientRequestId(parseId(req.params.clientRequestId, "el identificador de solicitud")));
});

app.get("/api/diagram-jobs/:jobId", async (req, res) => {
  res.json(await getDiagramJob(parseId(req.params.jobId, "el ID del trabajo de diagrama")));
});

app.delete("/api/diagram-jobs/:jobId", async (req, res) => {
  res.json(await cancelDiagramJob(parseId(req.params.jobId, "el ID del trabajo de diagrama")));
});

app.post("/api/diagram-jobs/:jobId/retry", async (req, res) => {
  res.status(202).json(await retryDiagramJob(parseId(req.params.jobId, "el ID del trabajo de diagrama")));
});

app.get("/api/diagram/:filename", async (req, res) => {
  res.json(
    await readDiagramForResult(req.params.filename, {
      promptId: typeof req.query.promptId === "string" ? req.query.promptId : undefined,
      diagramKind: typeof req.query.kind === "string" ? req.query.kind : undefined
    })
  );
});

app.delete("/api/results/:filename/diagrams", async (req, res) => {
  const { promptId, diagramKind, diagramFilename } = req.body as {
    promptId?: string;
    diagramKind?: string;
    diagramFilename?: string;
  };

  res.json(await deleteDiagramForResult(req.params.filename, { promptId, diagramKind, diagramFilename }));
});

app.get("/api/download/:filename", async (req, res) => {
  const fullPath = getDownloadPath(req.params.filename);
  try {
    await fs.access(fullPath);
  } catch {
    throw new AppError("FILE_NOT_FOUND", "El archivo solicitado no existe.", 404);
  }

  res.download(fullPath, path.basename(fullPath));
});

const clientDistDir = path.join(getRootDir(), "dist");
app.use(express.static(clientDistDir));

app.use(async (error: Error, req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof AppError) {
    if (error.status >= 500) await logServerError(error, req, error.status);
    res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message
      }
    });
    return;
  }

  await logServerError(error, req, 500);
  console.error(error.stack || error.message);
  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "Ha ocurrido un error inesperado."
    }
  });
});

if (process.env.NODE_ENV !== "test") {
  app.listen(port, host, () => {
    console.log(`CaptionFlow API escuchando en http://${host}:${port}`);
  });
}

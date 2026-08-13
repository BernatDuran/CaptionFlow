import { AppError, type FavoriteModel, type LocalSettings, type PromptDefinition, type ProviderId } from "./types";
import type { BatchConcurrencyMode, CreateBatchInput } from "./processing/batchService";

export const MAX_FAVORITE_MODELS = 10;

function invalid(message: string): never {
  throw new AppError("VALIDATION_ERROR", message, 400);
}

function object(value: unknown, label = "payload") {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid(`El ${label} no es valido.`);
  return value as Record<string, unknown>;
}

function string(value: unknown, label: string, options: { max: number; required?: boolean } ) {
  if (value === undefined || value === null) {
    if (options.required) invalid(`Falta ${label}.`);
    return undefined;
  }
  if (typeof value !== "string") invalid(`${label} debe ser texto.`);
  const normalized = value.trim();
  if (options.required && !normalized) invalid(`Falta ${label}.`);
  if (normalized.length > options.max) invalid(`${label} supera el limite de ${options.max} caracteres.`);
  return normalized;
}

function boolean(value: unknown, label: string) {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") invalid(`${label} debe ser verdadero o falso.`);
  return value;
}

function number(value: unknown, label: string, min: number, max: number) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    invalid(`${label} debe estar entre ${min} y ${max}.`);
  }
  return value;
}

function provider(value: unknown): ProviderId {
  if (value !== "openai" && value !== "google" && value !== "nanogpt") invalid("Proveedor no valido.");
  return value;
}

export function parseFavoriteModels(value: unknown): FavoriteModel[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) invalid("La lista de modelos favoritos no es valida.");
  if (value.length > MAX_FAVORITE_MODELS) invalid(`Puedes guardar hasta ${MAX_FAVORITE_MODELS} modelos favoritos.`);

  const seen = new Set<string>();
  return value.map((item, index) => {
    const favorite = object(item, `favorito ${index + 1}`);
    const parsed = {
      provider: provider(favorite.provider),
      modelId: string(favorite.modelId, "el modelo favorito", { max: 160, required: true }) as string
    };
    const key = `${parsed.provider}:${parsed.modelId}`;
    if (seen.has(key)) invalid("La lista de modelos favoritos contiene duplicados.");
    seen.add(key);
    return parsed;
  });
}

export function parseActiveModelInput(value: unknown): FavoriteModel {
  const body = object(value);
  return {
    provider: provider(body.provider),
    modelId: string(body.modelId, "el modelo", { max: 160, required: true }) as string
  };
}

export function parseProcessInput(value: unknown) {
  const body = object(value);
  const clientRequestId = string(body.clientRequestId, "el identificador de solicitud", { max: 120 });
  return {
    youtubeUrl: string(body.youtubeUrl, "la URL de YouTube", { max: 2048, required: true }) as string,
    promptId: string(body.promptId, "el prompt", { max: 120, required: true }) as string,
    customPromptContent: string(body.customPromptContent, "el prompt personalizado", { max: 100_000 }),
    allowUnknownLimits: boolean(body.allowUnknownLimits, "allowUnknownLimits"),
    ...(clientRequestId ? { clientRequestId } : {})
  };
}

function stringList(value: unknown, label: string, options: { maxItems: number; maxLength: number }) {
  if (!Array.isArray(value) || value.length === 0 || value.length > options.maxItems) invalid(`${label} no es valida.`);
  const seen = new Set<string>();
  const values: string[] = [];
  for (const item of value) {
    const parsed = string(item, label, { max: options.maxLength, required: true }) as string;
    if (seen.has(parsed)) continue;
    seen.add(parsed);
    values.push(parsed);
  }
  return values;
}

export function parseBatchInput(value: unknown): CreateBatchInput {
  const body = object(value);
  const sourceValue = string(body.source, "el origen del lote", { max: 30 }) || "youtube_urls";
  if (sourceValue !== "youtube_urls" && sourceValue !== "library") invalid("El origen del lote no es valido.");
  const concurrencyMode = string(body.concurrencyMode, "el modo de concurrencia", { max: 20, required: true });
  if (concurrencyMode !== "conservative" && concurrencyMode !== "automatic" && concurrencyMode !== "fast") {
    invalid("El modo de concurrencia no es valido.");
  }
  const existingResultPolicy = string(body.existingResultPolicy, "la política de resultados existentes", { max: 20 });
  if (existingResultPolicy && existingResultPolicy !== "reprocess" && existingResultPolicy !== "skip") {
    invalid("La política de resultados existentes no es valida.");
  }
  return {
    source: sourceValue,
    urls: sourceValue === "youtube_urls" ? stringList(body.urls, "La lista de URLs", { maxItems: 20, maxLength: 2048 }) : [],
    libraryVideoIds: sourceValue === "library"
      ? stringList(body.libraryVideoIds, "La lista de vídeos de la biblioteca", { maxItems: 20, maxLength: 120 })
      : [],
    modelIds: stringList(body.modelIds, "La lista de modelos", { maxItems: 10, maxLength: 160 }),
    promptIds: stringList(body.promptIds, "La lista de prompts", { maxItems: 20, maxLength: 120 }),
    concurrencyMode: concurrencyMode as BatchConcurrencyMode,
    continueOnError: boolean(body.continueOnError, "continueOnError") ?? true,
    reuseExistingResults: boolean(body.reuseExistingResults, "reuseExistingResults") ?? false,
    existingResultPolicy: existingResultPolicy as CreateBatchInput["existingResultPolicy"]
  };
}

export function parsePromptInput(value: unknown): Omit<PromptDefinition, "filename"> & { id: string } {
  const body = object(value);
  const id = string(body.id, "el ID del prompt", { max: 80, required: true }) as string;
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) invalid("El ID del prompt solo puede contener letras, numeros, guiones y guiones bajos.");
  return {
    id,
    name: string(body.name, "el nombre del prompt", { max: 120, required: true }) as string,
    description: string(body.description, "la descripcion", { max: 500 }) || "",
    outputFilenamePrefix: string(body.outputFilenamePrefix, "el prefijo de fichero", { max: 80, required: true }) as string,
    temperature: number(body.temperature, "La temperatura", 0, 2) ?? 0.3,
    content: string(body.content, "el contenido del prompt", { max: 100_000, required: true }) as string
  };
}

export function parseSettingsInput(value: unknown): LocalSettings {
  const body = object(value);
  const activeProvider = provider(body.activeProvider);
  const rawModels = object(body.selectedModels, "mapa de modelos");
  const selectedModels: LocalSettings["selectedModels"] = {};
  for (const key of ["openai", "google", "nanogpt"] as ProviderId[]) {
    const model = string(rawModels[key], `el modelo de ${key}`, { max: 160 });
    if (model) selectedModels[key] = model;
  }
  if (!selectedModels[activeProvider]) invalid("Selecciona un modelo para el proveedor activo.");
  return {
    activeProvider,
    selectedModels,
    favoriteModels: parseFavoriteModels(body.favoriteModels),
    minimumModelContextTokens: number(body.minimumModelContextTokens, "El contexto minimo", 0, 10_000_000),
    outputRootDir: string(body.outputRootDir, "la ruta de almacenamiento", { max: 2048 }),
    analyticsEnabled: boolean(body.analyticsEnabled, "analyticsEnabled")
  };
}

export function parseFilename(value: unknown) {
  const filename = string(value, "el nombre de fichero", { max: 180, required: true }) as string;
  if (!filename.toLowerCase().endsWith(".md")) invalid("El documento debe ser un fichero Markdown.");
  return filename;
}

export function parseId(value: unknown, label = "el identificador") {
  return string(value, label, { max: 120, required: true }) as string;
}

export function parseStringArray(value: unknown, label: string, maxItems = 100) {
  if (!Array.isArray(value) || value.length === 0 || value.length > maxItems) invalid(`${label} no es valido.`);
  return value.map((item) => string(item, label, { max: 180, required: true }) as string);
}

export function assertDashboardPayload(value: unknown) {
  const body = object(value);
  string(body.name, "el nombre del dashboard", { max: 80 });
  if (body.charts !== undefined && (!Array.isArray(body.charts) || body.charts.length > 24)) {
    invalid("Un dashboard puede contener como maximo 24 graficos.");
  }
  return body;
}

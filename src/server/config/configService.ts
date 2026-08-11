import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { MODEL_CATALOG } from "./modelCatalog";
import { AppError, type FavoriteModel, type LocalSettings, type ProviderId } from "../types";
import { atomicWriteJson, readJsonFile } from "../storage/safeStorage";

dotenv.config();

const ROOT_DIR = process.cwd();
const CONFIG_DIR = path.join(ROOT_DIR, "config");
const SETTINGS_PATH = path.join(CONFIG_DIR, "local.settings.json");

const providerKeys: Record<ProviderId, string[]> = {
  openai: ["OPENAI_API_KEY"],
  google: ["GOOGLE_API_KEY", "GEMINI_API_KEY"],
  nanogpt: ["NANOGPT_API_KEY", "NANO_GPT_API_KEY"]
};

const isProvider = (value: string | undefined): value is ProviderId =>
  value === "openai" || value === "google" || value === "nanogpt";

function normalizeOutputRootDir(value: unknown) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? path.resolve(trimmed) : undefined;
}

function normalizeFavoriteModels(value: unknown): FavoriteModel[] {
  if (!Array.isArray(value)) return [];

  const seen = new Set<string>();
  const favorites: FavoriteModel[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const candidate = item as Partial<FavoriteModel>;
    if (!candidate.provider || !isProvider(candidate.provider) || typeof candidate.modelId !== "string") continue;
    const modelId = candidate.modelId.trim();
    if (!modelId || modelId.length > 160) continue;
    const key = `${candidate.provider}:${modelId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    favorites.push({ provider: candidate.provider, modelId });
    if (favorites.length === 10) break;
  }
  return favorites;
}

export function getRootDir() {
  return ROOT_DIR;
}

export function reloadEnvironment() {
  const result = dotenv.config({
    path: path.join(ROOT_DIR, ".env"),
    override: true
  });

  if (result.error) {
    throw new AppError("VALIDATION_ERROR", "No se pudo recargar el archivo .env.", 500);
  }
}

export function getConfiguredProvider(): ProviderId {
  const provider = process.env.ACTIVE_PROVIDER?.toLowerCase();
  return isProvider(provider) ? provider : "openai";
}

export function getApiKey(provider: ProviderId): string | undefined {
  for (const keyName of providerKeys[provider]) {
    const value = process.env[keyName];
    if (value) return value;
  }

  return undefined;
}

export function assertApiKey(provider: ProviderId) {
  if (!getApiKey(provider)) {
    throw new AppError(
      "API_KEY_MISSING",
      `Falta la API key para ${provider}. Revisa ${providerKeys[provider].join(" o ")} en el archivo .env.`,
      400
    );
  }
}

export function getModelContextTokens(provider: ProviderId, modelId: string, modelContextTokens?: number | null) {
  if (modelContextTokens) return modelContextTokens;
  const model = MODEL_CATALOG[provider]?.find((m) => m.id === modelId);
  return model?.contextTokens ?? null;
}

let cachedSettings: LocalSettings | null = null;

function defaultLocalSettings(activeProvider = getConfiguredProvider()): LocalSettings {
  return {
    activeProvider,
    selectedModels: {
      openai: MODEL_CATALOG.openai[0]?.id,
      google: MODEL_CATALOG.google[0]?.id,
      nanogpt: MODEL_CATALOG.nanogpt[0]?.id
    },
    favoriteModels: [],
    minimumModelContextTokens: 0,
    analyticsEnabled: false
  };
}

export function normalizeLocalSettings(
  parsed: Partial<LocalSettings> = {},
  defaults = defaultLocalSettings(),
  activeProvider = getConfiguredProvider()
): LocalSettings {
  const selectedModels = { ...defaults.selectedModels, ...parsed.selectedModels };

  return {
    activeProvider: parsed.activeProvider && isProvider(parsed.activeProvider) ? parsed.activeProvider : activeProvider,
    selectedModels,
    favoriteModels: normalizeFavoriteModels(parsed.favoriteModels),
    minimumModelContextTokens: parsed.minimumModelContextTokens ?? defaults.minimumModelContextTokens,
    outputRootDir: normalizeOutputRootDir(parsed.outputRootDir),
    analyticsEnabled: parsed.analyticsEnabled ?? defaults.analyticsEnabled
  };
}

export function getCachedSettings(): LocalSettings {
  if (cachedSettings) return cachedSettings;

  const activeProvider = getConfiguredProvider();
  const defaults = defaultLocalSettings(activeProvider);

  try {
    if (fsSync.existsSync(SETTINGS_PATH)) {
      const raw = fsSync.readFileSync(SETTINGS_PATH, "utf8");
      const parsed = JSON.parse(raw) as Partial<LocalSettings>;
      cachedSettings = normalizeLocalSettings(parsed, defaults, activeProvider);
      return cachedSettings;
    }
  } catch (err) {
    if (err instanceof SyntaxError) {
      throw new AppError("DATA_CORRUPT", "La configuracion local existe, pero su contenido esta corrupto. Revisa local.settings.json o su copia .bak.", 500);
    }
    throw err;
  }

  cachedSettings = defaults;
  return defaults;
}

export async function readLocalSettings(): Promise<LocalSettings> {
  const activeProvider = getConfiguredProvider();
  const defaults = defaultLocalSettings(activeProvider);

  const stored = await readJsonFile<Partial<LocalSettings>>(SETTINGS_PATH, "La configuracion local");
  if (stored.state === "missing") {
    cachedSettings = defaults;
    return defaults;
  }
  const settings = normalizeLocalSettings(stored.value, defaults, activeProvider);
  cachedSettings = settings;
  return settings;
}

export async function writeLocalSettings(settings: LocalSettings) {
  if (!isProvider(settings.activeProvider)) {
    throw new AppError("PROVIDER_NOT_CONFIGURED", "Proveedor no válido.", 400);
  }

  await fs.mkdir(CONFIG_DIR, { recursive: true });
  const safeSettings: LocalSettings = {
    activeProvider: settings.activeProvider,
    selectedModels: settings.selectedModels,
    favoriteModels: normalizeFavoriteModels(settings.favoriteModels),
    minimumModelContextTokens: settings.minimumModelContextTokens ?? 0,
    outputRootDir: normalizeOutputRootDir(settings.outputRootDir),
    analyticsEnabled: settings.analyticsEnabled ?? false
  };

  await atomicWriteJson(SETTINGS_PATH, safeSettings);
  cachedSettings = safeSettings;
  return safeSettings;
}

export async function getActiveProviderAndModel() {
  const settings = await readLocalSettings();
  const provider = settings.activeProvider;
  const model = settings.selectedModels[provider];

  if (!provider) {
    throw new AppError("PROVIDER_NOT_CONFIGURED", "No hay proveedor de IA configurado.", 400);
  }

  if (!model) {
    throw new AppError("MODEL_MISSING", "Selecciona un modelo para el proveedor activo.", 400);
  }

  return { provider, model };
}

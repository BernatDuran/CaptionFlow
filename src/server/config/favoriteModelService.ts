import { AppError, type FavoriteModel, type LocalSettings, type ProviderId } from "../types";
import { getApiKey, readLocalSettings, writeLocalSettings } from "./configService";
import { PROVIDERS } from "./modelCatalog";
import { listModels } from "./modelService";

function getModelContextTokens(model: Awaited<ReturnType<typeof listModels>>[number]) {
  return model.limits?.maxInputTokens ?? model.contextTokens ?? null;
}

export async function resolveFavoriteModels(inputSettings?: LocalSettings) {
  const settings = inputSettings || await readLocalSettings();
  const favorites = settings.favoriteModels || [];
  const providerIds = [...new Set(favorites.map((favorite) => favorite.provider))];
  const catalogs = new Map<ProviderId, Awaited<ReturnType<typeof listModels>>>();

  await Promise.all(providerIds.map(async (provider) => {
    catalogs.set(provider, await listModels(provider));
  }));

  return favorites.map((favorite) => {
    const provider = PROVIDERS.find((item) => item.id === favorite.provider);
    const model = catalogs.get(favorite.provider)?.find((item) => item.id === favorite.modelId);
    const maxInputTokens = model ? getModelContextTokens(model) : null;
    const minimumContext = settings.minimumModelContextTokens ?? 0;
    return {
      ...favorite,
      providerName: provider?.name || favorite.provider,
      modelLabel: model?.label || favorite.modelId,
      configured: Boolean(getApiKey(favorite.provider)),
      available: Boolean(model),
      meetsMinimumContext: !maxInputTokens || maxInputTokens >= minimumContext,
      maxInputTokens
    };
  });
}

export async function saveFavoriteModels(favoriteModels: FavoriteModel[]) {
  const current = await readLocalSettings();
  const saved = await writeLocalSettings({ ...current, favoriteModels });
  return saved.favoriteModels || [];
}

export async function activateFavoriteModel(favorite: FavoriteModel): Promise<LocalSettings> {
  const current = await readLocalSettings();
  const isFavorite = (current.favoriteModels || []).some(
    (item) => item.provider === favorite.provider && item.modelId === favorite.modelId
  );
  if (!isFavorite) {
    throw new AppError("VALIDATION_ERROR", "El modelo ya no esta en tus favoritos.", 400);
  }
  if (!getApiKey(favorite.provider)) {
    throw new AppError("API_KEY_MISSING", "Este proveedor no tiene una API key configurada.", 400);
  }

  const model = (await listModels(favorite.provider)).find((item) => item.id === favorite.modelId);
  if (!model) {
    throw new AppError("MODEL_MISSING", "El modelo favorito ya no esta disponible.", 400);
  }
  const maxInputTokens = getModelContextTokens(model);
  const minimumContext = current.minimumModelContextTokens ?? 0;
  if (maxInputTokens && maxInputTokens < minimumContext) {
    throw new AppError("VALIDATION_ERROR", "El modelo no cumple el contexto minimo configurado.", 400);
  }

  return writeLocalSettings({
    ...current,
    activeProvider: favorite.provider,
    selectedModels: {
      ...current.selectedModels,
      [favorite.provider]: favorite.modelId
    }
  });
}

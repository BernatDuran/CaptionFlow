import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../api/client";
import type { FavoriteModel, Provider, ProviderId, ProvidersResponse, Settings } from "../api/types";
import type { ModelOption } from "../components/ModelCombobox";
import { CONTEXT_PRESETS, formatPreset, type SettingsTab } from "../components/settings/constants";

function getModelContextTokens(model: ModelOption) {
  return model.limits?.maxInputTokens ?? model.contextTokens ?? null;
}

type UseSettingsModalInput = {
  onSettingsChanged?: (settings: Settings) => void;
  initialTab?: SettingsTab;
};

export function useSettingsModal({ onSettingsChanged, initialTab }: UseSettingsModalInput = {}) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab || "models");
  const [providers, setProviders] = useState<Provider[]>([]);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [modelsProvider, setModelsProvider] = useState<ProviderId | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [restarted, setRestarted] = useState(false);
  const [isLoadingSettings, setIsLoadingSettings] = useState(true);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [isRestarting, setIsRestarting] = useState(false);
  const [isSavingFavorite, setIsSavingFavorite] = useState(false);
  const [favoriteNotice, setFavoriteNotice] = useState("");
  const [isAnalyticsConfirmOpen, setIsAnalyticsConfirmOpen] = useState(false);

  function applyProvidersResponse(data: ProvidersResponse) {
    setProviders(data.providers);
    setSettings({
      activeProvider: data.activeProvider,
      selectedModels: data.selectedModels,
      favoriteModels: data.favoriteModels || [],
      minimumModelContextTokens: data.minimumModelContextTokens ?? 0,
      outputRootDir: data.outputRootDir ?? "",
      analyticsEnabled: data.analyticsEnabled ?? false
    });
  }

  useEffect(() => {
    let isMounted = true;
    setIsLoadingSettings(true);
    apiFetch<ProvidersResponse>("/api/providers")
      .then((data) => {
        if (!isMounted) return;
        applyProvidersResponse(data);
      })
      .catch((err) => {
        if (isMounted) setError(err instanceof Error ? err.message : "No se pudo cargar la configuracion.");
      })
      .finally(() => {
        if (isMounted) setIsLoadingSettings(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!settings?.activeProvider) return;

    const provider = settings.activeProvider;
    const controller = new AbortController();
    setIsLoadingModels(true);
    setModels([]);
    setModelsProvider(null);
    apiFetch<{ models: ModelOption[] }>(`/api/models?provider=${provider}`, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setModels(data.models);
        setModelsProvider(provider);
        if (!settings.selectedModels[provider] && data.models[0]) {
          setSettings((current) =>
            current && current.activeProvider === provider
              ? {
                  ...current,
                  selectedModels: {
                    ...current.selectedModels,
                    [provider]: data.models[0].id
                  }
                }
              : current
          );
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "No se pudieron cargar los modelos.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingModels(false);
      });

    return () => {
      controller.abort();
    };
  }, [settings?.activeProvider]);

  useEffect(() => {
    if (activeTab === "batch" && settings && settings.activeProvider !== "nanogpt") setActiveTab("models");
  }, [activeTab, settings?.activeProvider]);

  const hasModelsForActiveProvider = modelsProvider === settings?.activeProvider;
  const activeProviderModels = hasModelsForActiveProvider ? models : [];

  const activeProvider = useMemo(
    () => providers.find((provider) => provider.id === settings?.activeProvider),
    [providers, settings?.activeProvider]
  );

  const filteredModels = useMemo(() => {
    const minimumContext = settings?.minimumModelContextTokens ?? 0;
    return activeProviderModels.filter((model) => {
      const contextTokens = getModelContextTokens(model);
      return !contextTokens || contextTokens >= minimumContext;
    });
  }, [activeProviderModels, settings?.minimumModelContextTokens]);

  const contextOptions = useMemo(
    () =>
      CONTEXT_PRESETS.map((tokens) => {
        const unknownCount = activeProviderModels.filter((model) => !getModelContextTokens(model)).length;
        const count = activeProviderModels.filter((model) => {
          const contextTokens = getModelContextTokens(model);
          return Boolean(contextTokens && contextTokens >= tokens);
        }).length;

        return {
          value: tokens,
          label: formatPreset(tokens),
          count,
          unknownCount
        };
      }),
    [activeProviderModels]
  );

  useEffect(() => {
    if (!settings || !hasModelsForActiveProvider || isLoadingModels || filteredModels.length === 0) return;
    const selectedModel = settings.selectedModels[settings.activeProvider];
    if (!selectedModel || filteredModels.some((model) => model.id === selectedModel)) return;

    setSettings((current) =>
      current
        ? {
            ...current,
            selectedModels: {
              ...current.selectedModels,
              [current.activeProvider]: filteredModels[0].id
            }
          }
        : current
    );
  }, [filteredModels, hasModelsForActiveProvider, isLoadingModels, settings]);

  function updateSettings(patch: Partial<Settings>) {
    setSettings((current) => (current ? { ...current, ...patch } : current));
  }

  function setActiveProvider(activeProvider: ProviderId) {
    updateSettings({ activeProvider });
  }

  function setSelectedModel(model: string) {
    setSettings((current) =>
      current
        ? {
            ...current,
            selectedModels: {
              ...current.selectedModels,
              [current.activeProvider]: model
            }
          }
        : current
    );
  }

  async function toggleFavoriteModel(modelId: string) {
    if (!settings || isSavingFavorite) return;
    const favorite = { provider: settings.activeProvider, modelId };
    const currentFavorites = settings.favoriteModels || [];
    const exists = currentFavorites.some(
      (item) => item.provider === favorite.provider && item.modelId === favorite.modelId
    );
    if (!exists && currentFavorites.length >= 10) {
      setFavoriteNotice("Puedes guardar hasta 10 modelos favoritos. Quita uno para añadir otro.");
      return;
    }

    const nextFavorites = exists
      ? currentFavorites.filter((item) => item.provider !== favorite.provider || item.modelId !== favorite.modelId)
      : [...currentFavorites, favorite];
    setFavoriteNotice("");
    setIsSavingFavorite(true);
    setSettings((current) => current ? { ...current, favoriteModels: nextFavorites } : current);

    try {
      const data = await apiFetch<{ favoriteModels: FavoriteModel[] }>("/api/settings/favorites", {
        method: "PUT",
        json: { favoriteModels: nextFavorites }
      });
      setSettings((current) => current ? { ...current, favoriteModels: data.favoriteModels } : current);
    } catch (err) {
      setSettings((current) => current ? { ...current, favoriteModels: currentFavorites } : current);
      setFavoriteNotice(err instanceof Error ? err.message : "No se pudo actualizar el favorito.");
    } finally {
      setIsSavingFavorite(false);
    }
  }

  async function saveSettings(nextSettings: Settings) {
    setError("");
    setSaved(false);
    setRestarted(false);

    try {
      const data = await apiFetch<Settings>("/api/settings", {
        method: "POST",
        json: nextSettings
      });
      setSettings(data);
      onSettingsChanged?.(data);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar la configuracion.");
    }
  }

  async function handleSave() {
    if (!settings) return;
    await saveSettings(settings);
  }

  function handleAnalyticsToggle(checked: boolean) {
    if (!settings) return;
    if (checked && !settings.analyticsEnabled) {
      setIsAnalyticsConfirmOpen(true);
      return;
    }

    updateSettings({ analyticsEnabled: checked });
  }

  async function confirmAnalyticsEnabled() {
    if (!settings) return;
    const nextSettings = { ...settings, analyticsEnabled: true };
    setIsAnalyticsConfirmOpen(false);
    setSettings(nextSettings);
    await saveSettings(nextSettings);
  }

  async function handleRestart() {
    setError("");
    setSaved(false);
    setRestarted(false);
    setIsRestarting(true);

    try {
      const data = await apiFetch<ProvidersResponse>("/api/restart", { method: "POST" });
      applyProvidersResponse(data);
      setRestarted(true);
      window.setTimeout(() => setRestarted(false), 2200);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo reiniciar la configuracion.");
    } finally {
      setIsRestarting(false);
    }
  }

  return {
    activeProvider,
    activeTab,
    confirmAnalyticsEnabled,
    contextOptions,
    error,
    favoriteNotice,
    filteredModels,
    handleAnalyticsToggle,
    handleRestart,
    handleSave,
    isAnalyticsConfirmOpen,
    isLoadingModels: isLoadingModels || !hasModelsForActiveProvider,
    isLoadingSettings,
    isRestarting,
    isSavingFavorite,
    providers,
    restarted,
    saved,
    setActiveProvider,
    setActiveTab,
    setIsAnalyticsConfirmOpen,
    setSelectedModel,
    settings,
    toggleFavoriteModel,
    updateSettings
  };
}

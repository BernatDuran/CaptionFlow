import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../api/client";
import type { Provider, ProviderId, ProvidersResponse, Settings } from "../api/types";
import type { ModelOption } from "../components/ModelCombobox";
import { CONTEXT_PRESETS, formatPreset, type SettingsTab } from "../components/settings/constants";

function getModelContextTokens(model: ModelOption) {
  return model.limits?.maxInputTokens ?? model.contextTokens ?? null;
}

type UseSettingsModalInput = {
  onSettingsChanged?: (settings: Settings) => void;
};

export function useSettingsModal({ onSettingsChanged }: UseSettingsModalInput = {}) {
  const [activeTab, setActiveTab] = useState<SettingsTab>("models");
  const [providers, setProviders] = useState<Provider[]>([]);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [restarted, setRestarted] = useState(false);
  const [isLoadingSettings, setIsLoadingSettings] = useState(true);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [isRestarting, setIsRestarting] = useState(false);
  const [isAnalyticsConfirmOpen, setIsAnalyticsConfirmOpen] = useState(false);

  function applyProvidersResponse(data: ProvidersResponse) {
    setProviders(data.providers);
    setSettings({
      activeProvider: data.activeProvider,
      selectedModels: data.selectedModels,
      minimumModelContextTokens: data.minimumModelContextTokens ?? 4000,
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

    let isMounted = true;
    setIsLoadingModels(true);
    apiFetch<{ models: ModelOption[] }>(`/api/models?provider=${settings.activeProvider}`)
      .then((data) => {
        if (!isMounted) return;
        setModels(data.models);
        if (!settings.selectedModels[settings.activeProvider] && data.models[0]) {
          setSettings((current) =>
            current
              ? {
                  ...current,
                  selectedModels: {
                    ...current.selectedModels,
                    [current.activeProvider]: data.models[0].id
                  }
                }
              : current
          );
        }
      })
      .catch((err) => {
        if (isMounted) setError(err instanceof Error ? err.message : "No se pudieron cargar los modelos.");
      })
      .finally(() => {
        if (isMounted) setIsLoadingModels(false);
      });

    return () => {
      isMounted = false;
    };
  }, [settings?.activeProvider]);

  const activeProvider = useMemo(
    () => providers.find((provider) => provider.id === settings?.activeProvider),
    [providers, settings?.activeProvider]
  );

  const filteredModels = useMemo(() => {
    const minimumContext = settings?.minimumModelContextTokens ?? 4000;
    return models.filter((model) => {
      const contextTokens = getModelContextTokens(model);
      return !contextTokens || contextTokens >= minimumContext;
    });
  }, [models, settings?.minimumModelContextTokens]);

  const contextOptions = useMemo(
    () =>
      CONTEXT_PRESETS.map((tokens) => {
        const unknownCount = models.filter((model) => !getModelContextTokens(model)).length;
        const count = models.filter((model) => {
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
    [models]
  );

  useEffect(() => {
    if (!settings || isLoadingModels || filteredModels.length === 0) return;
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
  }, [filteredModels, isLoadingModels, settings]);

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
    filteredModels,
    handleAnalyticsToggle,
    handleRestart,
    handleSave,
    isAnalyticsConfirmOpen,
    isLoadingModels,
    isLoadingSettings,
    isRestarting,
    providers,
    restarted,
    saved,
    setActiveProvider,
    setActiveTab,
    setIsAnalyticsConfirmOpen,
    setSelectedModel,
    settings,
    updateSettings
  };
}

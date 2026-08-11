import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Loader2, Settings as SettingsIcon, Star, StarOff } from "lucide-react";
import { apiFetch } from "../api/client";
import type { FavoriteModelOption, FavoriteModelsResponse, Settings } from "../api/types";
import type { ActiveProviderInfo } from "../hooks/useProviderSummary";
import { formatModelDisplayId } from "../utils/formatters";

type FavoriteModelSwitcherProps = {
  activeProviderInfo: ActiveProviderInfo;
  disabled?: boolean;
  onModelChanged: (model: FavoriteModelOption) => void;
  onOpenSettings: () => void;
};

function favoriteStatus(model: FavoriteModelOption) {
  if (!model.configured) return "API key no configurada";
  if (!model.available) return "Modelo no disponible";
  if (!model.meetsMinimumContext) return "No cumple el contexto mínimo";
  if (!model.maxInputTokens) return "Contexto desconocido";
  return `${Intl.NumberFormat("en-US", { notation: "compact", compactDisplay: "short" }).format(model.maxInputTokens)} tok`;
}

export function FavoriteModelSwitcher({
  activeProviderInfo,
  disabled,
  onModelChanged,
  onOpenSettings
}: FavoriteModelSwitcherProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [favorites, setFavorites] = useState<FavoriteModelOption[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [switchingKey, setSwitchingKey] = useState("");
  const [removingKey, setRemovingKey] = useState("");
  const [error, setError] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverId = useId();

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
    }
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape" || !isOpen) return;
      setIsOpen(false);
      triggerRef.current?.focus();
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    setIsLoading(true);
    setError("");
    apiFetch<FavoriteModelsResponse>("/api/favorite-models", { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setFavorites(data.favorites);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "No se pudieron cargar los favoritos.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [isOpen]);

  const groups = useMemo(() => {
    const grouped = new Map<string, FavoriteModelOption[]>();
    for (const favorite of favorites) {
      const current = grouped.get(favorite.providerName) || [];
      current.push(favorite);
      grouped.set(favorite.providerName, current);
    }
    return [...grouped.entries()]
      .sort(([a], [b]) => a.localeCompare(b, "es", { sensitivity: "base" }))
      .map(([providerName, models]) => ({
        providerName,
        models: [...models].sort((a, b) => a.modelLabel.localeCompare(b.modelLabel, "es", { sensitivity: "base" }))
      }));
  }, [favorites]);

  function handleListKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const choices = [...(rootRef.current?.querySelectorAll<HTMLButtonElement>(".favorite-model-option:not(:disabled)") || [])];
    if (!choices.length) return;
    event.preventDefault();
    const current = choices.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "ArrowDown" ? (current + 1) % choices.length : (current - 1 + choices.length) % choices.length;
    choices[next].focus();
  }

  async function handleSelect(model: FavoriteModelOption) {
    if (model.provider === activeProviderInfo.providerId && model.modelId === activeProviderInfo.modelId) {
      setIsOpen(false);
      triggerRef.current?.focus();
      return;
    }
    const key = `${model.provider}:${model.modelId}`;
    setSwitchingKey(key);
    setError("");
    try {
      await apiFetch<Settings>("/api/settings/active-model", {
        method: "PUT",
        json: { provider: model.provider, modelId: model.modelId }
      });
      onModelChanged(model);
      setIsOpen(false);
      triggerRef.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cambiar el modelo.");
    } finally {
      setSwitchingKey("");
    }
  }

  async function handleRemove(model: FavoriteModelOption) {
    const key = `${model.provider}:${model.modelId}`;
    const previous = favorites;
    const next = favorites.filter((item) => item.provider !== model.provider || item.modelId !== model.modelId);
    setRemovingKey(key);
    setError("");
    setFavorites(next);
    try {
      await apiFetch<{ favoriteModels: Array<{ provider: string; modelId: string }> }>("/api/settings/favorites", {
        method: "PUT",
        json: { favoriteModels: next.map(({ provider, modelId }) => ({ provider, modelId })) }
      });
    } catch (err) {
      setFavorites(previous);
      setError(err instanceof Error ? err.message : "No se pudo quitar el favorito.");
    } finally {
      setRemovingKey("");
    }
  }

  return (
    <div className="favorite-model-switcher" ref={rootRef}>
      <button
        ref={triggerRef}
        className="provider-summary"
        type="button"
        aria-label={`Cambiar modelo. Actual: ${activeProviderInfo.providerName}, ${activeProviderInfo.modelLabel}`}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={popoverId}
        disabled={disabled}
        title={disabled ? "El modelo no se puede cambiar durante el procesamiento" : "Cambiar a un modelo favorito"}
        onClick={() => setIsOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setIsOpen(true);
          }
        }}
      >
        <span>{activeProviderInfo.providerName} · {activeProviderInfo.modelLabel}</span>
        <span className="provider-summary-context">{activeProviderInfo.tokenSummary}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>

      {isOpen ? (
        <div
          id={popoverId}
          className="favorite-model-popover"
          role="dialog"
          aria-label="Modelos favoritos"
          onKeyDown={handleListKeyDown}
        >
          <header>
            <span><Star size={14} fill="currentColor" aria-hidden="true" /> Favoritos</span>
            <small>{favorites.length}/10</small>
          </header>

          {isLoading ? (
            <div className="favorite-model-loading" role="status"><Loader2 className="spin" size={16} /> Cargando favoritos...</div>
          ) : favorites.length === 0 && !error ? (
            <div className="favorite-model-empty">
              <p>Todavía no tienes modelos favoritos.</p>
              <button type="button" onClick={() => { setIsOpen(false); onOpenSettings(); }}>
                <SettingsIcon size={15} aria-hidden="true" /> Abrir configuración de modelos
              </button>
            </div>
          ) : (
            <div className="favorite-model-groups">
              {groups.map((group) => (
                <section key={group.providerName} aria-label={group.providerName}>
                  <h3>{group.providerName}</h3>
                  {group.models.map((model) => {
                    const isActive = model.provider === activeProviderInfo.providerId && model.modelId === activeProviderInfo.modelId;
                    const key = `${model.provider}:${model.modelId}`;
                    const isUnavailable = !model.configured || !model.available || !model.meetsMinimumContext;
                    const isDisabled = isUnavailable || Boolean(switchingKey) || Boolean(removingKey);
                    return (
                      <div className="favorite-model-row" key={key}>
                        <button
                          className="favorite-model-option"
                          type="button"
                          aria-current={isActive ? "true" : undefined}
                          disabled={isDisabled}
                          onClick={() => void handleSelect(model)}
                        >
                          <span className="favorite-model-copy">
                            <strong>{model.modelLabel || formatModelDisplayId(model.modelId, model.provider)}</strong>
                            <small>{favoriteStatus(model)}</small>
                          </span>
                          {switchingKey === key ? <Loader2 className="spin" size={15} aria-hidden="true" /> : isActive ? <Check size={16} aria-hidden="true" /> : null}
                        </button>
                        {isUnavailable ? (
                          <button
                            className="favorite-model-remove"
                            type="button"
                            aria-label={`Quitar ${model.modelLabel} de favoritos`}
                            title="Quitar de favoritos"
                            disabled={Boolean(switchingKey) || Boolean(removingKey)}
                            onClick={() => void handleRemove(model)}
                          >
                            {removingKey === key ? <Loader2 className="spin" size={14} aria-hidden="true" /> : <StarOff size={14} aria-hidden="true" />}
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </section>
              ))}
            </div>
          )}
          {error ? <div className="favorite-model-error" role="alert">{error}</div> : null}
        </div>
      ) : null}
    </div>
  );
}

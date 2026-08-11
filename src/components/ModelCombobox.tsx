import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Search, Star } from "lucide-react";
import type { FavoriteModel, ModelOption, ProviderId } from "../api/types";
import { formatModelDisplayId } from "../utils/formatters";

export type { ModelOption, ProviderId };

type ModelComboboxProps = {
  models: ModelOption[];
  value: string;
  provider: ProviderId;
  onChange: (value: string) => void;
  favoriteModels?: FavoriteModel[];
  onToggleFavorite?: (modelId: string) => void;
  isSavingFavorite?: boolean;
  disabled?: boolean;
};

export { formatModelDisplayId };

function getModelContextTokens(model: ModelOption) {
  return model.limits?.maxInputTokens ?? model.contextTokens ?? null;
}

function getModelDetail(model: ModelOption, provider: ProviderId) {
  if (provider !== "nanogpt" || !model.id.includes("/")) return "";
  return model.id;
}

export function ModelCombobox({
  models,
  value,
  provider,
  onChange,
  favoriteModels = [],
  onToggleFavorite,
  isSavingFavorite,
  disabled
}: ModelComboboxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [showEmptyNotice, setShowEmptyNotice] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listboxId = useId();

  function handleListKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      setIsOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const choices = [...(rootRef.current?.querySelectorAll<HTMLButtonElement>(".model-option-select") || [])];
    if (!choices.length) return;
    event.preventDefault();
    const current = choices.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "ArrowDown" ? (current + 1) % choices.length : (current - 1 + choices.length) % choices.length;
    choices[next].focus();
  }

  useEffect(() => {
    function handleClick(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
        setShowEmptyNotice(false);
      }
    }

    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  useEffect(() => {
    if (models.length > 0) {
      setShowEmptyNotice(false);
      return;
    }

    if (!showEmptyNotice) return;
    const timeout = window.setTimeout(() => setShowEmptyNotice(false), 2800);
    return () => window.clearTimeout(timeout);
  }, [models.length, showEmptyNotice]);

  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => {
        const selectedEl = rootRef.current?.querySelector('[aria-current="true"]');
        if (selectedEl) {
          selectedEl.scrollIntoView({ block: "center" });
        }
      });
    }
  }, [isOpen]);

  const selected = models.find((model) => model.id === value);
  const sortedModels = useMemo(
    () =>
      [...models].sort((a, b) =>
        formatModelDisplayId(a.id, provider).localeCompare(formatModelDisplayId(b.id, provider), "es", {
          sensitivity: "base"
        })
      ),
    [models, provider]
  );

  const filteredModels = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return sortedModels;

    return sortedModels.filter((model) => `${formatModelDisplayId(model.id, provider)} ${model.id}`.toLowerCase().includes(normalizedQuery));
  }, [provider, query, sortedModels]);

  return (
    <div className="model-combobox" ref={rootRef}>
      <button
        ref={triggerRef}
        className="model-combobox-trigger"
        type="button"
        disabled={disabled}
        aria-label="Seleccionar modelo"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && models.length > 0) {
            event.preventDefault();
            setIsOpen(true);
            requestAnimationFrame(() => rootRef.current?.querySelector<HTMLButtonElement>(".model-option-select")?.focus());
          }
          if (event.key === "Escape") setIsOpen(false);
        }}
        onClick={() => {
          if (models.length === 0) {
            setIsOpen(false);
            setQuery("");
            setShowEmptyNotice(true);
            return;
          }

          setShowEmptyNotice(false);
          setIsOpen((current) => !current);
        }}
      >
        <span>{selected ? formatModelDisplayId(selected.id, provider) : "Selecciona un modelo"}</span>
        <ChevronDown size={17} />
      </button>

      {showEmptyNotice ? (
        <div className="model-combobox-notice" role="alert">
          No hay modelos con el contexto mínimo configurado.
        </div>
      ) : null}

      {isOpen ? (
        <div id={listboxId} className="model-combobox-popover" role="dialog" aria-label="Modelos disponibles" onKeyDown={handleListKeyDown}>
          <label className="model-search">
            <Search size={16} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar modelo..." autoFocus />
          </label>
          <div className="model-options">
            {filteredModels.length === 0 ? (
              <div className="model-empty">Sin resultados</div>
            ) : (
              filteredModels.map((model) => {
                const modelLabel = formatModelDisplayId(model.id, provider);
                const isFavorite = favoriteModels.some(
                  (favorite) => favorite.provider === provider && favorite.modelId === model.id
                );
                return (
                  <div className="model-option-row" key={model.id}>
                    <button
                      className="model-option-select"
                      type="button"
                      aria-current={model.id === value ? "true" : undefined}
                      tabIndex={model.id === value ? 0 : -1}
                      onClick={() => {
                        onChange(model.id);
                        setIsOpen(false);
                        setQuery("");
                      }}
                    >
                      <span className="model-option-label">
                        <span>{modelLabel}</span>
                        {getModelDetail(model, provider) ? <small>{getModelDetail(model, provider)}</small> : null}
                      </span>
                      {getModelContextTokens(model) ? (
                        <span className={`model-option-token-chip${model.id === value ? " selected" : ""}`}>
                          {Intl.NumberFormat("en-US", { notation: "compact", compactDisplay: "short" }).format(getModelContextTokens(model) || 0)}
                        </span>
                      ) : null}
                      {model.id === value ? <Check className="model-option-check" size={16} aria-hidden="true" /> : null}
                    </button>
                    {onToggleFavorite ? (
                      <button
                        className={`model-favorite-button${isFavorite ? " is-favorite" : ""}`}
                        type="button"
                        aria-label={`${isFavorite ? "Quitar" : "Añadir"} ${modelLabel} ${isFavorite ? "de" : "a"} favoritos`}
                        aria-pressed={isFavorite}
                        title={isFavorite ? "Quitar de favoritos" : "Añadir a favoritos"}
                        disabled={isSavingFavorite}
                        onClick={() => onToggleFavorite(model.id)}
                      >
                        <Star size={15} fill={isFavorite ? "currentColor" : "none"} aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

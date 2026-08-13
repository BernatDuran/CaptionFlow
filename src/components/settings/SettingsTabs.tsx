import { KeyRound, RefreshCw } from "lucide-react";
import type { Provider, ProviderId, Settings } from "../../api/types";
import { ModelCombobox, type ModelOption } from "../ModelCombobox";
import { Button } from "../ui";
import { ContextPresetCombobox, type ContextPresetOption } from "./ContextPresetCombobox";

type GeneralSettingsTabProps = {
  analyticsEnabled: boolean;
  isRestarting: boolean;
  disabled?: boolean;
  onAnalyticsToggle: (checked: boolean) => void;
  onRestart: () => void;
};

export function GeneralSettingsTab({ analyticsEnabled, isRestarting, disabled, onAnalyticsToggle, onRestart }: GeneralSettingsTabProps) {
  return (
    <>
      <div className="settings-option-card">
        <div>
          <strong>Analítica de datos</strong>
          <span>Activa el dashboard local con filtros, métricas y gráficos personalizados.</span>
        </div>
        <label className="settings-switch">
          <input type="checkbox" checked={analyticsEnabled} disabled={disabled} onChange={(event) => onAnalyticsToggle(event.target.checked)} />
          <span>Habilitar analítica de datos</span>
        </label>
      </div>

      <div className="restart-card">
        <div>
          <strong>Reiniciar configuración</strong>
          <span>Recarga el archivo .env y actualiza las claves detectadas.</span>
        </div>
        <Button type="button" onClick={onRestart} disabled={isRestarting || disabled}>
          <RefreshCw className={isRestarting ? "spin" : undefined} size={17} />
          {isRestarting ? "Reiniciando" : "Reiniciar"}
        </Button>
      </div>
    </>
  );
}

type StorageSettingsTabProps = {
  outputRootDir: string;
  disabled?: boolean;
  onChange: (value: string) => void;
};

export function StorageSettingsTab({ outputRootDir, disabled, onChange }: StorageSettingsTabProps) {
  return (
    <>
      <label className="field settings-grid-span">
        <span>Ruta raíz de almacenamiento</span>
        <input
          type="text"
          placeholder="Ej: C:\Ruta\Al\Contenido (Vacío para usar la carpeta del proyecto)"
          value={outputRootDir}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>

      <div className="settings-storage-note">
        <strong>Nota:</strong> Si cambias la ruta raíz, CaptionFlow creará automáticamente las subcarpetas necesarias en el nuevo
        destino al procesar un video. Los resultados anteriores permanecerán en su ubicación original.
      </div>
    </>
  );
}

type ModelsSettingsTabProps = {
  activeProvider?: Provider;
  contextOptions: ContextPresetOption[];
  filteredModels: ModelOption[];
  isLoadingModels: boolean;
  providers: Provider[];
  settings: Settings;
  favoriteNotice: string;
  isSavingFavorite: boolean;
  disabled?: boolean;
  onActiveProviderChange: (provider: ProviderId) => void;
  onMinimumContextChange: (value: number) => void;
  onSelectedModelChange: (model: string) => void;
  onToggleFavorite: (model: string) => void;
};

export function ModelsSettingsTab({
  activeProvider,
  contextOptions,
  filteredModels,
  isLoadingModels,
  providers,
  settings,
  favoriteNotice,
  isSavingFavorite,
  disabled,
  onActiveProviderChange,
  onMinimumContextChange,
  onSelectedModelChange,
  onToggleFavorite
}: ModelsSettingsTabProps) {
  return (
    <>
      <label className="field">
        <span>Proveedor de IA</span>
        <select disabled={disabled} value={settings.activeProvider} onChange={(event) => onActiveProviderChange(event.target.value as ProviderId)}>
          {providers.map((provider) => (
            <option key={provider.id} value={provider.id}>
              {provider.name}
            </option>
          ))}
        </select>
      </label>

      <div className="model-selection-grid">
        <label className="field">
          <span className="model-field-label">
            Modelo
            <em>{settings.favoriteModels?.length || 0}/10 favoritos</em>
          </span>
          {isLoadingModels ? (
            <div className="settings-model-loading">Cargando modelos...</div>
          ) : (
            <ModelCombobox
              key={settings.activeProvider}
              models={filteredModels}
              value={settings.selectedModels[settings.activeProvider] || ""}
              provider={settings.activeProvider}
              onChange={onSelectedModelChange}
              favoriteModels={settings.favoriteModels}
              onToggleFavorite={onToggleFavorite}
              isSavingFavorite={isSavingFavorite}
              disabled={disabled}
            />
          )}
          {favoriteNotice ? <div className="model-favorite-notice" role="status">{favoriteNotice}</div> : null}
        </label>

        <label className="minimum-context-filter-field">
          <span className="minimum-context-filter-label">Contexto mínimo del modelo</span>
          <ContextPresetCombobox
            value={settings.minimumModelContextTokens ?? 0}
            options={contextOptions}
            onChange={onMinimumContextChange}
            disabled={disabled}
          />
        </label>
      </div>

      <div className={activeProvider?.configured ? "key-status ready" : "key-status missing"}>
        <KeyRound size={18} />
        <span>{activeProvider?.configured ? "API key detectada en backend" : "API key no configurada en .env"}</span>
      </div>

    </>
  );
}

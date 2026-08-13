import { useId } from "react";
import { AlertCircle, X } from "lucide-react";
import type { Batch, Settings } from "../api/types";
import { useSettingsModal } from "../hooks/useSettingsModal";
import { ModalShell } from "./ModalShell";
import { PromptsSettings } from "./PromptsSettings";
import { DownloadsSettings } from "./DownloadsSettings";
import { BatchProcessingSettings } from "./BatchProcessingSettings";
import { IconButton, Tabs } from "./ui";
import { SETTINGS_TABS } from "./settings/constants";
import { SettingsDialogs } from "./settings/SettingsDialogs";
import { SettingsFooter } from "./settings/SettingsFooter";
import { GeneralSettingsTab, ModelsSettingsTab, StorageSettingsTab } from "./settings/SettingsTabs";
import type { SettingsTab } from "./settings/constants";

type SettingsModalProps = {
  onClose: () => void;
  onPromptsChanged?: () => void;
  onSettingsChanged?: (settings: Settings) => void;
  onBatchFinished?: (batch: Batch) => void;
  initialTab?: SettingsTab;
};

export function SettingsModal({ onClose, onPromptsChanged, onSettingsChanged, onBatchFinished, initialTab }: SettingsModalProps) {
  const titleId = useId();
  const settingsModal = useSettingsModal({ onSettingsChanged, initialTab });
  const visibleTabs = SETTINGS_TABS.filter((tab) => tab.id !== "batch" || settingsModal.settings?.activeProvider === "nanogpt");

  return (
    <ModalShell className="settings-modal" labelledBy={titleId} onClose={onClose}>
      <header className="modal-header settings-modal-header">
        <div className="settings-modal-heading">
          <h2 id={titleId}>Configuración</h2>
          <Tabs items={visibleTabs} value={settingsModal.activeTab} onChange={settingsModal.setActiveTab} />
        </div>
        <IconButton type="button" aria-label="Cerrar configuración" onClick={onClose}>
          <X size={20} />
        </IconButton>
      </header>

      <div
        className="settings-modal-body"
        id={`${settingsModal.activeTab}-panel`}
        role="tabpanel"
        aria-labelledby={`${settingsModal.activeTab}-tab`}
        tabIndex={0}
      >
        {settingsModal.activeTab === "prompts" ? (
          <PromptsSettings onPromptsChanged={() => onPromptsChanged?.()} />
        ) : settingsModal.activeTab === "batch" && settingsModal.settings ? (
          <BatchProcessingSettings
            models={settingsModal.filteredModels}
            favoriteModels={settingsModal.settings.favoriteModels || []}
            selectedModel={settingsModal.settings.selectedModels.nanogpt}
            isLoadingModels={settingsModal.isLoadingModels}
            onBatchFinished={onBatchFinished}
          />
        ) : settingsModal.activeTab === "downloads" ? (
          <DownloadsSettings />
        ) : (
          <div className="settings-scroll">
            {settingsModal.isLoadingSettings ? (
              <div className="settings-loading">Cargando configuración...</div>
            ) : settingsModal.settings ? (
              <div className="settings-grid">
                {settingsModal.activeTab === "general" ? (
                  <GeneralSettingsTab
                    analyticsEnabled={Boolean(settingsModal.settings.analyticsEnabled)}
                    isRestarting={settingsModal.isRestarting}
                    onAnalyticsToggle={settingsModal.handleAnalyticsToggle}
                    onRestart={() => void settingsModal.handleRestart()}
                  />
                ) : settingsModal.activeTab === "storage" ? (
                  <StorageSettingsTab
                    outputRootDir={settingsModal.settings.outputRootDir || ""}
                    onChange={(outputRootDir) => settingsModal.updateSettings({ outputRootDir })}
                  />
                ) : (
                  <ModelsSettingsTab
                    activeProvider={settingsModal.activeProvider}
                    contextOptions={settingsModal.contextOptions}
                    filteredModels={settingsModal.filteredModels}
                    favoriteNotice={settingsModal.favoriteNotice}
                    isSavingFavorite={settingsModal.isSavingFavorite}
                    isLoadingModels={settingsModal.isLoadingModels}
                    providers={settingsModal.providers}
                    settings={settingsModal.settings}
                    onActiveProviderChange={settingsModal.setActiveProvider}
                    onMinimumContextChange={(minimumModelContextTokens) => settingsModal.updateSettings({ minimumModelContextTokens })}
                    onSelectedModelChange={settingsModal.setSelectedModel}
                    onToggleFavorite={(model) => void settingsModal.toggleFavoriteModel(model)}
                  />
                )}
              </div>
            ) : null}

            {settingsModal.error ? (
              <div className="error-message compact settings-error" role="alert">
                <AlertCircle size={18} />
                <span>{settingsModal.error}</span>
              </div>
            ) : null}

            <SettingsFooter
              canSave={Boolean(settingsModal.settings)}
              restarted={settingsModal.restarted}
              saved={settingsModal.saved}
              onClose={onClose}
              onSave={() => void settingsModal.handleSave()}
            />
          </div>
        )}
      </div>

      <SettingsDialogs
        isAnalyticsConfirmOpen={settingsModal.isAnalyticsConfirmOpen}
        onCloseAnalyticsConfirm={() => settingsModal.setIsAnalyticsConfirmOpen(false)}
        onConfirmAnalyticsEnabled={() => void settingsModal.confirmAnalyticsEnabled()}
      />
    </ModalShell>
  );
}

import { BarChart3 } from "lucide-react";
import { ConfirmModal } from "../ModalShell";
import { Button } from "../ui";

type SettingsDialogsProps = {
  isAnalyticsConfirmOpen: boolean;
  onCloseAnalyticsConfirm: () => void;
  onConfirmAnalyticsEnabled: () => void;
};

export function SettingsDialogs({
  isAnalyticsConfirmOpen,
  onCloseAnalyticsConfirm,
  onConfirmAnalyticsEnabled
}: SettingsDialogsProps) {
  return (
    <>
      {isAnalyticsConfirmOpen ? (
        <ConfirmModal
          nested
          className="analytics-confirm-modal"
          title={
            <>
              <span className="process-confirm-icon" aria-hidden="true">
                <BarChart3 size={18} />
              </span>
              Habilitar analítica
            </>
          }
          onClose={onCloseAnalyticsConfirm}
          actions={
            <>
              <Button type="button" onClick={onCloseAnalyticsConfirm}>
                Cancelar
              </Button>
              <Button variant="subtle" compact type="button" onClick={onConfirmAnalyticsEnabled}>
                Habilitar
              </Button>
            </>
          }
        >
          <p>
            CaptionFlow usará los metadatos locales de resultados, documentos y diagramas para construir dashboards. No se enviarán
            datos a servicios externos.
          </p>
        </ConfirmModal>
      ) : null}
    </>
  );
}

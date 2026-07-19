import { Check } from "lucide-react";
import { Button } from "../ui";

type SettingsFooterProps = {
  canSave: boolean;
  restarted: boolean;
  saved: boolean;
  onClose: () => void;
  onSave: () => void;
};

export function SettingsFooter({ canSave, restarted, saved, onClose, onSave }: SettingsFooterProps) {
  return (
    <footer className="modal-footer settings-modal-footer">
      {saved ? (
        <span className="saved-indicator">
          <Check size={17} />
          Guardado
        </span>
      ) : null}
      {restarted ? (
        <span className="saved-indicator">
          <Check size={17} />
          Reiniciado
        </span>
      ) : null}
      <Button type="button" onClick={onClose}>
        Cerrar
      </Button>
      <Button variant="subtle" compact type="button" onClick={onSave} disabled={!canSave}>
        Guardar
      </Button>
    </footer>
  );
}

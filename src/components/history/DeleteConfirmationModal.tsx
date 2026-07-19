import { Button } from "../ui";
import { ConfirmModal } from "../ModalShell";
import type { DeleteTarget } from "./types";

type DeleteConfirmationModalProps = {
  deleteError: string;
  deleteTarget: DeleteTarget | null;
  description: string;
  isDeleting: boolean;
  subject: string;
  title: string;
  onCancel: () => void;
  onConfirm: () => void;
};

export function DeleteConfirmationModal({
  deleteError,
  deleteTarget,
  description,
  isDeleting,
  subject,
  title,
  onCancel,
  onConfirm
}: DeleteConfirmationModalProps) {
  if (!deleteTarget) return null;

  return (
    <ConfirmModal
      title={title}
      className="deletion-confirm-modal"
      onClose={() => {
        if (!isDeleting) onCancel();
      }}
      actions={
        <>
          <Button compact type="button" onClick={onCancel} disabled={isDeleting}>
            Cancelar
          </Button>
          <Button compact variant="danger" type="button" onClick={onConfirm} disabled={isDeleting}>
            {isDeleting ? "Eliminando" : "Eliminar"}
          </Button>
        </>
      }
    >
      <div className="deletion-confirm-copy">
        <p>{subject}</p>
        <small>{description}</small>
        {deleteError ? <div className="error-message compact deletion-error" role="alert">{deleteError}</div> : null}
      </div>
    </ConfirmModal>
  );
}

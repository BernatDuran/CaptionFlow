import { AlertTriangle, CopyX, Loader2, RefreshCw } from "lucide-react";
import type { BatchPreviewResponse } from "../../api/types";
import { ConfirmModal } from "../ModalShell";
import { Button } from "../ui";

type BatchExistingResultsDialogProps = {
  preview: BatchPreviewResponse;
  isActing: boolean;
  onCancel: () => void;
  onSkip: () => void;
  onReprocess: () => void;
};

export function BatchExistingResultsDialog({ preview, isActing, onCancel, onSkip, onReprocess }: BatchExistingResultsDialogProps) {
  const visibleConflicts = preview.conflicts.slice(0, 8);
  const hidden = preview.conflicts.length - visibleConflicts.length;
  return (
    <ConfirmModal
      nested
      className="batch-existing-results-modal"
      backdropClassName="batch-existing-results-backdrop"
      onClose={onCancel}
      title={<span className="batch-existing-results-title"><AlertTriangle size={21} /> Combinaciones ya procesadas</span>}
      actions={
        <>
          <Button type="button" onClick={onCancel} disabled={isActing}>Cancelar</Button>
          <Button type="button" onClick={onSkip} disabled={isActing}>
            {isActing ? <Loader2 className="spin" size={16} /> : <CopyX size={16} />} Omitir existentes
          </Button>
          <Button variant="primary" type="button" onClick={onReprocess} disabled={isActing}>
            {isActing ? <Loader2 className="spin" size={16} /> : <RefreshCw size={16} />} Reprocesar igualmente
          </Button>
        </>
      }
    >
      <p>
        <strong>{preview.existingCombinations} de {preview.totalCombinations}</strong> combinaciones vídeo–modelo–prompt ya existen en CaptionFlow.
        Puedes generar documentos nuevos o continuar omitiéndolas para no duplicar ni llamar de nuevo a NanoGPT.
      </p>
      <div className="batch-existing-summary">
        <span><strong>{preview.newCombinations}</strong> nuevas</span>
        <span><strong>{preview.existingCombinations}</strong> existentes</span>
      </div>
      <div className="batch-existing-list" aria-label="Combinaciones existentes detectadas">
        {visibleConflicts.map((conflict) => (
          <div key={`${conflict.videoId}-${conflict.modelId}-${conflict.promptId}`}>
            <strong title={conflict.videoTitle}>{conflict.videoTitle}</strong>
            <span>{conflict.modelId} · {conflict.promptName}</span>
            {conflict.existingDocuments > 1 ? <em>{conflict.existingDocuments} documentos existentes</em> : null}
          </div>
        ))}
        {hidden > 0 ? <small>Y {hidden} combinaciones más…</small> : null}
      </div>
      <p className="batch-existing-note">Ninguna opción sobrescribe los documentos existentes.</p>
    </ConfirmModal>
  );
}

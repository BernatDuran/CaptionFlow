import { AlertTriangle, Ban, CheckCircle2, CircleAlert } from "lucide-react";
import type { Batch } from "../api/types";
import type { ProcessConfirmation } from "../hooks/useProcessJob";
import { ConfirmModal } from "./ModalShell";
import { Button } from "./ui";

export function getBatchCompletionSummary(batch: Batch) {
  const { completed, failed, cancelled, total } = batch.counts;
  const skipped = batch.counts.skipped || 0;
  if (batch.status === "cancelled") {
    return {
      title: "Lote cancelado",
      tone: "cancelled" as const,
      message: `El lote se ha cancelado: ${completed} de ${total} documentos completados${skipped > 0 ? `, ${skipped} omitidos` : ""}${failed > 0 ? `, ${failed} con error` : ""}${cancelled > 0 ? ` y ${cancelled} cancelados` : ""}.`
    };
  }
  if (batch.status === "partial" || failed > 0) {
    return {
      title: "Lote terminado con incidencias",
      tone: "warning" as const,
      message: `Proceso terminado: ${completed} de ${total} documentos completados${skipped > 0 ? `, ${skipped} omitidos` : ""} y ${failed} con error${cancelled > 0 ? `; ${cancelled} cancelados` : ""}.`
    };
  }
  if (skipped > 0) {
    return {
      title: completed > 0 ? "Lote completado sin duplicados" : "No había documentos nuevos",
      tone: "success" as const,
      message: completed > 0
        ? `Proceso terminado: ${completed} documentos nuevos completados y ${skipped} combinaciones existentes omitidas.`
        : `No se ha reprocesado ningún documento: las ${skipped} combinaciones seleccionadas ya existían.`
    };
  }
  return {
    title: "Lote completado",
    tone: "success" as const,
    message: `Todo listo: se han completado correctamente los ${total} documentos, sin incidencias.`
  };
}

type BatchCompletionDialogProps = {
  batch: Batch | null;
  onClose: () => void;
  onViewDetails: () => void;
};

export function BatchCompletionDialog({ batch, onClose, onViewDetails }: BatchCompletionDialogProps) {
  if (!batch) return null;
  const summary = getBatchCompletionSummary(batch);
  const Icon = summary.tone === "success" ? CheckCircle2 : summary.tone === "warning" ? CircleAlert : Ban;

  return (
    <ConfirmModal
      title={
        <span className={`batch-completion-title is-${summary.tone}`}>
          <Icon size={21} aria-hidden="true" />
          {summary.title}
        </span>
      }
      actions={
        <>
          <Button type="button" onClick={onClose}>Cerrar</Button>
          <Button variant="primary" type="button" onClick={onViewDetails}>Ver detalles</Button>
        </>
      }
      className={`batch-completion-modal is-${summary.tone}`}
      backdropClassName="batch-completion-backdrop"
      onClose={onClose}
    >
      <p className="batch-completion-message">{summary.message}</p>
      <div className="batch-completion-counts" aria-label="Estado de los documentos del lote">
        <span><strong>{batch.counts.completed}</strong> completados</span>
        <span><strong>{batch.counts.failed}</strong> con error</span>
        <span><strong>{batch.counts.cancelled}</strong> cancelados</span>
        {batch.counts.skipped ? <span><strong>{batch.counts.skipped}</strong> omitidos</span> : null}
      </div>
    </ConfirmModal>
  );
}

type DiagramChoice = {
  filename: string;
  promptId: string;
} | null;

type ProcessConfirmationDialogProps = {
  confirmation: ProcessConfirmation | null;
  onCancel: () => void;
  onConfirm: () => void;
};

export function ProcessConfirmationDialog({ confirmation, onCancel, onConfirm }: ProcessConfirmationDialogProps) {
  if (!confirmation) return null;

  return (
    <ConfirmModal
      title={
        <>
          <span className="process-confirm-icon" aria-hidden="true">
            <AlertTriangle size={18} />
          </span>
          {confirmation.title}
        </>
      }
      actions={
        <>
          <Button type="button" onClick={onCancel}>
            Cancelar
          </Button>
          <Button variant="subtle" type="button" onClick={onConfirm}>
            {confirmation.primaryLabel}
          </Button>
        </>
      }
      className="process-confirm-modal"
      onClose={onCancel}
    >
      <div className="process-confirm-copy">
        <p>{confirmation.message}</p>
      </div>
    </ConfirmModal>
  );
}

type ExistingDiagramConfirmDialogProps = {
  choice: DiagramChoice;
  onCancel: () => void;
  onGenerateNew: (choice: NonNullable<DiagramChoice>) => void;
  onOpenExisting: (choice: NonNullable<DiagramChoice>) => void;
};

export function ExistingDiagramConfirmDialog({ choice, onCancel, onGenerateNew, onOpenExisting }: ExistingDiagramConfirmDialogProps) {
  if (!choice) return null;

  return (
    <ConfirmModal
      title="Diagrama ya generado"
      actions={
        <>
          <Button type="button" onClick={onCancel}>
            Cancelar
          </Button>
          <Button type="button" onClick={() => onOpenExisting(choice)}>
            Abrir existente
          </Button>
          <Button variant="subtle" type="button" onClick={() => onGenerateNew(choice)}>
            Generar nuevo
          </Button>
        </>
      }
      onClose={onCancel}
    >
      <p>Este documento ya tiene un diagrama guardado. Puedes abrir el existente o generar uno nuevo.</p>
    </ConfirmModal>
  );
}

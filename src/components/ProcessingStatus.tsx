import { CheckCircle2, CircleDashed, Loader2, XCircle } from "lucide-react";

export type StatusStep = string;

type ProcessingStatusProps = {
  status: StatusStep | "Completado" | "Error" | "";
  isProcessing: boolean;
  onCancel?: () => void;
  canRetry?: boolean;
  isCancelling?: boolean;
  onRetry?: () => void;
  retryLabel?: string;
  onAbandon?: () => void;
};

export function ProcessingStatus({ status, isProcessing, onCancel, canRetry, isCancelling, onRetry, retryLabel, onAbandon }: ProcessingStatusProps) {
  if (!status) {
    return (
      <div className="status-line idle">
        <CircleDashed size={18} />
        <span>Listo para procesar</span>
      </div>
    );
  }

  if (status === "Completado") {
    return (
      <div className="status-line complete">
        <CheckCircle2 size={18} />
        <span>Completado</span>
      </div>
    );
  }

  if (status === "Error") {
    return (
      <div className="status-line failed">
        <XCircle size={18} />
        <span>Error</span>
      </div>
    );
  }

  if (status === "Interrumpido" || status === "Error recuperable" || status === "Sin conexion") {
    return (
      <div className="status-line failed processing-status-active" role="status">
        <div className="processing-status-main">
          <XCircle size={18} />
          <span>{status}</span>
        </div>
        <small>{status === "Sin conexion" ? "El proceso puede continuar en el servidor aunque dejes de seguirlo." : "El trabajo conserva los datos necesarios para volver a intentarlo."}</small>
        <div className="processing-status-actions">
          {canRetry && onRetry ? (
            <button className="primary-button small-action-button" type="button" onClick={onRetry}>
              {retryLabel || "Reintentar proceso"}
            </button>
          ) : null}
          {status === "Sin conexion" && onAbandon ? (
            <button className="secondary-button small-action-button" type="button" onClick={onAbandon}>
              Dejar de esperar
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="status-line active processing-status-active">
      <div className="processing-status-main">
        {isProcessing ? <Loader2 className="spin" size={18} /> : <CircleDashed size={18} />}
        <span>{status}</span>
      </div>
      {isProcessing && (
        <small>El proceso puede tardar un par de minutos</small>
      )}
      {isProcessing && onCancel ? (
        <button className="secondary-button small-action-button" type="button" onClick={onCancel} disabled={isCancelling}>
          {isCancelling ? "Cancelando..." : "Cancelar proceso"}
        </button>
      ) : null}
    </div>
  );
}

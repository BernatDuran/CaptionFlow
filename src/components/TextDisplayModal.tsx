import { useId, useState, type ReactNode } from "react";
import { AlertCircle, Check, Copy, Download } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { DownloadModal, type DownloadType } from "./DownloadModal";
import { ModalHeader, ModalShell } from "./ModalShell";
import { Button } from "./ui";

interface TextDisplayModalProps {
  title: string;
  subtitle?: string;
  chips?: ReactNode[];
  content: string;
  onClose: () => void;
  downloadUrl?: string;
  downloadAction?: DownloadType;
  onDownloadTxt?: () => void;
  enableCopy?: boolean;
  isMarkdown?: boolean;
}

export function TextDisplayModal({
  title,
  subtitle,
  chips,
  content,
  onClose,
  downloadUrl,
  downloadAction,
  onDownloadTxt,
  enableCopy,
  isMarkdown
}: TextDisplayModalProps) {
  const titleId = useId();
  const descriptionId = useId();
  const [copyStatus, setCopyStatus] = useState<"idle" | "success" | "error">("idle");
  const [isDownloadModalOpen, setIsDownloadModalOpen] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(content);
      setCopyStatus("success");
    } catch {
      setCopyStatus("error");
    }
    window.setTimeout(() => setCopyStatus("idle"), 2400);
  }

  return (
    <ModalShell className="confirm-modal text-display-modal" labelledBy={titleId} describedBy={descriptionId} onClose={onClose}>
      <ModalHeader
        title={title}
        subtitle={subtitle ? <span id={descriptionId}>{subtitle}</span> : undefined}
        titleId={titleId}
        onClose={onClose}
        className="text-display-header"
      >
        <div className="text-display-actions">
          {enableCopy ? (
            <Button className="small-action-button" type="button" onClick={handleCopy}>
              {copyStatus === "success" ? <Check size={15} /> : copyStatus === "error" ? <AlertCircle size={15} /> : <Copy size={15} />}
              {copyStatus === "success" ? "Copiado" : copyStatus === "error" ? "No se pudo copiar" : "Copiar"}
            </Button>
          ) : null}
          {onDownloadTxt ? (
            <Button className="small-action-button" type="button" onClick={() => setIsDownloadModalOpen(true)}>
              <Download size={15} />
              Descargar .txt
            </Button>
          ) : null}
        </div>
      </ModalHeader>

      {copyStatus === "error" ? <p className="copy-feedback-error" role="alert">El navegador ha rechazado el acceso al portapapeles.</p> : null}

      {chips && chips.length > 0 ? (
        <div className="text-display-chips">
          {chips.map((chip, index) => (
            <span key={index} className="group-chip">
              {chip}
            </span>
          ))}
        </div>
      ) : null}

      <div className={`text-display-content${isMarkdown ? " is-markdown" : ""}`}>
        {isMarkdown ? (
          <article className="markdown-preview text-display-markdown">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
          </article>
        ) : (
          content
        )}
      </div>

      <div className="confirm-actions text-display-footer">
        <Button variant="subtle" type="button" onClick={onClose}>
          Cerrar
        </Button>
      </div>

      <DownloadModal
        isOpen={isDownloadModalOpen}
        type={downloadAction || "txt"}
        url={downloadUrl || null}
        onConfirm={onDownloadTxt || (() => undefined)}
        onCancel={() => setIsDownloadModalOpen(false)}
      />
    </ModalShell>
  );
}

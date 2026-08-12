import { Download, FolderArchive } from "lucide-react";
import { useState } from "react";
import { BulkDownloadModal } from "./downloads/BulkDownloadModal";
import { Button } from "./ui";

export function DownloadsSettings() {
  const [isBulkDownloadOpen, setIsBulkDownloadOpen] = useState(false);

  return (
    <div className="downloads-settings">
      <section className="downloads-settings-card">
        <div className="downloads-settings-icon" aria-hidden="true"><FolderArchive size={24} /></div>
        <div className="downloads-settings-copy">
          <strong>Exportación de biblioteca</strong>
          <span>Selecciona vídeos, documentos procesados y prompts para descargarlos en un único ZIP estructurado.</span>
        </div>
        <Button type="button" variant="primary" onClick={() => setIsBulkDownloadOpen(true)}>
          <Download size={17} /> Descarga múltiple
        </Button>
      </section>

      {isBulkDownloadOpen ? <BulkDownloadModal onClose={() => setIsBulkDownloadOpen(false)} /> : null}
    </div>
  );
}

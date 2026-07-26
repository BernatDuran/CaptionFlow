import { ChevronDown, ChevronRight, ClipboardPaste, ExternalLink, Eye, GitFork, Trash2 } from "lucide-react";
import type { DiagramPromptOption, HistoryItem } from "../../api/types";
import { formatVideoDuration } from "../../utils/formatters";
import { DocumentActions } from "../DocumentActions";
import { formatDate, formatDuration, formatModel, formatOutputWords, formatTranscriptWords } from "./historyUtils";
import { HistoryModelBadge, TruncatedPromptName, TruncatedVideoTitle } from "./HistoryTextBadges";
import type { HistoryGroup as HistoryGroupType } from "./types";

type HistoryGroupProps = {
  diagramFilename?: string;
  diagramPrompts: DiagramPromptOption[];
  group: HistoryGroupType;
  isActiveVideo?: boolean;
  isExpanded: boolean;
  onDeleteDiagram: (filename: string, prompt: DiagramPromptOption) => void;
  onDeleteResult: (item: HistoryItem) => void;
  onDeleteVideo: (group: HistoryGroupType) => void;
  onDiagram: (filename: string, promptId: string, mode?: "confirm" | "generate") => void;
  onOpen: (filename: string) => void;
  onToggle: (videoId: string) => void;
  onUseVideoUrl?: (url: string) => void;
  onViewTranscript?: (filename: string) => void;
};

export function HistoryGroup({
  diagramFilename,
  diagramPrompts,
  group,
  isActiveVideo = false,
  isExpanded,
  onDeleteDiagram,
  onDeleteResult,
  onDeleteVideo,
  onDiagram,
  onOpen,
  onToggle,
  onUseVideoUrl,
  onViewTranscript
}: HistoryGroupProps) {
  const hasVideoUrl = group.videoId.startsWith("http");

  return (
    <div className={`history-group${isActiveVideo ? " is-active-video" : ""}`} data-active-video={isActiveVideo || undefined}>
      <div className="history-group-header">
        <button
          className="history-group-toggle"
          type="button"
          aria-current={isActiveVideo ? "true" : undefined}
          aria-expanded={isExpanded}
          onClick={() => onToggle(group.videoId)}
        >
          <span className="history-group-title">
            {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            <TruncatedVideoTitle value={group.title} />
          </span>
          <span className="history-group-meta">
            {group.channelName ? <span className="channel-badge">{group.channelName}</span> : null}
            {formatVideoDuration(group.items[0]) ? <span className="group-chip group-chip-video">Vídeo: {formatVideoDuration(group.items[0])}</span> : null}
            {group.items[0].transcriptWords ? <span className="group-chip group-chip-words">{formatTranscriptWords(group.items[0].transcriptWords)}</span> : null}
            <span className="count-badge group-chip-docs">{group.items.length} doc.</span>
          </span>
        </button>
        <div className="history-group-actions">
          {hasVideoUrl ? (
            <>
              <button
                className="history-group-action-button"
                type="button"
                title="Cargar URL en el formulario"
                aria-label={`Cargar URL de ${group.title} en el formulario`}
                onClick={() => onUseVideoUrl?.(group.videoId)}
              >
                <ClipboardPaste size={12} />
              </button>
              <a
                href={group.videoId}
                target="_blank"
                rel="noreferrer"
                title="Abrir video de YouTube"
                className="history-group-action-button history-external-link"
                aria-label={`Abrir video ${group.title} en YouTube`}
              >
                <ExternalLink size={12} />
              </a>
            </>
          ) : null}
          <button
            className="history-group-action-button history-group-delete"
            type="button"
            title="Eliminar video del historial"
            aria-label={`Eliminar video ${group.title}`}
            onClick={() => onDeleteVideo(group)}
          >
            <Trash2 size={12} />
          </button>
        </div>
      </div>

      {isExpanded ? (
        <div className="history-group-content">
          {group.items.map((item) => (
            <HistoryExecutionRow
              key={item.filename}
              diagramFilename={diagramFilename}
              diagramPrompts={diagramPrompts}
              item={item}
              onDeleteDiagram={onDeleteDiagram}
              onDeleteResult={onDeleteResult}
              onDiagram={onDiagram}
              onOpen={onOpen}
              onViewTranscript={onViewTranscript}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

type HistoryExecutionRowProps = {
  diagramFilename?: string;
  diagramPrompts: DiagramPromptOption[];
  item: HistoryItem;
  onDeleteDiagram: (filename: string, prompt: DiagramPromptOption) => void;
  onDeleteResult: (item: HistoryItem) => void;
  onDiagram: (filename: string, promptId: string, mode?: "confirm" | "generate") => void;
  onOpen: (filename: string) => void;
  onViewTranscript?: (filename: string) => void;
};

function HistoryExecutionRow({
  diagramFilename,
  diagramPrompts,
  item,
  onDeleteDiagram,
  onDeleteResult,
  onDiagram,
  onOpen,
  onViewTranscript
}: HistoryExecutionRowProps) {
  const diagramCount = item.diagramCount || (item.hasDiagram ? 1 : 0);
  const diagramChipText = diagramCount > 1 ? `+${diagramCount - 1}` : item.diagramLabel || "Generado";

  return (
    <article className="history-item nested">
      <button className="history-open" type="button" aria-label={`Abrir ${item.promptName || item.title}`} onClick={() => onOpen(item.filename)}>
        <Eye size={14} />
      </button>
      <div className="history-copy">
        <TruncatedPromptName value={item.promptName || item.title} />
        <small className="nested-chips">
          <span className="history-doc-chip">{formatDate(item.createdAt)}</span>
          {item.outputWords ? <span className="history-doc-chip history-doc-chip-output">{formatOutputWords(item.outputWords)}</span> : null}
          {item.usageTotals?.all.durationMs ? <span className="history-doc-chip history-doc-chip-duration">{formatDuration(item.usageTotals.all.durationMs)}</span> : null}
          {item.model ? <HistoryModelBadge value={formatModel(item.model)} /> : null}
          {item.hasDiagram ? (
            <span className="history-doc-chip" title="Este documento ya tiene un diagrama generado">
              <GitFork size={12} />
              {diagramChipText}
            </span>
          ) : null}
        </small>
      </div>
      <DocumentActions
        filename={item.filename}
        downloadUrl={item.downloadUrl}
        pdfUrl={item.pdfUrl}
        diagramPrompts={diagramPrompts}
        onOpen={onOpen}
        onDiagram={onDiagram}
        onTranscript={onViewTranscript}
        hasDiagram={item.hasDiagram}
        existingDiagramKind={item.diagramKind}
        existingDiagramKinds={item.diagramKinds}
        aiRuns={item.aiRuns}
        disabled={diagramFilename === item.filename}
        onDeleteResult={() => onDeleteResult(item)}
        onDeleteDiagram={onDeleteDiagram}
      />
    </article>
  );
}

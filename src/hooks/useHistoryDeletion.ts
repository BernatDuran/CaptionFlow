import { useMemo, useState } from "react";
import { apiFetch } from "../api/client";
import type { DiagramPromptOption, HistoryItem } from "../api/types";
import type { DeleteTarget, HistoryGroup } from "../components/history/types";

type UseHistoryDeletionInput = {
  onHistoryChanged?: () => void | Promise<void>;
};

export function useHistoryDeletion({ onHistoryChanged }: UseHistoryDeletionInput = {}) {
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  function requestDeleteVideo(group: Pick<HistoryGroup, "title" | "items">) {
    setDeleteError("");
    setDeleteTarget({
      type: "video",
      title: group.title,
      filenames: group.items.map((item) => item.filename),
      resultCount: group.items.length,
      diagramCount: group.items.reduce((total, item) => total + (item.diagramCount || (item.hasDiagram ? 1 : 0)), 0)
    });
  }

  function requestDeleteResult(item: HistoryItem) {
    setDeleteError("");
    setDeleteTarget({
      type: "result",
      item,
      diagramCount: item.diagramCount || (item.hasDiagram ? 1 : 0)
    });
  }

  function requestDeleteDiagram(filename: string, prompt: DiagramPromptOption) {
    setDeleteError("");
    setDeleteTarget({ type: "diagram", filename, prompt });
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setIsDeleting(true);
    setDeleteError("");

    try {
      if (deleteTarget.type === "video") {
        await apiFetch("/api/history/videos", {
          method: "DELETE",
          json: { filenames: deleteTarget.filenames }
        });
      } else if (deleteTarget.type === "result") {
        await apiFetch(`/api/results/${encodeURIComponent(deleteTarget.item.filename)}`, { method: "DELETE" });
      } else {
        await apiFetch(`/api/results/${encodeURIComponent(deleteTarget.filename)}/diagrams`, {
          method: "DELETE",
          json: { promptId: deleteTarget.prompt.id, diagramKind: deleteTarget.prompt.diagramType }
        });
      }

      setDeleteTarget(null);
      await onHistoryChanged?.();
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "No se pudo eliminar el registro.");
    } finally {
      setIsDeleting(false);
    }
  }

  const copy = useMemo(() => {
    const title =
      deleteTarget?.type === "video"
        ? "Eliminar video"
        : deleteTarget?.type === "result"
          ? "Eliminar ejecucion"
          : "Eliminar diagrama";
    const description =
      deleteTarget?.type === "video"
        ? `Se eliminaran ${deleteTarget.resultCount} ejecucion(es), ${deleteTarget.diagramCount} diagrama(s) y la transcripcion asociada si no queda referenciada por otro resultado.`
        : deleteTarget?.type === "result"
          ? `Se eliminara este resumen, su Markdown, sus metadatos con el prompt usado y ${deleteTarget.diagramCount} diagrama(s) asociado(s). Si la transcripcion queda sin uso, tambien se eliminara.`
          : deleteTarget
            ? `Se eliminara solamente el diagrama "${deleteTarget.prompt.name}". El resumen y el video se conservaran.`
            : "";
    const subject =
      deleteTarget?.type === "video"
        ? deleteTarget.title
        : deleteTarget?.type === "result"
          ? deleteTarget.item.promptName || deleteTarget.item.title
          : deleteTarget?.prompt.name || "";

    return { description, subject, title };
  }, [deleteTarget]);

  return {
    confirmDelete,
    deleteError,
    deleteTarget,
    isDeleting,
    requestDeleteDiagram,
    requestDeleteResult,
    requestDeleteVideo,
    setDeleteTarget,
    ...copy
  };
}

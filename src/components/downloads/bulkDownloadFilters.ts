import type { BulkDownloadVideo } from "../../api/types";

export type BulkDownloadFilters = {
  channel: string;
  month: string;
  model: string;
  promptId: string;
  documentCount: string;
};

export const EMPTY_BULK_DOWNLOAD_FILTERS: BulkDownloadFilters = {
  channel: "",
  month: "",
  model: "",
  promptId: "",
  documentCount: ""
};

export function filterBulkDownloadVideos(videos: BulkDownloadVideo[], filters: BulkDownloadFilters) {
  return videos.flatMap((video) => {
    if (filters.channel && video.channelName !== filters.channel) return [];
    if (filters.month && !video.processedAt?.startsWith(filters.month)) return [];
    if (filters.documentCount && video.documents.length !== Number(filters.documentCount)) return [];

    const documents = video.documents.filter((document) => {
      if (filters.model && document.model !== filters.model) return false;
      if (filters.promptId && document.promptId !== filters.promptId) return false;
      return true;
    });
    const hasDocumentFilter = Boolean(filters.model || filters.promptId);
    if (hasDocumentFilter && documents.length === 0) return [];
    return [{ ...video, documents }];
  });
}

export function bulkDownloadFilterOptions(videos: BulkDownloadVideo[]) {
  const unique = (values: Array<string | undefined>) =>
    [...new Set(values.filter((value): value is string => Boolean(value)))].sort((a, b) =>
      a.localeCompare(b, "es", { sensitivity: "base" })
    );

  const prompts = new Map<string, { id: string; name: string; code: string }>();
  for (const document of videos.flatMap((video) => video.documents)) {
    if (!prompts.has(document.promptId)) {
      prompts.set(document.promptId, { id: document.promptId, name: document.promptName, code: document.promptCode });
    }
  }

  return {
    channels: unique(videos.map((video) => video.channelName)),
    months: unique(videos.map((video) => video.processedAt?.slice(0, 7))).reverse(),
    models: unique(videos.flatMap((video) => video.documents.map((document) => document.model))),
    documentCounts: [...new Set(videos.map((video) => video.documents.length))].sort((a, b) => a - b),
    prompts: [...prompts.values()].sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }))
  };
}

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

function filterByQuery(videos: BulkDownloadVideo[], query: string) {
  const normalizedQuery = query.trim().toLocaleLowerCase("es");
  if (!normalizedQuery) return videos;
  return videos.filter((video) =>
    [video.title, video.channelName, video.videoUrl]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase("es")
      .includes(normalizedQuery)
  );
}

export function bulkDownloadFilterOptions(
  videos: BulkDownloadVideo[],
  filters: BulkDownloadFilters = EMPTY_BULK_DOWNLOAD_FILTERS,
  query = ""
) {
  const unique = (values: Array<string | undefined>) =>
    [...new Set(values.filter((value): value is string => Boolean(value)))].sort((a, b) =>
      a.localeCompare(b, "es", { sensitivity: "base" })
    );

  const queriedVideos = filterByQuery(videos, query);
  const scopedVideos = (excludedKey: keyof BulkDownloadFilters) =>
    filterBulkDownloadVideos(queriedVideos, { ...filters, [excludedKey]: "" });

  const channelVideos = scopedVideos("channel");
  const monthVideos = scopedVideos("month");
  const modelVideos = scopedVideos("model");
  const promptVideos = scopedVideos("promptId");
  const documentCountVideos = scopedVideos("documentCount");
  const prompts = new Map<string, { id: string; name: string; code: string }>();
  for (const document of promptVideos.flatMap((video) => video.documents)) {
    if (!prompts.has(document.promptId)) {
      prompts.set(document.promptId, { id: document.promptId, name: document.promptName, code: document.promptCode });
    }
  }

  const originalDocumentCounts = new Map(videos.map((video) => [video.id, video.documents.length]));

  return {
    channels: unique(channelVideos.map((video) => video.channelName)),
    months: unique(monthVideos.map((video) => video.processedAt?.slice(0, 7))).reverse(),
    models: unique(modelVideos.flatMap((video) => video.documents.map((document) => document.model))),
    documentCounts: [...new Set(documentCountVideos.map((video) => originalDocumentCounts.get(video.id) || 0))].sort((a, b) => a - b),
    prompts: [...prompts.values()].sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }))
  };
}

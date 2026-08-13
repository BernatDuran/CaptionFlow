import type { BulkDownloadVideo } from "../../api/types";

export type BulkDownloadSelection = {
  videoIds: Set<string>;
  documentFilenames: Set<string>;
};

export function emptyBulkDownloadSelection(): BulkDownloadSelection {
  return { videoIds: new Set(), documentFilenames: new Set() };
}

export function selectEverything(videos: BulkDownloadVideo[]): BulkDownloadSelection {
  return {
    videoIds: new Set(videos.map((video) => video.id)),
    documentFilenames: new Set(videos.flatMap((video) => video.documents.map((document) => document.filename)))
  };
}

export function setVideoSelected(
  selection: BulkDownloadSelection,
  video: BulkDownloadVideo,
  selected: boolean
): BulkDownloadSelection {
  const videoIds = new Set(selection.videoIds);
  const documentFilenames = new Set(selection.documentFilenames);

  if (selected) {
    videoIds.add(video.id);
    for (const document of video.documents) documentFilenames.add(document.filename);
  } else {
    videoIds.delete(video.id);
    for (const document of video.documents) documentFilenames.delete(document.filename);
  }

  return { videoIds, documentFilenames };
}

export function setDocumentSelected(
  selection: BulkDownloadSelection,
  video: BulkDownloadVideo,
  filename: string,
  selected: boolean
): BulkDownloadSelection {
  if (!selection.videoIds.has(video.id) || !video.documents.some((document) => document.filename === filename)) {
    return selection;
  }

  const documentFilenames = new Set(selection.documentFilenames);
  if (selected) documentFilenames.add(filename);
  else documentFilenames.delete(filename);
  return { videoIds: new Set(selection.videoIds), documentFilenames };
}

export function isSelectionConsistent(selection: BulkDownloadSelection, videos: BulkDownloadVideo[]) {
  const parentByDocument = new Map(
    videos.flatMap((video) => video.documents.map((document) => [document.filename, video.id] as const))
  );
  return [...selection.documentFilenames].every((filename) => {
    const parentId = parentByDocument.get(filename);
    return Boolean(parentId && selection.videoIds.has(parentId));
  });
}

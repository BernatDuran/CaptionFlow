import type {
  BatchPreviewResponse,
  BatchSource,
  BulkDownloadDocument,
  BulkDownloadLibraryResponse,
  BulkDownloadVideo
} from "../../api/types";
import { listBulkDownloadLibrary } from "../downloads/bulkDownloadService";
import { AppError, type PromptDefinition } from "../types";
import { assertValidYoutubeUrl, getYoutubeVideoId } from "../youtube/transcriptService";

export type ResolvedBatchVideo = {
  url: string;
  youtubeVideoId?: string;
  libraryVideoId?: string;
  sourceFilename?: string;
  title?: string;
  channelName?: string;
  durationSeconds?: number;
  transcriptLanguage?: string;
  documents: BulkDownloadDocument[];
};

type BatchVideoSelection = {
  source?: BatchSource;
  urls: string[];
  libraryVideoIds?: string[];
};

function canonicalPromptId(value: string) {
  return value.replace(/--custom-[a-f0-9]{12}$/i, "");
}

function normalizedProvider(value?: string) {
  return value?.trim().toLocaleLowerCase("en").replace(/[-_\s]/g, "");
}

function videoIdentityFromUrl(value: string) {
  return getYoutubeVideoId(value) || value.trim().toLocaleLowerCase("en");
}

function libraryVideoIdentity(video: BulkDownloadVideo) {
  return video.videoUrl ? videoIdentityFromUrl(video.videoUrl) : undefined;
}

function canReprocess(video: BulkDownloadVideo) {
  if (!video.videoUrl) return false;
  try {
    assertValidYoutubeUrl(video.videoUrl);
    return video.documents.length > 0;
  } catch {
    return false;
  }
}

export function filterReprocessableBatchLibrary(library: BulkDownloadLibraryResponse): BulkDownloadLibraryResponse {
  return {
    ...library,
    videos: library.videos.filter(canReprocess)
  };
}

export async function listBatchLibrary() {
  return filterReprocessableBatchLibrary(await listBulkDownloadLibrary());
}

function resolvedFromLibrary(video: BulkDownloadVideo): ResolvedBatchVideo {
  if (!video.videoUrl) {
    throw new AppError("VALIDATION_ERROR", `El vídeo ${video.title} no conserva una URL de YouTube válida.`, 400);
  }
  return {
    url: video.videoUrl,
    youtubeVideoId: getYoutubeVideoId(video.videoUrl),
    libraryVideoId: video.id,
    sourceFilename: video.documents[0]?.filename,
    title: video.title,
    channelName: video.channelName,
    durationSeconds: video.durationSeconds,
    transcriptLanguage: video.transcriptLanguage,
    documents: video.documents
  };
}

export async function resolveBatchVideos(input: BatchVideoSelection): Promise<ResolvedBatchVideo[]> {
  const library = await listBatchLibrary();
  const byId = new Map(library.videos.map((video) => [video.id, video]));
  const byIdentity = new Map(
    library.videos
      .map((video) => [libraryVideoIdentity(video), video] as const)
      .filter((entry): entry is readonly [string, BulkDownloadVideo] => Boolean(entry[0]))
  );

  if (input.source === "library") {
    const selectedIds = [...new Set(input.libraryVideoIds || [])];
    return selectedIds.map((id) => {
      const video = byId.get(id);
      if (!video) throw new AppError("VALIDATION_ERROR", "Uno de los vídeos seleccionados ya no está disponible en la biblioteca.", 400);
      return resolvedFromLibrary(video);
    });
  }

  const unique = new Map<string, ResolvedBatchVideo>();
  for (const rawUrl of input.urls) {
    const url = rawUrl.trim();
    assertValidYoutubeUrl(url);
    const identity = videoIdentityFromUrl(url);
    const stored = byIdentity.get(identity);
    if (!unique.has(identity)) {
      unique.set(identity, stored ? resolvedFromLibrary(stored) : {
        url,
        youtubeVideoId: getYoutubeVideoId(url),
        documents: []
      });
    }
  }
  return [...unique.values()];
}

function matchingDocuments(video: ResolvedBatchVideo, modelId: string, promptId: string) {
  return video.documents.filter((document) => {
    const provider = normalizedProvider(document.provider);
    if (provider && provider !== "nanogpt") return false;
    return document.model === modelId && canonicalPromptId(document.promptId) === promptId;
  });
}

function timestamp(value?: string) {
  const parsed = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

export function buildBatchPreview(
  videos: ResolvedBatchVideo[],
  modelIds: string[],
  prompts: Array<Pick<PromptDefinition, "id" | "name">>
): BatchPreviewResponse {
  const conflicts: BatchPreviewResponse["conflicts"] = [];
  for (const video of videos) {
    if (!video.libraryVideoId) continue;
    for (const modelId of modelIds) {
      for (const prompt of prompts) {
        const matches = matchingDocuments(video, modelId, prompt.id);
        if (matches.length === 0) continue;
        const latest = [...matches].sort((left, right) => timestamp(right.processedAt) - timestamp(left.processedAt))[0];
        conflicts.push({
          videoId: video.libraryVideoId,
          videoTitle: video.title || video.url,
          modelId,
          promptId: prompt.id,
          promptName: prompt.name,
          existingDocuments: matches.length,
          latestProcessedAt: latest?.processedAt
        });
      }
    }
  }
  const totalCombinations = videos.length * modelIds.length * prompts.length;
  return {
    totalCombinations,
    existingCombinations: conflicts.length,
    newCombinations: totalCombinations - conflicts.length,
    conflicts
  };
}

export function batchConflictKey(videoId: string, modelId: string, promptId: string) {
  return `${videoId}\u0000${modelId}\u0000${promptId}`;
}

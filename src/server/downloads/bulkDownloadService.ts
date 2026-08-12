import { createHash } from "node:crypto";
import path from "node:path";
import type { BulkDownloadDocument, BulkDownloadLibraryResponse, BulkDownloadRequest, BulkDownloadVideo } from "../../api/types";
import { listResultHistory, readResultFile, readResultMetadata, readTranscriptTextForResult } from "../files/fileService";
import { listPrompts } from "../prompts/promptService";
import { AppError, type HistoryItem, type PromptDefinition, type ResultMetadata } from "../types";
import { createMetadataWorkbookBuffer, type MetadataWorkbookData } from "./metadataWorkbookService";
import { createZipBuffer, type ZipEntryInput } from "./zipService";

type DownloadRecord = {
  item: HistoryItem;
  metadata: Partial<ResultMetadata>;
};

type LoadedBulkDownloadData = {
  library: BulkDownloadLibraryResponse;
  metadataByFilename: Map<string, Partial<ResultMetadata>>;
  promptsById: Map<string, PromptDefinition>;
};

function extractYouTubeId(url?: string) {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "youtu.be") return parsed.pathname.split("/").filter(Boolean)[0];
    return parsed.searchParams.get("v") || undefined;
  } catch {
    return undefined;
  }
}

function basePromptId(record: DownloadRecord) {
  const runPromptId = [...(record.item.aiRuns || [])]
    .reverse()
    .find((run) => run.scope === "document" && run.promptId)?.promptId;
  return record.metadata.promptId || runPromptId || `legacy-${createHash("sha1").update(record.item.promptName || record.item.title).digest("hex").slice(0, 12)}`;
}

function recordPromptId(record: DownloadRecord, promptsById: Map<string, PromptDefinition>) {
  const baseId = basePromptId(record);
  const usedContent = record.metadata.promptContent?.trim();
  const canonicalContent = promptsById.get(baseId)?.content.trim();
  if (!usedContent || usedContent === canonicalContent) return baseId;
  return `${baseId}--custom-${createHash("sha1").update(usedContent).digest("hex").slice(0, 12)}`;
}

function promptCode(index: number) {
  let value = index + 1;
  let code = "";
  while (value > 0) {
    value -= 1;
    code = String.fromCharCode(65 + (value % 26)) + code;
    value = Math.floor(value / 26);
  }
  return code;
}

function timestamp(value?: string) {
  const parsed = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

function videoIdentity(record: DownloadRecord) {
  return record.metadata.videoId
    || extractYouTubeId(record.metadata.videoUrl || record.item.videoUrl)
    || record.metadata.videoUrl
    || record.item.videoUrl
    || record.metadata.transcriptRef
    || record.item.videoTitle
    || record.item.title
    || record.item.filename;
}

function publicVideoId(identity: string) {
  return `video-${createHash("sha256").update(identity).digest("hex").slice(0, 20)}`;
}

export function buildBulkDownloadLibraryFromRecords(
  records: DownloadRecord[],
  prompts: PromptDefinition[],
  generatedAt = new Date()
): BulkDownloadLibraryResponse {
  const promptOrder = new Map(prompts.map((prompt, index) => [prompt.id, index]));
  const promptNames = new Map(prompts.map((prompt) => [prompt.id, prompt.name]));
  const promptsById = new Map(prompts.map((prompt) => [prompt.id, prompt]));
  const promptIdByRecord = new Map(records.map((record) => [record.item.filename, recordPromptId(record, promptsById)]));
  const promptBaseId = (id: string) => id.replace(/--custom-[a-f0-9]{12}$/i, "");
  const uniquePromptIds = [...new Set(promptIdByRecord.values())].sort((left, right) => {
    const leftOrder = promptOrder.get(promptBaseId(left));
    const rightOrder = promptOrder.get(promptBaseId(right));
    if (leftOrder !== undefined || rightOrder !== undefined) {
      const orderDifference = (leftOrder ?? Number.MAX_SAFE_INTEGER) - (rightOrder ?? Number.MAX_SAFE_INTEGER);
      if (orderDifference) return orderDifference;
    }
    const leftName = records.find((record) => promptIdByRecord.get(record.item.filename) === left)?.item.promptName || left;
    const rightName = records.find((record) => promptIdByRecord.get(record.item.filename) === right)?.item.promptName || right;
    return leftName.localeCompare(rightName, "es", { sensitivity: "base" }) || left.localeCompare(right, "en");
  });
  const promptCodes = new Map(uniquePromptIds.map((id, index) => [id, promptCode(index)]));
  const groups = new Map<string, BulkDownloadVideo>();

  for (const record of records) {
    const identity = videoIdentity(record);
    const id = publicVideoId(identity);
    const promptId = promptIdByRecord.get(record.item.filename) as string;
    const canonicalPromptId = promptBaseId(promptId);
    const document: BulkDownloadDocument = {
      filename: record.item.filename,
      provider: record.item.provider || record.metadata.provider,
      model: record.item.model || record.metadata.model || "Modelo desconocido",
      promptId,
      promptName: record.item.promptName || record.metadata.promptName || promptNames.get(canonicalPromptId) || "Prompt desconocido",
      promptCode: promptCodes.get(promptId) || "A",
      processedAt: record.item.processedAt || record.metadata.processedAt || record.item.createdAt
    };
    const existing = groups.get(id);
    if (existing) {
      existing.documents.push(document);
      if (timestamp(document.processedAt) > timestamp(existing.processedAt)) existing.processedAt = document.processedAt;
      continue;
    }

    groups.set(id, {
      id,
      position: 0,
      title: record.item.videoTitle || record.metadata.videoTitle || record.metadata.title || record.item.title,
      videoUrl: record.item.videoUrl || record.metadata.videoUrl,
      channelName: record.item.channelName || record.metadata.channelName,
      durationSeconds: record.item.durationSeconds || record.metadata.durationSeconds,
      uploadDate: record.item.uploadDate || record.metadata.uploadDate,
      transcriptLanguage: record.item.transcriptLanguage || record.metadata.transcriptLanguage,
      processedAt: document.processedAt,
      documents: [document]
    });
  }

  const videos = [...groups.values()].map((video, index) => ({
    ...video,
    position: index + 1,
    documents: video.documents.sort((left, right) => timestamp(right.processedAt) - timestamp(left.processedAt))
  }));
  return { generatedAt: generatedAt.toISOString(), videos };
}

async function loadBulkDownloadData(): Promise<LoadedBulkDownloadData> {
  const [items, prompts] = await Promise.all([listResultHistory(), listPrompts()]);
  const records = await Promise.all(items.map(async (item) => ({ item, metadata: await readResultMetadata(item.filename) })));
  return {
    library: buildBulkDownloadLibraryFromRecords(records, prompts),
    metadataByFilename: new Map(records.map((record) => [record.item.filename, record.metadata])),
    promptsById: new Map(prompts.map((prompt) => [prompt.id, prompt]))
  };
}

export async function listBulkDownloadLibrary() {
  return (await loadBulkDownloadData()).library;
}

export function sanitizeArchiveSegment(value: string, fallback: string, maxLength = 160) {
  const safe = value
    .normalize("NFC")
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .trim()
    .slice(0, maxLength);
  const candidate = safe || fallback;
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(candidate) ? `_${candidate}` : candidate;
}

function uniqueArchivePath(candidate: string, usedPaths: Set<string>) {
  const key = candidate.toLocaleLowerCase("en");
  if (!usedPaths.has(key)) {
    usedPaths.add(key);
    return candidate;
  }

  const extension = path.posix.extname(candidate);
  const base = candidate.slice(0, candidate.length - extension.length);
  for (let suffix = 2; ; suffix += 1) {
    const next = `${base}-${suffix}${extension}`;
    const nextKey = next.toLocaleLowerCase("en");
    if (!usedPaths.has(nextKey)) {
      usedPaths.add(nextKey);
      return next;
    }
  }
}

function archiveTimestamp(date: Date) {
  const part = (value: number) => String(value).padStart(2, "0");
  return `${part(date.getFullYear() % 100)}${part(date.getMonth() + 1)}${part(date.getDate())}_${part(date.getHours())}${part(date.getMinutes())}${part(date.getSeconds())}`;
}

function firstDefined<T>(values: Array<T | undefined | null>) {
  return values.find((value): value is T => value !== undefined && value !== null && value !== "");
}

function finiteNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function documentUsage(metadata: Partial<ResultMetadata>) {
  const documentRuns = (metadata.aiRuns || []).filter((run) => run.scope === "document");
  if (!documentRuns.length) return {};
  const sumAvailable = (key: "inputTokens" | "outputTokens") => {
    const values = documentRuns.map((run) => run[key]).filter((value): value is number => typeof value === "number" && Number.isFinite(value));
    return values.length ? values.reduce((total, value) => total + value, 0) : undefined;
  };
  return {
    inputTokens: sumAvailable("inputTokens"),
    outputTokens: sumAvailable("outputTokens"),
    durationMs: documentRuns.reduce((total, run) => total + (finiteNumber(run.durationMs) || 0), 0)
  };
}

export function buildMetadataWorkbookData(
  selectedVideos: BulkDownloadVideo[],
  selectedDocumentFilenames: Set<string>,
  metadataByFilename: Map<string, Partial<ResultMetadata>>
): MetadataWorkbookData {
  const videoIdByLibraryId = new Map<string, string>();
  const videos = selectedVideos.map((video) => {
    const metadataRecords = video.documents
      .map((document) => metadataByFilename.get(document.filename))
      .filter((metadata): metadata is Partial<ResultMetadata> => Boolean(metadata));
    const videoUrl = firstDefined([video.videoUrl, ...metadataRecords.map((metadata) => metadata.videoUrl)]);
    const videoId = firstDefined([
      ...metadataRecords.map((metadata) => metadata.videoId),
      extractYouTubeId(videoUrl),
      video.id
    ]) as string;
    videoIdByLibraryId.set(video.id, videoId);
    return {
      videoKey: videoId,
      videoId,
      videoUrl,
      videoTitle: video.title,
      durationSeconds: finiteNumber(firstDefined([video.durationSeconds, ...metadataRecords.map((metadata) => metadata.durationSeconds)])),
      transcriptLanguage: firstDefined([video.transcriptLanguage, ...metadataRecords.map((metadata) => metadata.transcriptLanguage)]),
      transcriptWords: finiteNumber(firstDefined(metadataRecords.map((metadata) => metadata.transcriptWords))),
      transcriptCharacters: finiteNumber(firstDefined(metadataRecords.map((metadata) => metadata.transcriptChars)))
    };
  });

  const documents = selectedVideos.flatMap((video) => {
    const videoId = videoIdByLibraryId.get(video.id) as string;
    return video.documents
      .filter((document) => selectedDocumentFilenames.has(document.filename))
      .map((document) => {
        const metadata = metadataByFilename.get(document.filename) || {};
        const usage = documentUsage(metadata);
        return {
          modelId: document.model,
          videoId,
          outputWords: finiteNumber(metadata.outputWords),
          documentInputTokens: usage.inputTokens,
          documentOutputTokens: usage.outputTokens,
          documentDurationMs: usage.durationMs
        };
      });
  });

  return { videos, documents };
}

function validateRequest(input: BulkDownloadRequest) {
  if (!input || !Array.isArray(input.videoIds) || !Array.isArray(input.documentFilenames)) {
    throw new AppError("VALIDATION_ERROR", "La selección de descarga no es válida.", 400);
  }
  if (input.videoIds.length === 0) throw new AppError("VALIDATION_ERROR", "Selecciona al menos un vídeo.", 400);
  if (input.videoIds.length > 10_000 || input.documentFilenames.length > 50_000) {
    throw new AppError("VALIDATION_ERROR", "La selección es demasiado grande para una única descarga.", 400);
  }
  if (![...input.videoIds, ...input.documentFilenames].every((value) => typeof value === "string" && value.length > 0 && value.length <= 300)) {
    throw new AppError("VALIDATION_ERROR", "La selección contiene identificadores no válidos.", 400);
  }
}

export async function createBulkDownloadArchive(input: BulkDownloadRequest, generatedAt = new Date()) {
  validateRequest(input);
  const data = await loadBulkDownloadData();
  const selectedVideoIds = new Set(input.videoIds);
  const selectedDocumentFilenames = new Set(input.documentFilenames);
  const videosById = new Map(data.library.videos.map((video) => [video.id, video]));
  const documentParents = new Map(
    data.library.videos.flatMap((video) => video.documents.map((document) => [document.filename, video.id] as const))
  );

  if (selectedVideoIds.size !== input.videoIds.length || selectedDocumentFilenames.size !== input.documentFilenames.length) {
    throw new AppError("VALIDATION_ERROR", "La selección contiene elementos duplicados.", 400);
  }
  for (const id of selectedVideoIds) {
    if (!videosById.has(id)) throw new AppError("FILE_NOT_FOUND", "Uno de los vídeos seleccionados ya no existe en la biblioteca.", 404);
  }
  for (const filename of selectedDocumentFilenames) {
    const parentId = documentParents.get(filename);
    if (!parentId) throw new AppError("FILE_NOT_FOUND", "Uno de los documentos seleccionados ya no existe.", 404);
    if (!selectedVideoIds.has(parentId)) {
      throw new AppError("VALIDATION_ERROR", "Un documento seleccionado no tiene seleccionado su vídeo padre.", 400);
    }
  }

  const selectedVideos = data.library.videos.filter((video) => selectedVideoIds.has(video.id));
  const selectedDocuments = selectedVideos.flatMap((video) =>
    video.documents.filter((document) => selectedDocumentFilenames.has(document.filename)).map((document) => ({ video, document }))
  );
  const entries: ZipEntryInput[] = [
    { name: "output", directory: true, date: generatedAt },
    { name: "Prompts", directory: true, date: generatedAt }
  ];
  const usedPaths = new Set(entries.map((entry) => `${entry.name}/`.toLocaleLowerCase("en")));
  const metadataWorkbook = buildMetadataWorkbookData(selectedVideos, selectedDocumentFilenames, data.metadataByFilename);
  const metadataWorkbookName = `CaptionFlow_metadatos_${archiveTimestamp(generatedAt)}.xlsx`;
  entries.push({ name: metadataWorkbookName, content: createMetadataWorkbookBuffer(metadataWorkbook, generatedAt), date: generatedAt });
  usedPaths.add(metadataWorkbookName.toLocaleLowerCase("en"));

  for (const video of selectedVideos) {
    const representative = video.documents[0];
    if (!representative) {
      throw new AppError("FILE_NOT_FOUND", `No se encontró una transcripción exportable para ${video.title}.`, 404);
    }
    const transcript = await readTranscriptTextForResult(representative.filename);
    const code = String(video.position).padStart(2, "0");
    const title = sanitizeArchiveSegment(video.title, `Video-${code}`, 150);
    const name = uniqueArchivePath(`${code}-video-${title}.txt`, usedPaths);
    entries.push({ name, content: transcript, date: generatedAt });
  }

  for (const { video, document } of selectedDocuments) {
    const code = String(video.position).padStart(2, "0");
    const model = sanitizeArchiveSegment(document.model, "Modelo-desconocido", 64);
    const title = sanitizeArchiveSegment(video.title, `Video-${code}`, 150);
    const candidate = `output/${code}-${model}-${document.promptCode}-${title}.txt`;
    const name = uniqueArchivePath(candidate, usedPaths);
    entries.push({ name, content: await readResultFile(document.filename), date: generatedAt });
  }

  const selectedPrompts = new Map<string, BulkDownloadDocument>();
  for (const { document } of selectedDocuments) if (!selectedPrompts.has(document.promptId)) selectedPrompts.set(document.promptId, document);
  for (const document of [...selectedPrompts.values()].sort((left, right) => left.promptCode.localeCompare(right.promptCode, "en"))) {
    const metadata = data.metadataByFilename.get(document.filename);
    const content = metadata?.promptContent || data.promptsById.get(document.promptId)?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new AppError("FILE_NOT_FOUND", `No se encontró el contenido íntegro del prompt ${document.promptName}.`, 404);
    }
    const promptTitle = sanitizeArchiveSegment(document.promptName, `Prompt-${document.promptCode}`);
    const name = uniqueArchivePath(`Prompts/${document.promptCode}-${promptTitle}.txt`, usedPaths);
    entries.push({ name, content, date: generatedAt });
  }

  const filename = `CaptionFlow_Zip_${archiveTimestamp(generatedAt)}.zip`;
  return {
    filename,
    buffer: createZipBuffer(entries, generatedAt),
    summary: { videos: selectedVideos.length, documents: selectedDocuments.length, prompts: selectedPrompts.size }
  };
}

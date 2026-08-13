import { createHash, randomUUID } from "node:crypto";
import { generateText } from "../ai/aiClient";
import { assertApiKey, getActiveProviderAndModel, getModelContextTokens, readLocalSettings } from "../config/configService";
import { listModels } from "../config/modelService";
import {
  calculateUsageTotals,
  readResultMetadata,
  readTranscriptTextForResult,
  saveCanonicalTranscript,
  saveResultRecord,
  timestampForFilename
} from "../files/fileService";
import { getPromptById } from "../prompts/promptService";
import { assertValidYoutubeUrl, getYoutubeTranscript } from "../youtube/transcriptService";
import {
  AppError,
  type GenerateTextResult,
  type OperationRun,
  type PromptDefinition,
  type ProviderId,
  type VideoTranscript
} from "../types";

export type ProgressReporter = (step: string, detail?: string) => void;

export type PreparedVideo = {
  video: VideoTranscript;
  transcriptWords: number;
  transcriptRef: string;
  transcriptHash: string;
};

function buildFinalPrompt(input: {
  instruction: string;
  videoTitle?: string;
  videoUrl: string;
  processedAt: string;
  transcript: string;
}) {
  return `${input.instruction}

---

Metadatos del video:
- Titulo: ${input.videoTitle || "Sin titulo disponible"}
- URL: ${input.videoUrl}
- Fecha de procesamiento: ${input.processedAt}

Transcripcion completa:

${input.transcript}
`;
}

function countWords(text: string) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function buildTranscriptDocument(video: VideoTranscript, transcriptWords: number) {
  return `# Transcripcion

- Titulo: ${video.title || "Sin titulo disponible"}
- URL: ${video.url}
- ID video: ${video.videoId || "desconocido"}
- Canal: ${video.channelName || "desconocido"}
- Duracion: ${video.durationText || (video.durationSeconds ? `${video.durationSeconds}s` : "desconocida")}
- Fecha de publicacion: ${video.uploadDate || "desconocida"}
- Fuente: ${video.source}
- Idioma: ${video.language || "desconocido"}
- Palabras transcripcion: ${transcriptWords}

---

${video.transcript}
`;
}

const CHARS_PER_TOKEN_ESTIMATE = 4;
const SAFE_CONTEXT_RATIO = 0.85;
const RESERVED_OUTPUT_TOKENS = 2000;

export function assertPromptFitsContext(input: {
  prompt: string;
  modelContextTokens: number | null;
  allowUnknownLimits?: boolean;
}) {
  if (!input.modelContextTokens) {
    if (!input.allowUnknownLimits) {
      throw new AppError("UNKNOWN_LIMITS", "El modelo seleccionado no tiene limites de contexto registrados.", 400);
    }

    // Sin un límite publicado no podemos calcular un umbral fiable. Una vez
    // que el usuario acepta el aviso, el proveedor es quien debe validar su
    // propio contexto; bloquear por un límite local arbitrario contradice esa
    // confirmación y puede impedir modelos válidos con contextos amplios.
    return;
  }

  const estimatedInputTokens = Math.ceil(input.prompt.length / CHARS_PER_TOKEN_ESTIMATE);
  const safeInputTokens = Math.max(0, Math.floor(input.modelContextTokens * SAFE_CONTEXT_RATIO) - RESERVED_OUTPUT_TOKENS);
  if (estimatedInputTokens > safeInputTokens) {
    throw new AppError(
      "TOKEN_LIMIT_EXCEEDED",
      `La transcripcion es demasiado larga para este modelo. La entrada requiere ~${estimatedInputTokens.toLocaleString("es")} tokens y el limite seguro es ~${safeInputTokens.toLocaleString("es")} tokens. Selecciona un modelo con mas contexto o un video mas corto.`,
      400
    );
  }
}

function createAiRun(input: {
  provider: ProviderId;
  model: string;
  promptId: string;
  result: GenerateTextResult;
}): OperationRun {
  return {
    runId: randomUUID(),
    operation: "document_generation",
    scope: "document",
    provider: input.provider,
    model: input.model,
    promptId: input.promptId,
    diagramPromptId: null,
    diagramType: null,
    startedAt: input.result.timing.startedAt,
    finishedAt: input.result.timing.finishedAt,
    durationMs: input.result.timing.durationMs,
    inputTokens: input.result.usage.inputTokens,
    outputTokens: input.result.usage.outputTokens,
    totalTokens: input.result.usage.totalTokens,
    cachedInputTokens: input.result.usage.cachedInputTokens,
    reasoningTokens: input.result.usage.reasoningTokens,
    usageSource: input.result.usage.source
  };
}

async function resolveModelContextTokens(provider: ProviderId, model: string, knownLimit?: number | null) {
  if (knownLimit !== undefined) return getModelContextTokens(provider, model, knownLimit);
  const selectedModelLimits = (await listModels(provider)).find((listedModel) => listedModel.id === model)?.limits;
  return getModelContextTokens(provider, model, selectedModelLimits?.maxInputTokens);
}

export async function prepareVideoForProcessing(input: {
  youtubeUrl: string;
  onProgress?: ProgressReporter;
  signal?: AbortSignal;
}): Promise<PreparedVideo> {
  input.onProgress?.("Validando URL (1/6)");
  assertValidYoutubeUrl(input.youtubeUrl);
  input.onProgress?.("Obteniendo subtitulos (2/6)");
  const video = await getYoutubeTranscript(input.youtubeUrl, input.signal);
  const transcriptWords = countWords(video.transcript);
  const canonical = await saveCanonicalTranscript(
    video.videoId,
    video.url,
    video.language,
    video.source,
    buildTranscriptDocument(video, transcriptWords)
  );
  input.onProgress?.(
    video.cached ? "Transcripcion recuperada de cache (2/6)" : "Transcripcion obtenida (2/6)",
    video.language ? `Idioma: ${video.language}` : undefined
  );
  return { video, transcriptWords, ...canonical };
}

export async function prepareStoredVideoForProcessing(input: {
  filename: string;
  fallbackUrl: string;
  onProgress?: ProgressReporter;
}): Promise<PreparedVideo> {
  input.onProgress?.("Recuperando transcripción guardada (2/6)");
  const metadata = await readResultMetadata(input.filename);
  const transcript = await readTranscriptTextForResult(input.filename);
  const transcriptRef = metadata.transcriptRef;
  if (!transcriptRef) {
    throw new AppError("FILE_NOT_FOUND", "El vídeo no conserva una referencia local a su transcripción.", 404);
  }
  const url = metadata.videoUrl || input.fallbackUrl;
  assertValidYoutubeUrl(url);
  const transcriptWords = metadata.transcriptWords ?? countWords(transcript);
  const source = metadata.transcriptSource === "official" ? "official" : "automatic";
  const video: VideoTranscript = {
    videoId: metadata.videoId,
    title: metadata.videoTitle || metadata.title,
    url,
    transcript,
    language: metadata.transcriptLanguage,
    source,
    channelName: metadata.channelName,
    durationSeconds: metadata.durationSeconds,
    durationText: metadata.durationText,
    uploadDate: metadata.uploadDate,
    runs: [],
    cached: true
  };
  input.onProgress?.("Transcripción recuperada de la biblioteca (2/6)", video.language ? `Idioma: ${video.language}` : undefined);
  return {
    video,
    transcriptWords,
    transcriptRef,
    transcriptHash: metadata.transcriptHash || createHash("sha256").update(transcript).digest("hex")
  };
}

export async function processPreparedVideo(input: {
  prepared: PreparedVideo;
  provider: ProviderId;
  model: string;
  prompt: PromptDefinition;
  modelContextTokens?: number | null;
  allowUnknownLimits?: boolean;
  resultKey?: string;
  onProgress?: ProgressReporter;
  signal?: AbortSignal;
}) {
  const { prepared, provider, model, prompt } = input;
  const { video, transcriptWords } = prepared;
  assertApiKey(provider);
  const settings = await readLocalSettings();
  const modelContextTokensUsed = await resolveModelContextTokens(provider, model, input.modelContextTokens);

  if (
    modelContextTokensUsed &&
    settings.minimumModelContextTokens &&
    modelContextTokensUsed < settings.minimumModelContextTokens
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      `El modelo seleccionado tiene ${modelContextTokensUsed.toLocaleString("es")} tokens de contexto, por debajo del mínimo configurado de ${settings.minimumModelContextTokens.toLocaleString("es")}.`,
      400
    );
  }

  const processedAt = new Date().toISOString();
  const baseName = `${prompt.outputFilenamePrefix}-${timestampForFilename(new Date())}${input.resultKey ? `-${input.resultKey}` : ""}`;
  input.onProgress?.("Preparando prompt (3/6)");
  const finalPrompt = buildFinalPrompt({
    instruction: prompt.content,
    videoTitle: video.title,
    videoUrl: video.url,
    processedAt,
    transcript: video.transcript
  });
  assertPromptFitsContext({
    prompt: finalPrompt,
    modelContextTokens: modelContextTokensUsed,
    allowUnknownLimits: input.allowUnknownLimits
  });

  input.onProgress?.("Generando documento (4/6)");

  input.onProgress?.("Enviando a IA (5/6)");
  const documentResult = await generateText({
    provider,
    model,
    prompt: finalPrompt,
    temperature: prompt.temperature,
    signal: input.signal
  });
  const markdown = documentResult.text;
  const documentRun = createAiRun({
    provider,
    model,
    promptId: prompt.id,
    result: documentResult
  });

  input.onProgress?.("Guardando resultado (6/6)");
  const outputWords = markdown.split(/\s+/).filter(Boolean).length;
  const aiRuns = [...(video.runs || []), documentRun];
  const usageTotals = calculateUsageTotals(aiRuns);
  const resultFile = await saveResultRecord(baseName, markdown, {
    provider,
    model,
    promptId: prompt.id,
    promptName: prompt.name,
    promptContent: prompt.content,
    promptTemperature: prompt.temperature,
    resultFilename: "",
    transcriptRef: prepared.transcriptRef,
    transcriptHash: prepared.transcriptHash,
    processedAt,
    title: video.title,
    videoTitle: video.title,
    videoUrl: video.url,
    videoId: video.videoId,
    channelName: video.channelName,
    durationSeconds: video.durationSeconds,
    durationText: video.durationText,
    uploadDate: video.uploadDate,
    transcriptLanguage: video.language,
    transcriptSource: video.source,
    transcriptCached: Boolean(video.cached),
    transcriptWords,
    transcriptChars: video.transcript.length,
    outputWords,
    modelContextTokensUsed,
    aiRuns
  });
  input.onProgress?.("Completado");

  return {
    markdown,
    filename: resultFile.filename,
    downloadUrl: `/api/download/${encodeURIComponent(resultFile.filename)}`,
    pdfUrl: `/api/pdf/${encodeURIComponent(resultFile.filename)}`,
    metadata: {
      provider,
      model,
      prompt: prompt.name,
      title: video.title,
      videoUrl: video.url,
      channelName: video.channelName,
      durationSeconds: video.durationSeconds,
      durationText: video.durationText,
      uploadDate: video.uploadDate,
      transcriptLanguage: video.language,
      transcriptWords,
      outputWords,
      transcriptRef: prepared.transcriptRef,
      transcriptSource: video.source,
      transcriptCached: Boolean(video.cached),
      modelContextTokensUsed,
      usageTotals
    }
  };
}

export async function processVideo(input: {
  youtubeUrl: string;
  promptId: string;
  customPromptContent?: string;
  allowUnknownLimits?: boolean;
  onProgress?: ProgressReporter;
  signal?: AbortSignal;
}) {
  const { provider, model } = await getActiveProviderAndModel();
  assertApiKey(provider);
  const prompt = await getPromptById(input.promptId);
  if (input.customPromptContent) {
    prompt.content = input.customPromptContent;
    prompt.name = "Prompt personalizado";
    prompt.id = "custom";
  }
  const prepared = await prepareVideoForProcessing(input);
  return processPreparedVideo({
    prepared,
    provider,
    model,
    prompt,
    allowUnknownLimits: input.allowUnknownLimits,
    onProgress: input.onProgress,
    signal: input.signal
  });
}

export type ProcessVideoResult = Awaited<ReturnType<typeof processVideo>>;

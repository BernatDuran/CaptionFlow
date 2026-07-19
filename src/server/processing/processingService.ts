import { randomUUID } from "node:crypto";
import { generateText } from "../ai/aiClient";
import { assertApiKey, getActiveProviderAndModel, getMaxTranscriptChars, getModelContextTokens, readLocalSettings } from "../config/configService";
import { listModels } from "../config/modelService";
import { calculateUsageTotals, saveResult, saveResultMetadata, saveCanonicalTranscript, timestampForFilename } from "../files/fileService";
import { getPromptById } from "../prompts/promptService";
import { assertValidYoutubeUrl, getYoutubeTranscript } from "../youtube/transcriptService";
import { AppError, type GenerateTextResult, type OperationRun, type ProviderId } from "../types";

export type ProgressReporter = (step: string, detail?: string) => void;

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

    if (input.prompt.length > getMaxTranscriptChars()) {
      throw new AppError(
        "TRANSCRIPT_TOO_LONG",
        "La transcripcion es demasiado larga para procesarla con un modelo sin limites de contexto registrados.",
        400
      );
    }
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

export async function processVideo(input: {
  youtubeUrl: string;
  promptId: string;
  customPromptContent?: string;
  allowUnknownLimits?: boolean;
  onProgress?: ProgressReporter;
}) {
  input.onProgress?.("Validando URL (1/6)");
  assertValidYoutubeUrl(input.youtubeUrl);
  const { provider, model } = await getActiveProviderAndModel();
  assertApiKey(provider);
  const prompt = await getPromptById(input.promptId);
  if (input.customPromptContent) {
    prompt.content = input.customPromptContent;
    prompt.name = "Prompt personalizado";
    prompt.id = "custom";
  }

  input.onProgress?.("Obteniendo subtitulos (2/6)");
  const video = await getYoutubeTranscript(input.youtubeUrl);
  const processedAt = new Date().toISOString();
  const transcriptWords = countWords(video.transcript);

  input.onProgress?.(
    video.cached ? "Transcripcion recuperada de cache (2/6)" : "Transcripcion obtenida (2/6)",
    video.language ? `Idioma: ${video.language}` : undefined
  );

  const settings = await readLocalSettings();
  const selectedModelLimits = (await listModels(provider)).find((listedModel) => listedModel.id === model)?.limits;
  const modelContextTokensUsed = getModelContextTokens(provider, model, selectedModelLimits?.maxInputTokens);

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

  const baseName = `${prompt.outputFilenamePrefix}-${timestampForFilename(new Date())}`;
  const transcriptHeader = `# Transcripcion

- Titulo: ${video.title || "Sin titulo disponible"}
- URL: ${video.url}
- ID video: ${video.videoId || "desconocido"}
- Canal: ${video.channelName || "desconocido"}
- Duracion: ${video.durationText || (video.durationSeconds ? `${video.durationSeconds}s` : "desconocida")}
- Fecha de publicacion: ${video.uploadDate || "desconocida"}
- Fuente: ${video.source}
- Idioma: ${video.language || "desconocido"}
- Palabras transcripcion: ${transcriptWords}
- Provider IA: ${provider}
- Modelo IA: ${model}
- Prompt: ${prompt.name}
- Fecha de procesamiento: ${processedAt}

${video.transcript}
`;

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
  const canonical = await saveCanonicalTranscript(video.videoId, video.url, video.language, video.source, transcriptHeader);

  input.onProgress?.("Generando documento (4/6)");

  input.onProgress?.("Enviando a IA (5/6)");
  const documentResult = await generateText({
    provider,
    model,
    prompt: finalPrompt,
    temperature: prompt.temperature
  });
  const markdown = documentResult.text;
  const documentRun = createAiRun({
    provider,
    model,
    promptId: prompt.id,
    result: documentResult
  });

  input.onProgress?.("Guardando resultado (6/6)");
  const resultFile = await saveResult(baseName, markdown);
  const outputWords = markdown.split(/\s+/).filter(Boolean).length;
  const aiRuns = [...(video.runs || []), documentRun];
  const usageTotals = calculateUsageTotals(aiRuns);
  await saveResultMetadata(resultFile.filename, {
    provider,
    model,
    promptId: prompt.id,
    promptName: prompt.name,
    promptContent: prompt.content,
    resultFilename: resultFile.filename,
    transcriptRef: canonical.transcriptRef,
    transcriptHash: canonical.transcriptHash,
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
      transcriptRef: canonical.transcriptRef,
      transcriptSource: video.source,
      transcriptCached: Boolean(video.cached),
      modelContextTokensUsed,
      usageTotals
    }
  };
}

export type ProcessVideoResult = Awaited<ReturnType<typeof processVideo>>;

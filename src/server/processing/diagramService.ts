import { randomUUID } from "node:crypto";
import { generateText } from "../ai/aiClient";
import { assertApiKey, getActiveProviderAndModel } from "../config/configService";
import { readResultFile, readResultMetadata, saveDiagramRecord, sanitizeFilename } from "../files/fileService";
import { getDiagramPromptById } from "../prompts/promptService";
import { AppError, type GenerateTextResult, type OperationRun, type ProviderId } from "../types";

const MAX_DIAGRAM_SOURCE_CHARS = 45_000;

function escapeMermaidLabel(label: string) {
  return label.replace(/"/g, "'").trim();
}

function expandMultiSourceEdges(line: string) {
  const match = line.match(/^(\s*)([A-Za-z][\w-]*(?:\s*&\s*[A-Za-z][\w-]*)+)\s*-->\s*([A-Za-z][\w-]*)(.*)$/);
  if (!match) return [line];

  const [, indent, sources, target, suffix] = match;
  return sources.split(/\s*&\s*/).map((source) => `${indent}${source} --> ${target}${suffix}`);
}

function expandMultiTargetEdges(line: string) {
  const match = line.match(/^(\s*)([A-Za-z][\w-]*)(.*?-->\s*)([A-Za-z][\w-]*(?:\s*&\s*[A-Za-z][\w-]*)+)(.*)$/);
  if (!match) return [line];

  const [, indent, source, connector, targets, suffix] = match;
  return targets.split(/\s*&\s*/).map((target) => `${indent}${source}${connector}${target}${suffix}`);
}

function normalizeFlowchart(code: string) {
  const lines = code
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.replace(/;+\s*$/g, ""));

  return lines
    .flatMap(expandMultiSourceEdges)
    .flatMap(expandMultiTargetEdges)
    .map((line) =>
      line
        .replace(/\b([A-Za-z][\w-]*)\[([^\]\n"]+)\]/g, (_match, id: string, label: string) => `${id}["${escapeMermaidLabel(label)}"]`)
        .replace(/\b([A-Za-z][\w-]*)\{([^}\n"]+)\}/g, (_match, id: string, label: string) => `${id}{"${escapeMermaidLabel(label)}"}`)
    )
    .join("\n")
    .trim();
}

function normalizeTimeline(code: string) {
  const lines = code
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const output: string[] = ["timeline"];
  let hasSection = false;
  let eventIndex = 1;

  for (const line of lines) {
    if (/^timeline\b/i.test(line)) continue;

    const title = line.match(/^title\s+(.+)$/i);
    if (title) {
      output.push(`  title ${title[1].replace(/[:;]+$/g, "").trim()}`);
      continue;
    }

    const explicitSection = line.match(/^section\s+(.+)$/i);
    if (explicitSection) {
      hasSection = true;
      eventIndex = 1;
      output.push(`  section ${explicitSection[1].replace(/[:;]+$/g, "").trim()}`);
      continue;
    }

    const phase = line.match(/^((?:fase|etapa|paso|inicio|desarrollo|resultado|cierre|final)\b[^:]{0,80})\s*:\s*(.+)$/i);
    if (phase) {
      hasSection = true;
      eventIndex = 2;
      output.push(`  section ${phase[1].trim()}`);
      output.push(`    Hito 1 : ${phase[2].trim()}`);
      continue;
    }

    if (!hasSection) {
      hasSection = true;
      eventIndex = 1;
      output.push("  section Proceso");
    }

    const event = line.replace(/^[-*]\s+/, "").replace(/[:;]+$/g, "").trim();
    if (event) {
      const explicitEvent = event.match(/^([^:]{1,60})\s*:\s*(.+)$/);
      if (explicitEvent) {
        output.push(`    ${explicitEvent[1].trim()} : ${explicitEvent[2].trim()}`);
      } else {
        output.push(`    Hito ${eventIndex} : ${event}`);
      }
      eventIndex += 1;
    }
  }

  if (!output.some((line) => line.trim().startsWith("section "))) {
    output.push("  section Proceso", "    Hito 1 : Ideas principales");
  }

  return output.join("\n").trim();
}

export function cleanMermaid(raw: string) {
  const withoutFences = raw
    .replace(/^\s*```mermaid\s*/i, "")
    .replace(/^\s*```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  if (/^(flowchart|graph)\b/i.test(withoutFences)) {
    return normalizeFlowchart(withoutFences);
  }

  if (/^timeline\b/i.test(withoutFences)) {
    return normalizeTimeline(withoutFences);
  }

  const validStart = /^(sequenceDiagram|mindmap)\b/i;
  if (validStart.test(withoutFences)) return withoutFences;

  return withoutFences;
}

export function validateMermaid(code: string) {
  const lines = code.replace(/\r/g, "").split("\n").map((line) => line.trim()).filter(Boolean);
  const firstLine = lines[0] || "";
  if (!/^(flowchart|graph|timeline|sequenceDiagram|mindmap)\b/i.test(firstLine)) {
    return "La respuesta no empieza con un tipo de diagrama Mermaid compatible.";
  }
  if (lines.length < 2) return "El diagrama no contiene elementos suficientes.";
  if (/^(flowchart|graph)\b/i.test(firstLine) && !code.includes("-->") && !/[A-Za-z][\w-]*[\[{(]/.test(code)) {
    return "El diagrama de flujo no contiene nodos ni relaciones.";
  }
  if (/^timeline\b/i.test(firstLine) && !lines.some((line) => /^section\b/i.test(line))) {
    return "La linea temporal no contiene secciones.";
  }
  return null;
}

export function buildDocumentExcerpt(markdown: string) {
  if (markdown.length <= MAX_DIAGRAM_SOURCE_CHARS) return { content: markdown, truncated: false };
  const headLength = 30_000;
  const tailLength = MAX_DIAGRAM_SOURCE_CHARS - headLength;
  return {
    content: `${markdown.slice(0, headLength)}\n\n[... contenido intermedio omitido por longitud ...]\n\n${markdown.slice(-tailLength)}`,
    truncated: true
  };
}

function getDiagramKind(code: string, fallback: string) {
  const firstLine = code
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean);

  if (!firstLine) return fallback;
  if (/^(flowchart|graph)\b/i.test(firstLine)) return "flowchart";
  if (/^timeline\b/i.test(firstLine)) return "timeline";
  if (/^mindmap\b/i.test(firstLine)) return "mindmap";
  if (/^sequenceDiagram\b/i.test(firstLine)) return "sequenceDiagram";
  return firstLine.split(/\s+/)[0] || fallback;
}

function createDiagramRun(input: {
  provider: ProviderId;
  model: string;
  promptId: string | null;
  diagramPromptId: string;
  diagramType: string;
  result: GenerateTextResult;
}): OperationRun {
  return {
    runId: randomUUID(),
    operation: "diagram_generation",
    scope: "diagram",
    provider: input.provider,
    model: input.model,
    promptId: input.promptId,
    diagramPromptId: input.diagramPromptId,
    diagramType: input.diagramType,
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

export async function generateDiagramFromResult(filename: string, promptId = "flowchart", signal?: AbortSignal) {
  const markdown = await readResultFile(filename);
  const resultMetadata = await readResultMetadata(filename);
  const diagramPrompt = await getDiagramPromptById(promptId);
  const { provider, model } = await getActiveProviderAndModel();
  assertApiKey(provider);

  const excerpt = buildDocumentExcerpt(markdown);
  const attempts: GenerateTextResult[] = [];
  let mermaid = await generateText({
    provider,
    model,
    temperature: diagramPrompt.temperature,
    prompt: `${diagramPrompt.content}

Documento:

${excerpt.content}`,
    signal
  });
  attempts.push(mermaid);

  let cleaned = cleanMermaid(mermaid.text);
  let validationError = validateMermaid(cleaned);
  if (validationError) {
    mermaid = await generateText({
      provider,
      model,
      temperature: Math.min(diagramPrompt.temperature, 0.2),
      prompt: `${diagramPrompt.content}

Corrige la siguiente respuesta. Devuelve exclusivamente Mermaid valido, sin bloques Markdown ni explicaciones.
Problema detectado: ${validationError}

Respuesta a corregir:
${mermaid.text.slice(0, 12_000)}`,
      signal
    });
    attempts.push(mermaid);
    cleaned = cleanMermaid(mermaid.text);
    validationError = validateMermaid(cleaned);
  }

  if (validationError) {
    throw new AppError(
      "INVALID_DIAGRAM",
      `El proveedor no devolvio un diagrama Mermaid valido despues de corregirlo. ${validationError}`,
      502
    );
  }

  const diagramType = getDiagramKind(cleaned, diagramPrompt.diagramType);
  const diagramRuns = attempts.map((result) => createDiagramRun({
      provider,
      model,
      promptId: resultMetadata.promptId || null,
      diagramPromptId: diagramPrompt.id,
      diagramType,
      result
    }));
  const diagramRun = diagramRuns[diagramRuns.length - 1];
  const saved = await saveDiagramRecord(
    filename,
    `${sanitizeFilename(filename.replace(/\.md$/i, ""))}-diagram-${sanitizeFilename(promptId)}`,
    cleaned,
    diagramRuns
  );

  return {
    mermaid: cleaned,
    filename: saved.diagram.filename,
    run: diagramRun,
    usageTotals: saved.metadata.usageTotals,
    warning: excerpt.truncated
      ? "El documento era muy largo: el diagrama se ha generado con el inicio y las conclusiones, omitiendo parte del contenido intermedio."
      : attempts.length > 1
        ? "El diagrama se corrigio automaticamente antes de guardarlo."
        : undefined
  };
}

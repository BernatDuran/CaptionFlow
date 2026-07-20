import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { AppError, type OperationRun, type RunOperation, type VideoTranscript } from "../types";
import { getCachedSettings, getRootDir } from "../config/configService";
import { atomicWriteJson, readJsonFile } from "../storage/safeStorage";

const youtubeUrlPattern =
  /^(https?:\/\/)?(www\.)?(youtube\.com\/watch\?v=|youtube\.com\/shorts\/|youtu\.be\/)[A-Za-z0-9_-]{6,}/;

type YtDlpInfo = {
  id?: string;
  title?: string;
  webpage_url?: string;
  channel?: string;
  uploader?: string;
  duration?: number;
  duration_string?: string;
  upload_date?: string;
  subtitles?: Record<string, unknown[]>;
  automatic_captions?: Record<string, unknown[]>;
};

type TranscriptCacheFile = {
  cachedAt: string;
  video: VideoTranscript;
};

const DEFAULT_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function getCacheTtlMs() {
  const parsed = Number(process.env.TRANSCRIPT_CACHE_TTL_MS);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_CACHE_TTL_MS;
}

function getTranscriptCacheDir() {
  const settings = getCachedSettings();
  return path.join(settings.outputRootDir || path.join(getRootDir(), "output"), "transcripts", "cache");
}

async function getYtDlpExecutable() {
  const localBinary = path.join(getRootDir(), "bin", process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp");

  try {
    await fs.access(localBinary);
    return localBinary;
  } catch {
    return "yt-dlp";
  }
}

async function runYtDlp(args: string[], cwd?: string, signal?: AbortSignal): Promise<{ stdout: string; stderr: string }> {
  const executable = await getYtDlpExecutable();
  const timeoutMs = Math.max(1_000, Number(process.env.YTDLP_TIMEOUT_MS) || 120_000);

  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd,
      shell: false,
      windowsHide: true
    });
    const abort = () => child.kill();
    signal?.addEventListener("abort", abort, { once: true });
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (data) => {
      stdout += data.toString();
    });

    child.stderr.on("data", (data) => {
      stderr += data.toString();
    });

    child.on("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
      if (error.code === "ENOENT") {
        reject(new AppError("YTDLP_NOT_INSTALLED", "yt-dlp no está instalado o no está disponible en el PATH.", 500));
        return;
      }

      reject(error);
    });

    child.on("close", (code) => {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
      if (signal?.aborted) {
        reject(new AppError("PROCESS_CANCELLED", "El proceso fue cancelado.", 409));
        return;
      }
      if (timedOut) {
        reject(new AppError("VIDEO_NOT_ACCESSIBLE", "yt-dlp ha superado el tiempo maximo de respuesta.", 504));
        return;
      }
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }

      reject(new AppError("VIDEO_NOT_ACCESSIBLE", "No se pudo acceder al vídeo o descargar sus subtítulos.", 400));
    });
  });
}

async function timedYtDlpRun<T>(operation: RunOperation, callback: () => Promise<T>): Promise<{ value: T; run: OperationRun }> {
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const value = await callback();
  const finishedAt = new Date().toISOString();

  return {
    value,
    run: {
      runId: randomUUID(),
      operation,
      scope: "transcript",
      provider: null,
      model: null,
      promptId: null,
      diagramPromptId: null,
      diagramType: null,
      startedAt,
      finishedAt,
      durationMs: Math.max(0, Date.now() - startMs),
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      usageSource: "provider_reported"
    }
  };
}

export function getYoutubeVideoId(rawUrl: string) {
  const value = rawUrl.trim();

  try {
    const parsed = new URL(value.startsWith("http") ? value : `https://${value}`);
    const host = parsed.hostname.replace(/^www\./, "");

    if (host === "youtu.be") {
      return parsed.pathname.split("/").filter(Boolean)[0];
    }

    if (host === "youtube.com" || host === "m.youtube.com") {
      if (parsed.pathname === "/watch") {
        return parsed.searchParams.get("v") || undefined;
      }

      const parts = parsed.pathname.split("/").filter(Boolean);
      if (parts[0] === "shorts" && parts[1]) {
        return parts[1];
      }
    }
  } catch {
    const match = value.match(/(?:v=|youtu\.be\/|shorts\/)([A-Za-z0-9_-]{6,})/);
    return match?.[1];
  }

  return undefined;
}

function getCachePath(videoId: string) {
  return path.join(getTranscriptCacheDir(), `${videoId}.json`);
}

async function readTranscriptCache(videoId: string): Promise<VideoTranscript | undefined> {
  const stored = await readJsonFile<TranscriptCacheFile>(getCachePath(videoId), "La cache de transcripcion");
  if (stored.state === "missing" || !stored.value.video?.transcript) return undefined;
  const cachedAt = Date.parse(stored.value.cachedAt);
  if (!Number.isFinite(cachedAt) || Date.now() - cachedAt > getCacheTtlMs()) return undefined;
  return { ...stored.value.video, cached: true };
}

async function writeTranscriptCache(videoId: string, video: VideoTranscript) {
  await fs.mkdir(getTranscriptCacheDir(), { recursive: true });
  const payload: TranscriptCacheFile = {
    cachedAt: new Date().toISOString(),
    video: { ...video, cached: false }
  };
  await atomicWriteJson(getCachePath(videoId), payload);
}

function pickOriginalLanguages(captions?: Record<string, unknown[]>) {
  if (!captions) return [];
  const languages = Object.keys(captions);
  const originalLanguages = languages.filter((lang) => lang.endsWith("-orig"));
  return [...originalLanguages, ...languages.filter((lang) => !originalLanguages.includes(lang))];
}

async function readCaptionFile(dir: string) {
  const files = await fs.readdir(dir);
  const captionFile = files.find((file) => /\.(vtt|srt|ttml|srv\d?)$/i.test(file));
  if (!captionFile) return undefined;
  return fs.readFile(path.join(dir, captionFile), "utf8");
}

export function stripCaptions(raw: string) {
  let previousLine = "";
  const lines = raw
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim())
    .filter((line) => {
      if (!line) return false;
      if (/^(WEBVTT|Kind:|Language:|\d+)$/.test(line)) return false;
      if (/^\d{2}:\d{2}:\d{2}[,.]\d{3}/.test(line)) return false;
      return true;
    })
    .filter((line) => {
      if (line === previousLine) return false;
      previousLine = line;
      return true;
    });

  return lines.join("\n");
}

function mapVideoMetadata(info: YtDlpInfo, cleanUrl: string, videoId?: string) {
  return {
    videoId: info.id || videoId,
    title: info.title,
    url: info.webpage_url || cleanUrl,
    channelName: info.channel || info.uploader,
    durationSeconds: typeof info.duration === "number" ? info.duration : undefined,
    durationText: info.duration_string,
    uploadDate: info.upload_date
  };
}

async function fetchInfo(url: string, signal?: AbortSignal): Promise<YtDlpInfo> {
  const { stdout } = await runYtDlp(["--dump-json", "--skip-download", url], undefined, signal);
  try {
    return JSON.parse(stdout) as YtDlpInfo;
  } catch {
    throw new AppError("VIDEO_NOT_ACCESSIBLE", "No se pudo leer la información del vídeo.", 400);
  }
}

async function downloadCaptions(url: string, language: string, automatic: boolean, signal?: AbortSignal) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "captionflow-"));
  const args = [
    "--skip-download",
    "--write-sub",
    "--sub-langs",
    language,
    "--sub-format",
    "vtt/srt/best",
    "-o",
    "%(id)s.%(ext)s",
    url
  ];

  if (automatic) {
    args.splice(2, 0, "--write-auto-sub");
  }

  try {
    await runYtDlp(args, tempDir, signal);
    return await readCaptionFile(tempDir);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

export function assertValidYoutubeUrl(url: string) {
  if (!youtubeUrlPattern.test(url.trim())) {
    throw new AppError("INVALID_YOUTUBE_URL", "Pega una URL válida de YouTube.", 400);
  }
}

export async function getYoutubeTranscript(url: string, signal?: AbortSignal): Promise<VideoTranscript> {
  const cleanUrl = url.trim();
  assertValidYoutubeUrl(cleanUrl);
  const videoId = getYoutubeVideoId(cleanUrl);
  let cachedTranscript: VideoTranscript | undefined;
  const runs: OperationRun[] = [];

  if (videoId) {
    cachedTranscript = await readTranscriptCache(videoId);
    if (cachedTranscript?.channelName && cachedTranscript.durationSeconds && cachedTranscript.uploadDate) return cachedTranscript;
  }

  const infoResult = await timedYtDlpRun("yt_dlp_info", () => fetchInfo(cleanUrl, signal));
  const info = infoResult.value;
  runs.push(infoResult.run);
  if (cachedTranscript) {
    const video = {
      ...cachedTranscript,
      ...mapVideoMetadata(info, cleanUrl, videoId),
      transcript: cachedTranscript.transcript,
      language: cachedTranscript.language,
      source: cachedTranscript.source,
      cached: true,
      runs
    } satisfies VideoTranscript;
    if (videoId) await writeTranscriptCache(videoId, video);
    return video;
  }

  const officialLanguages = pickOriginalLanguages(info.subtitles);

  for (const officialLang of officialLanguages) {
    try {
      const captionResult = await timedYtDlpRun("yt_dlp_captions", () => downloadCaptions(cleanUrl, officialLang, false, signal));
      const raw = captionResult.value;
      const transcript = raw ? stripCaptions(raw) : "";
      if (transcript) {
        runs.push(captionResult.run);
        const video = {
          ...mapVideoMetadata(info, cleanUrl, videoId),
          transcript,
          language: officialLang,
          source: "official",
          runs
        } satisfies VideoTranscript;
        if (videoId) await writeTranscriptCache(videoId, video);
        return video;
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      continue;
    }
  }

  const automaticLanguages = pickOriginalLanguages(info.automatic_captions);
  for (const automaticLang of automaticLanguages) {
    try {
      const captionResult = await timedYtDlpRun("yt_dlp_captions", () => downloadCaptions(cleanUrl, automaticLang, true, signal));
      const raw = captionResult.value;
      const transcript = raw ? stripCaptions(raw) : "";
      if (transcript) {
        runs.push(captionResult.run);
        const video = {
          ...mapVideoMetadata(info, cleanUrl, videoId),
          transcript,
          language: automaticLang,
          source: "automatic",
          runs
        } satisfies VideoTranscript;
        if (videoId) await writeTranscriptCache(videoId, video);
        return video;
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      continue;
    }
  }

  throw new AppError("NO_TRANSCRIPT", "El vídeo no tiene transcripción o subtítulos disponibles.", 400);
}

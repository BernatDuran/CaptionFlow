import fs from "node:fs/promises";
import path from "node:path";
import type { Request } from "express";
import { getRootDir } from "./config/configService";
import { withResourceLock } from "./storage/safeStorage";

const LOG_DIR = path.join(getRootDir(), "logs");
const LOG_PATH = path.join(LOG_DIR, "captionflow.log");
const ROTATED_LOG_PATH = path.join(LOG_DIR, "captionflow.log.1");
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;

function maxLogBytes() {
  const configured = Number(process.env.CAPTIONFLOW_LOG_MAX_BYTES);
  return Number.isFinite(configured) && configured >= 64_000 ? configured : DEFAULT_MAX_BYTES;
}

async function rotateIfNeeded(incomingBytes: number) {
  const stat = await fs.stat(LOG_PATH).catch(() => undefined);
  if (!stat || stat.size + incomingBytes <= maxLogBytes()) return;
  await fs.rm(ROTATED_LOG_PATH, { force: true });
  await fs.rename(LOG_PATH, ROTATED_LOG_PATH);
}

export async function logServerError(error: Error, req: Request, status: number) {
  try {
    const entry = `${JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "error",
      status,
      method: req.method,
      path: req.path,
      requestId: req.get("x-request-id") || undefined,
      error: { name: error.name, message: error.message, stack: error.stack }
    })}\n`;
    await fs.mkdir(LOG_DIR, { recursive: true });
    await rotateIfNeeded(Buffer.byteLength(entry));
    await fs.appendFile(LOG_PATH, entry, "utf8");
  } catch (loggingError) {
    console.error("No se pudo persistir el error del servidor.", loggingError);
  }
}

export async function logJobEvent(input: {
  level: "info" | "error";
  jobId: string;
  jobType: "process" | "diagram";
  status: string;
  step: string;
  error?: unknown;
}) {
  try {
    const error = input.error instanceof Error ? input.error : undefined;
    const entry = `${JSON.stringify({
      timestamp: new Date().toISOString(),
      level: input.level,
      event: "job",
      jobId: input.jobId,
      jobType: input.jobType,
      status: input.status,
      step: input.step,
      error: error ? { name: error.name, message: error.message, stack: error.stack } : undefined
    })}\n`;
    await withResourceLock(LOG_PATH, async () => {
      await fs.mkdir(LOG_DIR, { recursive: true });
      await rotateIfNeeded(Buffer.byteLength(entry));
      await fs.appendFile(LOG_PATH, entry, "utf8");
    });
  } catch (loggingError) {
    console.error("No se pudo persistir el evento del trabajo.", loggingError);
  }
}

import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { AppError } from "../types";

const resourceLocks = new Map<string, Promise<void>>();

export type JsonReadResult<T> =
  | { state: "missing" }
  | { state: "found"; value: T };

export async function withResourceLock<T>(resource: string, operation: () => Promise<T>): Promise<T> {
  const key = path.resolve(resource).toLocaleLowerCase();
  const previous = resourceLocks.get(key) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => { release = resolve; });
  const tail = previous.then(() => current);
  resourceLocks.set(key, tail);

  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (resourceLocks.get(key) === tail) resourceLocks.delete(key);
  }
}

async function copyBackupIfPresent(targetPath: string) {
  try {
    await fs.copyFile(targetPath, `${targetPath}.bak`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

async function renameWithRetry(sourcePath: string, targetPath: string) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await fs.rename(sourcePath, targetPath);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= 7 || (code !== "EPERM" && code !== "EACCES" && code !== "EBUSY")) throw error;
      await new Promise((resolve) => setTimeout(resolve, 15 * 2 ** attempt));
    }
  }
}

export async function atomicWriteFile(targetPath: string, content: string | Buffer, options?: { backup?: boolean }) {
  return withResourceLock(targetPath, async () => {
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    const temporaryPath = path.join(path.dirname(targetPath), `.${path.basename(targetPath)}.${process.pid}.${randomUUID()}.tmp`);

    try {
      await fs.writeFile(temporaryPath, content);
      if (options?.backup !== false) await copyBackupIfPresent(targetPath);
      await renameWithRetry(temporaryPath, targetPath);
    } catch (error) {
      await fs.rm(temporaryPath, { force: true }).catch(() => undefined);
      throw error;
    }
  });
}

export async function atomicWriteJson(targetPath: string, value: unknown, options?: { backup?: boolean }) {
  await atomicWriteFile(targetPath, `${JSON.stringify(value, null, 2)}\n`, options);
}

export async function readJsonFile<T>(targetPath: string, label: string): Promise<JsonReadResult<T>> {
  let raw: string;
  try {
    raw = await fs.readFile(targetPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { state: "missing" };
    throw error;
  }

  try {
    return { state: "found", value: JSON.parse(raw) as T };
  } catch (error) {
    throw new AppError("DATA_CORRUPT", `${label} existe, pero su contenido esta corrupto. Revisa ${path.basename(targetPath)} o su copia .bak.`, 500);
  }
}

export async function updateJsonFile<T>(
  targetPath: string,
  label: string,
  fallback: T,
  updater: (current: T) => T | Promise<T>
) {
  return withResourceLock(targetPath, async () => {
    const current = await readJsonFile<T>(targetPath, label);
    const next = await updater(current.state === "found" ? current.value : fallback);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    const temporaryPath = path.join(path.dirname(targetPath), `.${path.basename(targetPath)}.${process.pid}.${randomUUID()}.tmp`);
    try {
      await fs.writeFile(temporaryPath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
      await copyBackupIfPresent(targetPath);
      await renameWithRetry(temporaryPath, targetPath);
    } catch (error) {
      await fs.rm(temporaryPath, { force: true }).catch(() => undefined);
      throw error;
    }
    return next;
  });
}

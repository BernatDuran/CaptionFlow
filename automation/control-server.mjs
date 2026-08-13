import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { execFile, spawn } from "node:child_process";
import { isAllowedControlOrigin, MAX_AUTOMATION_VIDEO_URLS, parseVideoUrls } from "./control-utils.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const inputHtmlPath = path.join(projectRoot, "automation", "video-input.html");
const runnerPath = path.join(projectRoot, "automation", "captionflow-runner.mjs");
const outputPath = path.join(projectRoot, "output");
const port = Number(process.env.CAPTIONFLOW_AUTOMATION_INPUT_PORT) || 8791;
const maxRequestBytes = 32 * 1024;
const promptName = "Resumen ejecutivo brutal: extrae lo esencial, elimina ruido y detecta implicaciones reales";
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const ownedServices = new Map();
let runnerChild;
let shuttingDown = false;

function responseHeaders(origin) {
  return {
    ...(origin ? { "access-control-allow-origin": origin, vary: "Origin" } : {}),
    "cache-control": "no-store"
  };
}

function sendJson(response, statusCode, payload, origin) {
  response.writeHead(statusCode, { ...responseHeaders(origin), "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}

function sendText(response, statusCode, message, origin) {
  response.writeHead(statusCode, { ...responseHeaders(origin), "content-type": "text/plain; charset=utf-8" });
  response.end(message);
}

async function readRequestBody(request) {
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    totalBytes += chunk.length;
    if (totalBytes > maxRequestBytes) throw new Error("La petición supera el tamaño máximo permitido.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function requestText(url, options = {}) {
  const parsed = new URL(url);
  return new Promise((resolve, reject) => {
    const body = options.body || "";
    const request = http.request(
      {
        hostname: parsed.hostname,
        port: Number(parsed.port || 80),
        path: parsed.pathname + parsed.search,
        method: options.method || "GET",
        headers: {
          ...(body ? { "content-type": "application/json", "content-length": Buffer.byteLength(body) } : {}),
          ...(options.headers || {})
        },
        timeout: options.timeoutMs || 4000
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () => {
          resolve({
            status: response.statusCode || 0,
            body: Buffer.concat(chunks).toString("utf8")
          });
        });
      }
    );
    request.on("timeout", () => request.destroy(new Error("timeout")));
    request.on("error", reject);
    if (body) request.write(body);
    request.end();
  });
}

async function probe(url) {
  const startedAt = Date.now();
  try {
    const response = await requestText(url);
    return {
      ok: response.status >= 200 && response.status < 400,
      status: response.status,
      durationMs: Date.now() - startedAt
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error)
    };
  }
}

async function readJsonEndpoint(url) {
  const response = await requestText(url);
  if (response.status < 200 || response.status >= 300) {
    throw new Error("HTTP " + response.status);
  }
  return JSON.parse(response.body);
}

async function collectHealth() {
  const frontend = await probe("http://127.0.0.1:5174/");
  const backend = await probe("http://127.0.0.1:8787/api/settings");
  const cdp = await probe("http://127.0.0.1:9222/json/version");
  const checks = [
    { id: "frontend", label: "Frontend CaptionFlow", ...frontend },
    { id: "backend", label: "Backend API", ...backend },
    { id: "cdp", label: "Conexión del navegador CDP", ...cdp }
  ];

  let favoriteCheck = { id: "favorites", label: "Cinco modelos favoritos", ok: false, detail: "No comprobado." };
  if (backend.ok) {
    try {
      const payload = await readJsonEndpoint("http://127.0.0.1:8787/api/favorite-models");
      const favorites = Array.isArray(payload.favorites) ? payload.favorites : [];
      const hasThinking = favorites.some((item) => /thinking/i.test(String(item.label || item.modelId || "")));
      favoriteCheck = {
        id: "favorites",
        label: "Cinco modelos favoritos",
        ok: favorites.length === 5 && !hasThinking,
        detail: favorites.length + " encontrados" + (hasThinking ? "; hay un modelo thinking." : ".")
      };
    } catch (error) {
      favoriteCheck.detail = error instanceof Error ? error.message : String(error);
    }
  } else {
    favoriteCheck.detail = "Backend no disponible.";
  }
  checks.push(favoriteCheck);

  let promptCheck = { id: "prompt", label: "Prompt ejecutivo", ok: false, detail: "No comprobado." };
  if (backend.ok) {
    try {
      const payload = await readJsonEndpoint("http://127.0.0.1:8787/api/prompts");
      const prompts = Array.isArray(payload.prompts) ? payload.prompts : [];
      const found = prompts.some((item) => item.name === promptName);
      promptCheck = {
        id: "prompt",
        label: "Prompt ejecutivo",
        ok: found,
        detail: found ? "Disponible." : "No encontrado."
      };
    } catch (error) {
      promptCheck.detail = error instanceof Error ? error.message : String(error);
    }
  } else {
    promptCheck.detail = "Backend no disponible.";
  }
  checks.push(promptCheck);

  const localFiles = [
    {
      id: "ytdlp",
      label: "yt-dlp",
      filePath: path.join(projectRoot, "bin", process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp")
    },
    { id: "prompts-folder", label: "Carpeta de prompts", filePath: path.join(projectRoot, "prompts") },
    { id: "storage", label: "Almacenamiento documental", filePath: outputPath }
  ];
  for (const item of localFiles) {
    try {
      await fs.access(item.filePath);
      checks.push({ id: item.id, label: item.label, ok: true, detail: "Disponible." });
    } catch {
      checks.push({ id: item.id, label: item.label, ok: false, detail: "No encontrado: " + item.filePath });
    }
  }

  return {
    ok: checks.every((check) => check.ok),
    checkedAt: new Date().toISOString(),
    checks,
    runner: {
      running: Boolean(runnerChild && runnerChild.exitCode === null),
      ownedServices: Array.from(ownedServices.keys())
    }
  };
}

function spawnService(name, args) {
  if (ownedServices.has(name)) return ownedServices.get(name);
  const child = spawn(npmCommand, args, {
    cwd: projectRoot,
    env: process.env,
    shell: true,
    stdio: "inherit",
    windowsHide: true
  });
  ownedServices.set(name, child);
  child.on("exit", () => {
    if (ownedServices.get(name) === child) ownedServices.delete(name);
  });
  return child;
}

async function ensureServices() {
  const frontend = await probe("http://127.0.0.1:5174/");
  const backend = await probe("http://127.0.0.1:8787/api/settings");
  if (!backend.ok) spawnService("backend", ["run", "dev:server"]);
  if (!frontend.ok) spawnService("frontend", ["run", "dev:client"]);
}

function stopChild(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) {
      resolve();
      return;
    }
    if (process.platform === "win32" && child.pid) {
      execFile("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true }, () => resolve());
      return;
    }
    child.once("exit", resolve);
    child.kill("SIGTERM");
  });
}

async function restartServices() {
  if (runnerChild && runnerChild.exitCode === null) {
    throw new Error("No se puede reiniciar mientras hay un lote en ejecución.");
  }
  const children = Array.from(ownedServices.values());
  await Promise.all(children.map(stopChild));
  ownedServices.clear();
  await new Promise((resolve) => setTimeout(resolve, 750));
  await ensureServices();
  return { mode: "services", health: await collectHealth() };
}

function startRunner(urls) {
  if (runnerChild && runnerChild.exitCode === null) {
    throw new Error("Ya hay un lote en ejecución.");
  }
  runnerChild = spawn(process.execPath, [runnerPath, "--direct-videos", urls.join(","), "--yes"], {
    cwd: projectRoot,
    env: process.env,
    stdio: "inherit",
    windowsHide: true
  });
  runnerChild.on("exit", (code) => {
    console.log("Control: el lote terminó con código " + (code ?? 0) + ".");
    runnerChild = undefined;
  });
}

async function main() {
  const html = await fs.readFile(inputHtmlPath, "utf8");
  const server = http.createServer(async (request, response) => {
    const origin = request.headers.origin;
    if (!isAllowedControlOrigin(origin, port)) {
      sendText(response, 403, "Origen no permitido");
      return;
    }

    const requestUrl = new URL(request.url || "/", "http://" + (request.headers.host || "127.0.0.1"));
    try {
      if (request.method === "GET" && requestUrl.pathname === "/") {
        response.writeHead(200, { ...responseHeaders(origin), "content-type": "text/html; charset=utf-8" });
        response.end(html);
        return;
      }
      if (request.method === "GET" && requestUrl.pathname === "/health") {
        sendJson(response, 200, await collectHealth(), origin);
        return;
      }
      if (request.method === "POST" && requestUrl.pathname === "/restart") {
        sendJson(response, 200, await restartServices(), origin);
        return;
      }
      if (request.method === "POST" && requestUrl.pathname === "/submit") {
        const payload = JSON.parse(await readRequestBody(request));
        if (payload.confirmed !== true) throw new Error("Confirma explícitamente la ejecución del lote.");
        const urls = parseVideoUrls(payload.urls, MAX_AUTOMATION_VIDEO_URLS);
        startRunner(urls);
        sendJson(response, 202, { ok: true, count: urls.length, message: "Lote iniciado." }, origin);
        return;
      }
      sendText(response, 404, "Not found", origin);
    } catch (error) {
      sendText(response, error instanceof Error ? 409 : 500, error instanceof Error ? error.message : String(error), origin);
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  await ensureServices();
  console.log("CaptionFlow control disponible en http://127.0.0.1:" + port + "/");
  console.log("Comprobación: http://127.0.0.1:" + port + "/health");

  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    await stopChild(runnerChild);
    await Promise.all(Array.from(ownedServices.values()).map(stopChild));
    server.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

await main();

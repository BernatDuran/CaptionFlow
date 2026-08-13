import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const automationOutputDir = path.join(projectRoot, "outputs", "automation");
const inputHtmlPath = path.join(projectRoot, "automation", "video-input.html");

const promptName = "Resumen ejecutivo brutal: extrae lo esencial, elimina ruido y detecta implicaciones reales";
const maxVideoUrls = 20;

const defaults = {
  appUrl: process.env.CAPTIONFLOW_URL || "http://127.0.0.1:5174/",
  cdpUrl: process.env.PW_CDP_URL || "http://127.0.0.1:9222",
  processTimeoutMs: Number(process.env.CAPTIONFLOW_AUTOMATION_PROCESS_TIMEOUT_MS) || 15 * 60 * 1000,
  settleMs: Number(process.env.CAPTIONFLOW_AUTOMATION_SETTLE_MS) || 1500,
  stabilityPollMs: Number(process.env.CAPTIONFLOW_AUTOMATION_STABILITY_POLL_MS) || 500,
  stabilityChecks: Number(process.env.CAPTIONFLOW_AUTOMATION_STABILITY_CHECKS) || 2,
  fallbackCheckpointMs: Number(process.env.CAPTIONFLOW_AUTOMATION_FALLBACK_MS) || 2 * 60 * 1000,
  postCloseWaitMs: Number(process.env.CAPTIONFLOW_AUTOMATION_POST_CLOSE_MS) || 2000,
  inputPort: Number(process.env.CAPTIONFLOW_AUTOMATION_INPUT_PORT) || 8791,
  modelCount: 2,
  videoCount: 1,
  leaveFinalModalOpen: true,
  interactive: false,
  prefillVideos: undefined
};

function parsePositiveInteger(value, label) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${label} debe ser un entero positivo.`);
  }
  return parsed;
}

function parseArgs(argv) {
  const options = {
    ...defaults,
    mode: "test",
    logFile: undefined,
    resumeFile: undefined,
    fullRunRequested: false,
    interactive: false,
    prefillVideos: undefined,
    directVideos: undefined,
    confirmed: false
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--full-run") {
      options.fullRunRequested = true;
      options.mode = "full";
      options.modelCount = 5;
      options.videoCount = 5;
      options.leaveFinalModalOpen = false;
      continue;
    }
    if (argument === "--interactive") {
      options.interactive = true;
      options.mode = "interactive";
      options.modelCount = 5;
      options.leaveFinalModalOpen = false;
      continue;
    }
    if (argument === "--videos") {
      options.prefillVideos = argv[++index];
      options.interactive = true;
      options.mode = "interactive";
      options.modelCount = 5;
      options.leaveFinalModalOpen = false;
      continue;
    }
    if (argument === "--direct-videos") {
      options.directVideos = argv[++index];
      options.mode = "interactive";
      options.modelCount = 5;
      options.leaveFinalModalOpen = false;
      continue;
    }
    if (argument === "--input-port") {
      options.inputPort = parsePositiveInteger(argv[++index], "--input-port");
      continue;
    }
    if (argument === "--model-count") {
      options.modelCount = parsePositiveInteger(argv[++index], "--model-count");
      continue;
    }
    if (argument === "--video-count") {
      options.videoCount = parsePositiveInteger(argv[++index], "--video-count");
      continue;
    }
    if (argument === "--cdp-url") {
      options.cdpUrl = argv[++index];
      continue;
    }
    if (argument === "--app-url") {
      options.appUrl = argv[++index];
      continue;
    }
    if (argument === "--log-file") {
      options.logFile = argv[++index];
      continue;
    }
    if (argument === "--resume") {
      options.resumeFile = argv[++index];
      continue;
    }
    if (argument === "--no-leave-final-modal-open") {
      options.leaveFinalModalOpen = false;
      continue;
    }
    if (argument === "--yes") {
      options.confirmed = true;
      continue;
    }
    if (argument === "--help" || argument === "-h") {
      printHelp();
      process.exit(0);
    }
    throw new Error(`Argumento no reconocido: ${argument}`);
  }

  if (options.videoCount > maxVideoUrls) {
    throw new Error(`--video-count no puede superar ${maxVideoUrls}.`);
  }
  if (!options.confirmed) {
    throw new Error("Esta automatización ejecuta modelos reales. Repite la orden con --yes después de revisar el alcance.");
  }

  return options;
}

function printHelp() {
  console.log(`Uso:
  npm run automation:smoke -- --direct-videos "https://youtu.be/..." --yes
  npm run automation:full -- --direct-videos "https://youtu.be/uno,..." --yes
  npm run dev:automation

Opciones:
  --full-run                       Ejecuta los vídeos indicados con los 5 favoritos.
  --interactive                    Abre el campo para pegar hasta 20 enlaces.
  --videos <url1,url2,...>         Prefill del campo y arranque automático.
  --direct-videos <url1,url2,...>  Procesa enlaces recibidos por el panel local.
  --input-port <n>                 Puerto local del campo, por defecto 8791.
  --model-count <n>                Limita el número de favoritos.
  --video-count <n>                Limita el número de vídeos.
  --cdp-url <url>                  Endpoint CDP, por defecto http://127.0.0.1:9222.
  --app-url <url>                  URL local, por defecto http://127.0.0.1:5174/.
  --log-file <path>                Ruta del manifiesto JSON de ejecución.
  --resume <path>                  Reanuda un manifiesto con ejecuciones ya completadas.
  --no-leave-final-modal-open      Cierra también el último resultado de la prueba.
  --yes                            Confirma que se ejecutarán modelos reales y se consumirá cuota.
`);
}

function now() {
  return new Date().toISOString();
}

function slugify(value) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 90) || "run";
}

function normalizeUrl(value) {
  return value.endsWith("/") ? value : `${value}/`;
}

function cleanVideoUrl(value) {
  return String(value ?? "").trim().replace(/[\])}>.,;]+$/g, "");
}

function parseVideoUrls(raw) {
  const values = Array.isArray(raw) ? raw : String(raw ?? "").split(/[,\r\n]+/);
  const urls = values.map(cleanVideoUrl).filter(Boolean);
  if (urls.length === 0) {
    throw new Error("No se recibió ningún enlace de YouTube.");
  }
  if (urls.length > maxVideoUrls) {
    throw new Error("El máximo es de " + maxVideoUrls + " enlaces por lote.");
  }

  for (const value of urls) {
    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      throw new Error("URL no válida: " + value);
    }
    const hostname = parsed.hostname.toLowerCase();
    const allowedHost = hostname === "youtu.be" || hostname === "youtube.com" || hostname.endsWith(".youtube.com");
    if (parsed.protocol !== "https:" || !allowedHost) {
      throw new Error("No parece un enlace de YouTube válido: " + value);
    }
  }
  return urls;
}

async function collectVideoUrls(context, options) {
  console.log("INPUT Preparando la pantalla de enlaces.");
  const html = await fs.readFile(inputHtmlPath, "utf8");
  let resolveSubmission;
  const submission = new Promise((resolve) => {
    resolveSubmission = resolve;
  });

  const server = http.createServer((request, response) => {
    const requestUrl = new URL(request.url || "/", "http://" + (request.headers.host || "127.0.0.1"));
    if (request.method === "GET" && requestUrl.pathname === "/") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      response.end(html);
      return;
    }
    if (request.method === "POST" && requestUrl.pathname === "/submit") {
      const chunks = [];
      request.on("data", (chunk) => chunks.push(chunk));
      request.on("end", () => {
        try {
          const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          const urls = parseVideoUrls(payload.urls);
          response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
          response.end(JSON.stringify({ ok: true, count: urls.length }));
          console.log("INPUT Lote validado: " + urls.length + " enlaces.");
          resolveSubmission(urls);
        } catch (error) {
          response.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
          response.end(error instanceof Error ? error.message : String(error));
        }
      });
      return;
    }
    response.writeHead(404);
    response.end("Not found");
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.inputPort, "127.0.0.1", resolve);
  });
  console.log("INPUT Servidor local listo en el puerto " + options.inputPort + ".");

  const inputPage = await context.newPage();
  console.log("INPUT Ventana de entrada creada.");
  const query = options.prefillVideos ? "?prefill=" + encodeURIComponent(options.prefillVideos) : "";
  try {
    await inputPage.goto("http://127.0.0.1:" + options.inputPort + "/" + query, { waitUntil: "domcontentloaded" });
    console.log("INPUT Formulario abierto.");
    return await submission;
  } finally {
    await inputPage.close().catch(() => {});
    server.closeAllConnections?.();
    server.close();
  }
}

async function wait(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function ensureDirectory(directory) {
  await fs.mkdir(directory, { recursive: true });
}

async function writeJson(filePath, value) {
  await ensureDirectory(path.dirname(filePath));
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function countExactly(locator, label) {
  const count = await locator.count();
  if (count !== 1) {
    throw new Error(`${label}: se esperaban 1 elemento y se encontraron ${count}.`);
  }
  return locator;
}

async function isVisible(locator) {
  try {
    return await locator.isVisible();
  } catch {
    return false;
  }
}

async function connectToApp(options) {
  let browser;
  try {
    browser = await chromium.connectOverCDP(options.cdpUrl, { timeout: 10_000 });
  } catch (error) {
    throw new Error(
      `No se pudo conectar a Edge/Chromium por CDP en ${options.cdpUrl}. ` +
      "Inicia una instancia autenticada con --remote-debugging-port=9222.",
      { cause: error }
    );
  }

  const contexts = browser.contexts();
  if (contexts.length === 0) {
    throw new Error("La instancia CDP no tiene ningún contexto de navegador disponible.");
  }

  const expectedUrl = normalizeUrl(options.appUrl);
  const pages = contexts.flatMap((context) => context.pages());
  const matchingPages = pages.filter((page) => page.url().startsWith(options.appUrl));
  let page;

  if (matchingPages.length === 1) {
    page = matchingPages[0];
  } else if (matchingPages.length > 1) {
    const exactMatches = matchingPages.filter((candidate) => normalizeUrl(candidate.url()) === expectedUrl);
    if (exactMatches.length !== 1) {
      throw new Error("Hay varias pestañas de CaptionFlow y no se puede elegir una de forma segura.");
    }
    page = exactMatches[0];
  } else {
    page = await contexts[0].newPage();
    await page.goto(options.appUrl, { waitUntil: "domcontentloaded" });
  }

  await page.bringToFront();
  const urlInput = page.locator("#youtube-url");
  await urlInput.waitFor({ state: "visible", timeout: 15_000 });
  return { browser, page, context: contexts[0] };
}

async function openFavorites(page) {
  const trigger = await countExactly(
    page.locator('button[aria-label^="Cambiar modelo. Actual:"]'),
    "Selector de modelo favorito"
  );
  const popoverLocator = page.locator('div.favorite-model-popover[role="dialog"]');
  if (!(await isVisible(popoverLocator))) await trigger.click();

  const popover = await countExactly(popoverLocator, "Popover de modelos favoritos");
  await popover.waitFor({ state: "visible", timeout: 5_000 });
  const rows = popover.locator("button.favorite-model-option");
  const rowsDeadline = Date.now() + 10_000;
  let rowCount = await rows.count();
  while (rowCount === 0 && Date.now() < rowsDeadline) {
    await page.waitForTimeout(250);
    rowCount = await rows.count();
  }
  if (rowCount === 0) throw new Error("El popover de favoritos no terminó de cargar sus modelos.");
  return { trigger, popover };
}

async function readFavoriteModels(page) {
  const { popover } = await openFavorites(page);
  const rows = popover.locator("button.favorite-model-option");
  const rowCount = await rows.count();
  const labels = (await popover.locator("button.favorite-model-option .favorite-model-copy strong").allTextContents())
    .map((label) => label.trim())
    .filter(Boolean);

  if (rowCount !== 5 || labels.length !== 5) {
    throw new Error(`Se esperaban exactamente 5 modelos favoritos y se encontraron ${rowCount}.`);
  }
  if (labels.some((label) => /thinking/i.test(label))) {
    throw new Error("La lista de favoritos contiene un modelo con 'thinking'; se detiene la automatización.");
  }

  for (const row of await rows.all()) {
    if (!(await row.isEnabled())) {
      throw new Error("Hay un modelo favorito no disponible o deshabilitado.");
    }
  }

  await page.keyboard.press("Escape");
  await popover.waitFor({ state: "hidden", timeout: 5_000 });
  return labels.map((label) => ({ label }));
}

async function selectFavoriteModel(page, modelLabel) {
  const { popover } = await openFavorites(page);
  const option = await countExactly(
    popover.locator("button.favorite-model-option").filter({ hasText: modelLabel }),
    `Modelo favorito ${modelLabel}`
  );
  const isActive = (await option.getAttribute("aria-current")) === "true";

  if (isActive) {
    await page.keyboard.press("Escape");
    await popover.waitFor({ state: "hidden", timeout: 5_000 });
    return;
  }

  const responsePromise = page.waitForResponse(
    (response) => response.url().includes("/api/settings/active-model") && response.request().method() === "PUT",
    { timeout: 15_000 }
  );
  await option.click();
  const response = await responsePromise;
  if (!response.ok()) {
    throw new Error(`La selección del modelo ${modelLabel} devolvió HTTP ${response.status()}.`);
  }
  await popover.waitFor({ state: "hidden", timeout: 5_000 });
}

async function selectPrompt(page) {
  const promptSelect = await countExactly(
    page.locator("label.field").filter({ hasText: "Tipo de procesamiento" }).locator("select"),
    "Selector de tipo de procesamiento"
  );
  const optionTexts = (await promptSelect.locator("option").allTextContents()).map((text) => text.trim());
  if (!optionTexts.includes(promptName)) {
    throw new Error(`No se encontró el prompt exacto: ${promptName}`);
  }
  await promptSelect.selectOption({ label: promptName });
  if ((await promptSelect.inputValue()) === "") {
    throw new Error("El selector de prompt quedó vacío después de seleccionarlo.");
  }
}

async function fillVideo(page, videoUrl) {
  const urlInput = await countExactly(page.locator("#youtube-url"), "Campo URL de YouTube");
  await urlInput.fill(videoUrl);
  if ((await urlInput.inputValue()) !== videoUrl) {
    throw new Error("La URL no quedó aplicada en el campo de YouTube.");
  }
}

async function waitForResultModal(page, options, log) {
  const modal = page.locator("section.result-modal");
  const errors = page.locator('section.error-summary[role="alert"]');
  const confirmations = page.locator("section.process-confirm-modal");
  const startedAt = Date.now();
  let fallbackLogged = false;

  while (Date.now() - startedAt < options.processTimeoutMs) {
    if (await isVisible(modal)) return modal;

    if (await isVisible(confirmations)) {
      throw new Error("CaptionFlow pide confirmar límites de contexto desconocidos; no se confirma automáticamente.");
    }

    if (await isVisible(errors)) {
      throw new Error(`CaptionFlow mostró un error: ${(await errors.innerText()).trim()}`);
    }

    if (!fallbackLogged && Date.now() - startedAt >= options.fallbackCheckpointMs) {
      fallbackLogged = true;
      log("warning", "No apareció todavía el modal tras el punto de control de 2 minutos; se sigue esperando el estado real del proceso.");
    }

    await page.waitForTimeout(500);
  }

  throw new Error(`El modal de resultado no apareció en ${Math.round(options.processTimeoutMs / 60_000)} minutos.`);
}

async function waitForStableResult(modal, options) {
  await modal.waitFor({ state: "visible", timeout: 5_000 });
  await wait(options.settleMs);

  const markdown = modal.locator("article.markdown-preview");
  let previous = "";
  let stableChecks = 0;
  let latest = "";

  for (let attempt = 0; attempt < 20; attempt += 1) {
    latest = (await markdown.innerText()).trim();
    if (latest && latest === previous) {
      stableChecks += 1;
      if (stableChecks >= options.stabilityChecks) return latest;
    } else {
      stableChecks = 0;
    }
    previous = latest;
    await wait(options.stabilityPollMs);
  }

  if (!latest) throw new Error("El modal apareció, pero no contiene resultado Markdown.");
  return latest;
}

async function captureResult(page, modal, markdown, job, outputDir) {
  const metadata = await modal.locator(".metadata-row").innerText().catch(() => "");
  const subtitle = await modal.locator(".modal-header p").innerText().catch(() => "");
  const videoTitle = await modal.locator(".result-video-title").innerText().catch(() => "");
  const resultSlug = `${String(job.index).padStart(2, "0")}-${slugify(job.modelLabel)}`;
  const markdownPath = path.join(outputDir, `${resultSlug}.md`);
  const screenshotPath = path.join(outputDir, `${resultSlug}.png`);
  await fs.writeFile(markdownPath, `${markdown}\n`, "utf8");
  await modal.screenshot({ path: screenshotPath });

  return {
    metadata,
    subtitle,
    videoTitle,
    markdownLength: markdown.length,
    markdownPath,
    screenshotPath,
    capturedAt: now(),
    url: page.url()
  };
}

async function closeResultModal(page, modal, options) {
  const closeButton = await countExactly(modal.locator("button.result-close-button"), "Botón de cierre del resultado");
  await closeButton.click();
  await modal.waitFor({ state: "hidden", timeout: 5_000 });
  await wait(options.postCloseWaitMs);
}

async function closeExistingResultModal(page, options) {
  const modal = page.locator("section.result-modal");
  if (!(await isVisible(modal))) return false;
  await closeResultModal(page, modal, options);
  return true;
}

async function processOne(page, options, job, outputDir, log) {
  const startedAt = now();
  const startedMs = Date.now();
  job.status = "running";
  job.startedAt = startedAt;
  log("info", `Procesando vídeo ${job.videoIndex} con ${job.modelLabel}.`);

  await selectFavoriteModel(page, job.modelLabel);
  await selectPrompt(page);
  await fillVideo(page, job.videoUrl);

  const processButton = await countExactly(page.getByRole("button", { name: "Procesar", exact: true }), "Botón Procesar");
  if (!(await processButton.isEnabled())) throw new Error("El botón Procesar está deshabilitado.");
  await processButton.click();

  const modal = await waitForResultModal(page, options, log);
  const markdown = await waitForStableResult(modal, options);
  const captured = await captureResult(page, modal, markdown, job, outputDir);

  job.status = "completed";
  job.finishedAt = now();
  job.durationMs = Date.now() - startedMs;
  job.result = captured;
  log("info", `Resultado completado para ${job.modelLabel}: ${captured.markdownLength} caracteres visibles.`);

  const isFinalJob = job.index === options.totalJobs && options.leaveFinalModalOpen;
  if (isFinalJob) {
    job.modalLeftOpen = true;
    log("info", "La prueba terminó y el último modal queda abierto para comprobación manual.");
    return;
  }

  await closeResultModal(page, modal, options);
  job.modalLeftOpen = false;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const runStartedAt = now();
  const timestamp = runStartedAt.replace(/[:.]/g, "-");
  let resumeManifest;
  if (options.resumeFile) {
    const resumePath = path.resolve(options.resumeFile);
    resumeManifest = JSON.parse(await fs.readFile(resumePath, "utf8"));
    if (!resumeManifest || !Array.isArray(resumeManifest.jobs) || !Array.isArray(resumeManifest.models)) {
      throw new Error("El manifiesto indicado para reanudar no tiene el formato esperado.");
    }
    if (options.fullRunRequested) {
      options.mode = "full";
      options.videoCount = resumeManifest.videoUrls?.length || options.videoCount;
      options.modelCount = 5;
      options.leaveFinalModalOpen = false;
    } else {
      options.mode = resumeManifest.mode || options.mode;
      options.videoCount = resumeManifest.videoUrls?.length || options.videoCount;
      options.modelCount = resumeManifest.models.length;
      options.leaveFinalModalOpen = options.mode === "test";
    }
  }
  const resumeFullRun = Boolean(resumeManifest && options.fullRunRequested);
  let runVideoUrls = resumeManifest
    ? (options.fullRunRequested
        ? (resumeManifest.videoUrls || []).slice(0, options.videoCount)
        : (resumeManifest.videoUrls || []).slice(0, options.videoCount))
    : (options.directVideos
        ? parseVideoUrls(options.directVideos)
        : []);
  if (!resumeManifest && options.directVideos) {
    options.videoCount = runVideoUrls.length;
  }
  if (!options.interactive && runVideoUrls.length === 0) {
    throw new Error("Indica los vídeos con --direct-videos o abre el panel con npm run dev:automation.");
  }

  const outputDir = options.resumeFile
    ? path.dirname(path.resolve(options.resumeFile))
    : path.join(automationOutputDir, options.mode === "full" ? `full-${timestamp}` : `test-${timestamp}`);
  await ensureDirectory(outputDir);

  const logFile = options.resumeFile
    ? path.resolve(options.resumeFile)
    : options.logFile
      ? path.resolve(options.logFile)
      : path.join(outputDir, "run.json");
  const manifest = resumeManifest || {
    version: 1,
    mode: options.mode,
    startedAt: runStartedAt,
    finishedAt: null,
    appUrl: options.appUrl,
    cdpUrl: options.cdpUrl,
    prompt: promptName,
    videoUrls: runVideoUrls,
    modelLimit: options.modelCount,
    timings: {
      settleMs: options.settleMs,
      stabilityPollMs: options.stabilityPollMs,
      stabilityChecks: options.stabilityChecks,
      fallbackCheckpointMs: options.fallbackCheckpointMs,
      postCloseWaitMs: options.postCloseWaitMs,
      processTimeoutMs: options.processTimeoutMs
    },
    jobs: [],
    status: "starting"
  };
  if (resumeManifest) {
    manifest.resumedAt = runStartedAt;
    manifest.finishedAt = null;
    manifest.status = "starting";
    manifest.mode = options.mode;
    manifest.prompt = promptName;
    manifest.videoUrls = runVideoUrls;
    manifest.modelLimit = options.modelCount;
    manifest.appUrl = options.appUrl;
    manifest.cdpUrl = options.cdpUrl;
  }

  const log = (level, message) => {
    const line = `[${now()}] ${level.toUpperCase()} ${message}`;
    console.log(line);
  };
  const persist = async () => writeJson(logFile, manifest);
  await persist();

  let browser;
  try {
    const connection = await connectToApp(options);
    browser = connection.browser;
    const { context } = connection;
    let page = connection.page;
    await closeExistingResultModal(page, options);
    if (options.interactive) {
      runVideoUrls = await collectVideoUrls(context, options);
      options.videoCount = runVideoUrls.length;
      manifest.mode = "interactive";
      manifest.videoUrls = runVideoUrls;
      manifest.modelLimit = options.modelCount;
      const refreshedPages = context.pages().filter((candidate) => candidate.url().startsWith(options.appUrl));
      if (refreshedPages.length !== 1) {
        throw new Error("No se pudo recuperar la pestaña de CaptionFlow después de cerrar la pantalla de enlaces.");
      }
      page = refreshedPages[0];
      await page.locator("#youtube-url").waitFor({ state: "visible", timeout: 15_000 });
      log("info", "Enlaces recibidos: " + runVideoUrls.length + ".");
      await persist();
    }
    const models = await readFavoriteModels(page);
    const selectedModels = resumeFullRun
      ? models.slice(0, options.modelCount)
      : resumeManifest
      ? resumeManifest.models.map(({ label }) => {
          const visibleModel = models.find((model) => model.label === label);
          if (!visibleModel) throw new Error(`El modelo del manifiesto ya no está visible: ${label}`);
          return visibleModel;
        })
      : models.slice(0, options.modelCount);
    if (selectedModels.length !== options.modelCount) {
      throw new Error(`No hay ${options.modelCount} favoritos disponibles para la prueba.`);
    }

    manifest.models = selectedModels;
    manifest.status = "running";
    await persist();
    log("info", `Modelos seleccionados: ${selectedModels.map((model) => model.label).join(" | ")}`);

    const jobs = resumeManifest
      ? resumeFullRun
        ? (() => {
            const previousJobs = new Map(
              manifest.jobs
                .filter((job) => job.status === "completed")
                .map((job) => [`${job.videoUrl}\u0000${job.modelLabel}`, job])
            );
            const fullJobs = [];
            for (let videoIndex = 0; videoIndex < options.videoCount; videoIndex += 1) {
              for (const model of selectedModels) {
                const index = fullJobs.length + 1;
                const videoUrl = runVideoUrls[videoIndex];
                const key = `${videoUrl}\u0000${model.label}`;
                const previous = previousJobs.get(key);
                fullJobs.push(
                  previous
                    ? { ...previous, index, videoIndex: videoIndex + 1, videoUrl, modelLabel: model.label }
                    : {
                        index,
                        videoIndex: videoIndex + 1,
                        videoUrl,
                        modelLabel: model.label,
                        status: "pending"
                      }
                );
              }
            }
            return fullJobs;
          })()
        : manifest.jobs
      : (() => {
          const pendingJobs = [];
          for (let videoIndex = 0; videoIndex < options.videoCount; videoIndex += 1) {
            for (const model of selectedModels) {
              pendingJobs.push({
                index: pendingJobs.length + 1,
                videoIndex: videoIndex + 1,
                videoUrl: runVideoUrls[videoIndex],
                modelLabel: model.label,
                status: "pending"
              });
            }
          }
          return pendingJobs;
        })();
    for (const job of jobs) {
      if (job.status !== "completed") {
        job.status = "pending";
        delete job.error;
        delete job.finishedAt;
        delete job.result;
      }
    }
    options.totalJobs = jobs.length;
    manifest.jobs = jobs;
    await persist();

    for (const job of jobs) {
      if (job.status === "completed") continue;
      try {
        await processOne(page, options, job, outputDir, log);
        await persist();
      } catch (error) {
        job.status = "error";
        job.finishedAt = now();
        job.error = error instanceof Error ? error.message : String(error);
        manifest.status = "error";
        await persist();
        throw error;
      }
    }

    manifest.status = "completed";
    manifest.finishedAt = now();
    await persist();
    console.log(`Prueba completada. Revisa el resultado visible en CaptionFlow y el manifiesto: ${logFile}`);
  } catch (error) {
    manifest.finishedAt = now();
    if (manifest.status !== "error") manifest.status = "error";
    await persist();
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  } finally {
    // `connectOverCDP` attaches to the user's browser. Do not close it here.
    // The Node process can finish without sending a Browser.close command.
    browser = undefined;
  }
}

await main();
process.exit(process.exitCode ?? 0);

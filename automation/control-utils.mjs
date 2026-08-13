export const MAX_AUTOMATION_VIDEO_URLS = 20;

export function cleanVideoUrl(value) {
  return String(value ?? "").trim().replace(/[\])}>.,;]+$/g, "");
}

export function parseVideoUrls(raw, maxVideoUrls = MAX_AUTOMATION_VIDEO_URLS) {
  const values = Array.isArray(raw) ? raw : String(raw ?? "").split(/[,\r\n]+/);
  const urls = values.map(cleanVideoUrl).filter(Boolean);
  if (urls.length === 0) throw new Error("No se recibió ningún enlace de YouTube.");
  if (urls.length > maxVideoUrls) throw new Error(`El máximo es de ${maxVideoUrls} enlaces por lote.`);

  for (const value of urls) {
    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      throw new Error(`URL no válida: ${value}`);
    }
    const hostname = parsed.hostname.toLowerCase();
    const allowedHost = hostname === "youtu.be" || hostname === "youtube.com" || hostname.endsWith(".youtube.com");
    if (parsed.protocol !== "https:" || !allowedHost) {
      throw new Error(`No parece un enlace de YouTube válido: ${value}`);
    }
  }
  return [...new Set(urls)];
}

export function isAllowedControlOrigin(origin, port) {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const localHost = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
    return parsed.protocol === "http:" && localHost && parsed.port === String(port);
  } catch {
    return false;
  }
}

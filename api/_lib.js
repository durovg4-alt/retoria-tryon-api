// Общие помощники для serverless-функций Vercel (/api/*).
import net from "node:net";

export const MAX_IMAGE_BYTES = 6_000_000;
export const MAX_BODY_BYTES = 14_000_000;

export function setCors(req, res) {
  const allowed = String(process.env.ALLOWED_ORIGINS || "*")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const origin = req.headers.origin;
  let allowOrigin = "*";
  if (!allowed.includes("*")) {
    allowOrigin = origin && allowed.includes(origin) ? origin : allowed[0] || "*";
  } else if (origin) {
    allowOrigin = origin;
  }
  res.setHeader("Access-Control-Allow-Origin", allowOrigin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Max-Age", "86400");
}

export function handlePreflight(req, res) {
  setCors(req, res);
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return true;
  }
  return false;
}

export function send(req, res, status, body) {
  setCors(req, res);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

export const clientIp = (req) =>
  String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "local")
    .split(",")[0]
    .trim();

export function limiter(perHour) {
  const hits = new Map();
  return (ip) => {
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < 3_600_000);
    if (recent.length >= perHour) return true;
    hits.set(ip, [...recent, now]);
    return false;
  };
}

export async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      throw Object.assign(new Error("Слишком большой запрос"), { status: 413 });
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return JSON.parse(raw || "{}");
}

export function checkDataUrl(dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl || "");
  if (!m) throw Object.assign(new Error("Нужна картинка JPG, PNG или WebP"), { status: 400 });
  const buf = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
  if (!buf.length || buf.length > MAX_IMAGE_BYTES) {
    throw Object.assign(new Error("Фото слишком большое (макс. 6 МБ)"), { status: 413 });
  }
  return { type: m[1], buf };
}

function isPrivateHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (net.isIP(host)) {
    if (host === "::1" || host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd")) return true;
    const parts = host.split(".").map(Number);
    if (parts.length === 4) {
      if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
      if (parts[0] === 169 && parts[1] === 254) return true;
      if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
      if (parts[0] === 192 && parts[1] === 168) return true;
    }
  }
  return false;
}

export async function resolveImageBlob(item, index) {
  if (item?.image && String(item.image).startsWith("data:")) {
    const { type, buf } = checkDataUrl(item.image);
    const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
    return { blob: new Blob([buf], { type }), name: `product-${index + 1}.${ext}` };
  }
  if (!item?.imageUrl) {
    throw Object.assign(new Error("Не передано фото товара для примерки"), { status: 400 });
  }
  let u;
  try {
    u = new URL(String(item.imageUrl));
  } catch {
    throw Object.assign(new Error("Некорректный адрес фото товара"), { status: 400 });
  }
  if (u.protocol !== "https:" || isPrivateHost(u.hostname)) {
    throw Object.assign(new Error("Разрешены только публичные HTTPS-ссылки на фото товара"), { status: 400 });
  }
  const resp = await fetch(u.toString(), { signal: AbortSignal.timeout(15_000) });
  if (!resp.ok) {
    throw Object.assign(new Error(`Не удалось загрузить фото товара (${resp.status})`), { status: 400 });
  }
  const ctype = String(resp.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const ab = await resp.arrayBuffer();
  const buf = Buffer.from(ab);
  if (!buf.length || buf.length > MAX_IMAGE_BYTES) {
    throw Object.assign(new Error("Фото товара слишком большое"), { status: 400 });
  }
  const inferredType =
    ctype.startsWith("image/") ? ctype :
    u.pathname.endsWith(".png") ? "image/png" :
    u.pathname.endsWith(".webp") ? "image/webp" : "image/jpeg";
  const ext = inferredType === "image/png" ? "png" : inferredType === "image/webp" ? "webp" : "jpg";
  return { blob: new Blob([buf], { type: inferredType }), name: `product-${index + 1}.${ext}` };
}

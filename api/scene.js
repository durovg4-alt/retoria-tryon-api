// Распознает объекты на фото комнаты: окно, кровать, диван, кресло + их координаты [left, top, right, bottom].
import { handlePreflight, send, clientIp, limiter, readJson, checkDataUrl } from "./_lib.js";

const MODEL = process.env.OPENAI_VISION_MODEL || "gpt-4.1-mini";
const limited = limiter(60);
const KEYS = ["window", "bed", "sofa", "armchair"];
const ITEM_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["present", "box"],
  properties: {
    present: { type: "boolean" },
    box: { type: "array", items: { type: "number" } }
  }
};

const clampBox = (b) =>
  Array.isArray(b) && b.length === 4 && b.every(Number.isFinite) && b[2] > b[0] && b[3] > b[1]
    ? b.map((v) => Math.min(1, Math.max(0, v)))
    : null;

export async function detectScene(roomDataUrl) {
  checkDataUrl(roomDataUrl);
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json"
    },
    signal: AbortSignal.timeout(35_000),
    body: JSON.stringify({
      model: MODEL,
      temperature: 0,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text:
                "This is a real photo of a room or window area. Set present=true ONLY if clearly visible in the photo (not merely inferred): " +
                "window (window glass/frame or balcony window door), bed (bed/mattress), sofa (couch/sofa), armchair (upholstered armchair). " +
                "Do NOT mark bed/sofa/armchair as present if the photo only shows a window, wall, radiator or windowsill. " +
                "For each present item return box = [left, top, right, bottom] as fractions 0..1 of image width and height; for absent items return [0, 0, 0, 0]."
            },
            { type: "image_url", image_url: { url: roomDataUrl, detail: "high" } }
          ]
        }
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "scene",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            required: KEYS,
            properties: Object.fromEntries(KEYS.map((k) => [k, ITEM_SCHEMA]))
          }
        }
      }
    })
  });

  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error("[scene] OpenAI", r.status, data?.error?.message || data);
    throw Object.assign(new Error("Не удалось распознать фото"), { status: 502 });
  }
  const raw = JSON.parse(data.choices[0].message.content);
  const boxes = Object.fromEntries(
    KEYS.map((k) => [k, raw[k]?.present === true ? clampBox(raw[k].box) : null])
  );
  return {
    scene: Object.fromEntries(KEYS.map((k) => [k, Boolean(boxes[k])])),
    boxes
  };
}

export default async function handler(req, res) {
  if (handlePreflight(req, res)) return;
  if (req.method !== "POST") return send(req, res, 405, { error: "Только POST" });
  if (!process.env.OPENAI_API_KEY) {
    return send(req, res, 503, { error: "На сервере примерки не задан OPENAI_API_KEY" });
  }
  if (limited(clientIp(req))) {
    return send(req, res, 429, { error: "Слишком много проверок подряд, попробуйте через минуту" });
  }
  try {
    const { room } = await readJson(req);
    const out = await detectScene(room);
    return send(req, res, 200, out);
  } catch (err) {
    console.error("[scene]", err);
    return send(req, res, err.status || 500, {
      error: err.status ? err.message : "Ошибка распознавания фото"
    });
  }
}

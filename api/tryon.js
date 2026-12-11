// Живая ИИ-примерка штор, тюля и комплектов на фото комнаты клиента без искажений пропорций.
import { handlePreflight, send, clientIp, limiter, readJson, checkDataUrl, resolveImageBlob } from "./_lib.js";
import { fits, missingText } from "./fit.js";
import { detectScene } from "./scene.js";

const SIZES = ["1024x1024", "1536x1024", "1024x1536"];
const MODEL = process.env.OPENAI_IMAGE_MODEL || "gpt-image-2";
const limited = limiter(25);

function placementInstruction(it) {
  if (it.cat === "kit") {
    return (
      "Install the FULL matching window + bedroom/living kit on Photo 1: " +
      "(a) hang a natural floor-length pair of dense blackout curtains matching the fabric, color and pattern of Reference photo, " +
      "gathered neatly with matching fabric tie-back straps around the existing window framing a white sheer tulle curtain across the glass; AND " +
      "(b) place TWO matching decorative pillows in pillowcases sewn from the EXACT same curtain fabric neatly on top of the existing bed or sofa already visible in Photo 1."
    );
  }
  if (it.cat === "tulle") {
    if (it.isKitchen) {
      return "Hang the sheer kitchen tulle curtain with its built-in soft pelmet/lambrequin on the existing window in Photo 1, ending neatly near the windowsill.";
    }
    return "Hang the sheer translucent white tulle curtain from the top curtain rod down to the floor across the existing window in Photo 1, softly diffusing the natural daylight.";
  }
  return "Hang a natural pair of floor-length dense curtains from the ceiling/rod on both sides of the existing window in Photo 1, framing the window naturally.";
}

export function buildPrompt(items, hasPadding) {
  const lines = items.map((it, idx) => {
    const refNum = idx + 2;
    return [
      `Reference photo ${refNum} shows textile product "${it.name}"` +
        (it.colorName ? ` (color: ${it.colorName})` : "") +
        `.`,
      placementInstruction(it),
      it.fabricDesc ? `Fabric details: ${String(it.fabricDesc).slice(0, 320)}.` : "",
      `Copy the exact fabric color, weave texture, metallic silver/gold veining or pattern and pattern scale from Reference photo ${refNum}.`,
      `Ignore any promo text, Russian labels, price badges, circular zoom loupes or background furniture shown inside Reference photo ${refNum} — transfer ONLY the textile itself.`
    ]
      .filter(Boolean)
      .join(" ");
  });

  return [
    "Photo 1 is a real customer room photograph. Edit Photo 1 by placing ONLY the textiles from the reference photo(s) into this exact room.",
    ...lines,
    hasPadding
      ? "CRITICAL GEOMETRY RULE: Photo 1 may have solid neutral gray letterbox bars on two sides to fit the output canvas. Preserve the exact pixel alignment, camera framing, perspective, and those outer gray letterbox bars completely unchanged — do NOT zoom, crop, stretch, rotate or shift the room inside the frame."
      : "CRITICAL GEOMETRY RULE: Keep Photo 1's exact framing, camera angle, lens perspective, walls, ceiling, floor, window frames and lighting completely unchanged — do NOT zoom, crop or shift.",
    "Never invent or add new furniture, beds, sofas, windows or walls that do not exist in Photo 1. Only dress existing window(s) and existing bed/sofa.",
    "Photorealistic shadows, crisp textile weave, natural folds, zero distortion. Zero text, zero watermarks, zero logos, zero people."
  ].join("\n");
}

export default async function handler(req, res) {
  if (handlePreflight(req, res)) return;
  if (req.method !== "POST") return send(req, res, 405, { error: "Только POST" });
  if (!process.env.OPENAI_API_KEY) {
    return send(req, res, 503, { error: "Примерка не настроена: добавьте OPENAI_API_KEY в переменные Vercel" });
  }

  try {
    const { room, origRoom, items, size, padRect } = await readJson(req);
    if (!Array.isArray(items) || !items.length || items.length > 2) {
      return send(req, res, 400, { error: "Выберите один или два товара для примерки" });
    }
    if (items.length > 1 && items.some((it) => it?.cat === "kit")) {
      return send(req, res, 400, {
        error: "Комплект уже включает шторы, тюль, подхваты и наволочки — примеряйте его отдельно от других товаров"
      });
    }
    if (!SIZES.includes(size)) {
      return send(req, res, 400, { error: "Неподдерживаемый размер полотна" });
    }

    const { type: roomType, buf: roomBuf } = checkDataUrl(room);
    const sceneInput = origRoom || room;
    const { scene, boxes } = await detectScene(sceneInput);

    const misfit = items.find((it) => !fits(it?.cat, scene));
    if (misfit) {
      return send(req, res, 400, {
        error: `${misfit.name}: ${missingText(misfit.cat, scene).toLowerCase()}`,
        scene,
        boxes
      });
    }

    if (limited(clientIp(req))) {
      return send(req, res, 429, { error: "Слишком много примерок за час. Попробуйте позже." });
    }

    const itemBlobs = await Promise.all(items.map((it, i) => resolveImageBlob(it, i)));
    const hasPadding = Boolean(
      padRect && (padRect.x > 0.005 || padRect.y > 0.005 || padRect.w < 0.995 || padRect.h < 0.995)
    );

    const form = new FormData();
    form.append("model", MODEL);
    form.append("prompt", buildPrompt(items, hasPadding));
    form.append("image[]", new Blob([roomBuf], { type: roomType }), "room.jpg");
    itemBlobs.forEach((b) => form.append("image[]", b.blob, b.name));
    form.append("size", size);
    form.append("quality", "medium");
    form.append("n", "1");

    const r = await fetch("https://api.openai.com/v1/images/edits", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: form,
      signal: AbortSignal.timeout(165_000)
    });

    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error("[tryon] OpenAI", r.status, data?.error?.message || data);
      return send(req, res, 502, {
        error:
          r.status === 429
            ? "Сервис генерации временно перегружен, повторите через минуту"
            : "Не удалось сформировать примерку. Попробуйте другое фото комнаты."
      });
    }

    const b64 = data?.data?.[0]?.b64_json;
    if (!b64) return send(req, res, 502, { error: "Сервис не вернул готовое изображение" });

    return send(req, res, 200, {
      image: `data:image/png;base64,${b64}`,
      scene,
      boxes,
      model: MODEL
    });
  } catch (err) {
    console.error("[tryon]", err);
    return send(req, res, err.status || 500, {
      error: err.status ? err.message : "Внутренняя ошибка сервера примерки"
    });
  }
}

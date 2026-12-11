import { handlePreflight, send } from "./_lib.js";

export default function handler(req, res) {
  if (handlePreflight(req, res)) return;
  return send(req, res, 200, {
    ok: true,
    configured: Boolean(process.env.OPENAI_API_KEY),
    visionModel: process.env.OPENAI_VISION_MODEL || "gpt-4.1-mini",
    imageModel: process.env.OPENAI_IMAGE_MODEL || "gpt-image-2"
  });
}

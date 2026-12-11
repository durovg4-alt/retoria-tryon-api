// Локальный HTTP-сервер для проверки /api/health, /api/scene и /api/tryon.
import http from "node:http";
import healthHandler from "./api/health.js";
import sceneHandler from "./api/scene.js";
import tryonHandler from "./api/tryon.js";
import { handlePreflight, send } from "./api/_lib.js";

const PORT = Number(process.env.PORT || 8787);

const ROUTES = {
  "/api/health": healthHandler,
  "/api/scene": sceneHandler,
  "/api/tryon": tryonHandler
};

const server = http.createServer(async (req, res) => {
  if (handlePreflight(req, res)) return;
  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
  const handler = ROUTES[url.pathname];
  if (!handler) return send(req, res, 404, { error: "Not found" });
  try {
    await handler(req, res);
  } catch (err) {
    console.error("[server]", err);
    if (!res.writableEnded) send(req, res, 500, { error: "Internal Server Error" });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`retoria-tryon-api listening on http://127.0.0.1:${PORT}`);
});

// Tiny static file server for web/dist, loopback only.
import { createServer } from "node:http";
import { readFile, access } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const baked = process.argv[2] ?? "/app/web/dist";
// /scene (mounted volume) wins when it holds an index.html; checked per request so it can be swapped live.
const pickRoot = () => access("/scene/index.html").then(() => "/scene", () => baked);
const port = Number(process.argv[3] ?? 4781);
const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml",
  ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff", ".wav": "audio/wav",
  ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".map": "application/json",
};

createServer(async (req, res) => {
  try {
    let p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (p.includes("..")) throw new Error("bad path");
    if (p.endsWith("/")) p += "index.html";
    const body = await readFile(join(await pickRoot(), p));
    const headers = { "content-type": types[extname(p)] ?? "application/octet-stream" };
    if (p.endsWith(".html") || p.endsWith("version.json")) headers["cache-control"] = "no-store";
    res.writeHead(200, headers);
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
}).listen(port, "127.0.0.1");

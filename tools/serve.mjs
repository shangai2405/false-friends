// Serves dist/ on this computer on three host and port pairs, so the sites are separate
// origins as they are on the web: the main site, the hotel and the café.
// DELAY=700 node tools/serve.mjs answers each file after about 700 ms, like a slow line.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "../dist");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".md": "text/markdown; charset=utf-8", ".hocon": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8" };
function serve(folder, host, port) {
  createServer(async (request, response) => {
    let file = decodeURIComponent(new URL(request.url, "http://x").pathname);
    if (file.endsWith("/")) file += "index.html";
    const full = path.join(folder, path.normalize(file));
    try {
      if (!full.startsWith(folder)) throw new Error("outside");
      const body = await readFile(full);
      if (process.env.DELAY) await new Promise((done) => setTimeout(done, Number(process.env.DELAY) * (0.5 + Math.random())));
      response.writeHead(200, { "Content-Type": TYPES[path.extname(full)] || "application/octet-stream", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" }).end(body);
    } catch { response.writeHead(404, { "Content-Type": "text/plain", "Access-Control-Allow-Origin": "*" }).end("Not found"); }
  }).listen(port, "127.0.0.1", () => console.log(`http://${host}:${port}/`));
}
serve(dist, "localhost", 8080);
serve(path.join(dist, "partners/larkhill-house"), "127.0.0.1", 8081);
serve(path.join(dist, "partners/cafe-sorrel"), "127.0.0.1", 8082);

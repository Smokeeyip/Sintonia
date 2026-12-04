import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";

const base = new URL("../dist/", import.meta.url);
const mime = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".png": "image/png",
  ".woff2": "font/woff2", ".webmanifest": "application/manifest+json",
};

createServer(async (request, response) => {
  try {
    const { pathname } = new URL(request.url, "http://localhost");
    const relative = pathname === "/" ? "index.html" : decodeURIComponent(pathname.slice(1));
    const file = new URL(relative, base);
    if (!file.href.startsWith(base.href) || !Object.hasOwn(mime, extname(file.pathname))) {
      response.writeHead(404).end();
      return;
    }
    const content = await readFile(file);
    response.writeHead(200, {
      "Content-Type": mime[extname(file.pathname)],
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    }).end(content);
  } catch {
    response.writeHead(404).end();
  }
}).listen(Number(process.env.PORT ?? 4173), "127.0.0.1", function () {
  console.log("http://127.0.0.1:" + this.address().port + "/");
});

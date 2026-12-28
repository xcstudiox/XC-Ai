// The desktop server serves only bundled UI assets. Gemini requests go directly to Google.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "www");
const types = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".jpg": "image/jpeg", ".hdr": "application/octet-stream",
  ".wasm":"application/wasm",".task":"application/octet-stream",".traineddata":"application/octet-stream",".tflite":"application/octet-stream",
  ".bin": "application/octet-stream", ".glb": "model/gltf-binary", ".png": "image/png", ".wav": "audio/wav", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json", ".ico": "image/x-icon"
};
function createAppServer() {
  return http.createServer((request, response) => {
    const fail = code => { response.writeHead(code); response.end(); };
    if (!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(request.headers.host || "")) return fail(403);
    if (!["GET", "HEAD"].includes(request.method)) return fail(405);
    let file;
    try {
      const url = new URL(request.url, "http://localhost");
      file = path.resolve(root, url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1)));
    } catch { return fail(400); }
    const type = types[path.extname(file)];
    if (!file.startsWith(root + path.sep) || file.includes("\0") || !type) return fail(404);
    fs.readFile(file, (error, content) => {
      if (error) return fail(404);
      response.writeHead(200, {
        "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer"
      });
      response.end(content);
    });
  });
}
if (require.main === module) {
  const port = Number(process.env.PORT) || 4317;
  createAppServer().listen(port, "127.0.0.1", () => console.log("XC is ready at http://127.0.0.1:" + port));
}
module.exports = { createAppServer };

"""Serves Lecture Notes to this computer only, at http://127.0.0.1:<port>.

- Only the app's own files are served: the page, its scripts, and the libraries in vendor/.
  Nothing else in this folder (your personal files, backups) can be reached.
- The app's files are never cached, so an update shows up the next time you open the app.
  The libraries in vendor/ have their version in the folder name, so the browser may keep them.
- Requests that don't use this computer's own address are refused.
- Every response carries a content security policy: the page can run only these scripts.
"""
import http.server
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
ALLOWED_HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}

CSP = ("default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; "
       "img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self' http: https: blob: data:; "
       "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")

TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
         ".wasm": "application/wasm", "": "text/plain; charset=utf-8"}

# The complete list of what can be requested, built once at start-up. Request paths are only looked up
# in this list, never joined onto the folder, so nothing outside it can be reached.
FILES = {"/": "index.html", "/index.html": "index.html", "/app.js": "app.js", "/theme.js": "theme.js",
         "/whisper-worker.js": "whisper-worker.js", "/tap-worklet.js": "tap-worklet.js"}
for dirpath, _, names in os.walk(os.path.join(HERE, "vendor")):
    for name in names:
        if os.path.splitext(name)[1] in TYPES:
            rel = os.path.relpath(os.path.join(dirpath, name), HERE).replace(os.sep, "/")
            FILES["/" + rel] = rel


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.headers.get("Host", "") not in ALLOWED_HOSTS:
            return self.send_error(403)
        rel = FILES.get(self.path.split("?", 1)[0])
        if not rel:
            return self.send_error(404)
        path = os.path.join(HERE, rel)
        try:
            f = open(path, "rb")
        except OSError:
            return self.send_error(404)
        with f:
            self.send_response(200)
            self.send_header("Content-Type", TYPES[os.path.splitext(rel)[1]])
            self.send_header("Content-Length", str(os.fstat(f.fileno()).st_size))
            self.send_header("Cache-Control", "public, max-age=31536000, immutable" if rel.startswith("vendor/") else "no-store")
            self.send_header("Content-Security-Policy", CSP)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.end_headers()
            try:
                shutil.copyfileobj(f, self.wfile)
            except (BrokenPipeError, ConnectionResetError):
                pass  # the browser stopped listening (closed tab, reload)

    def log_message(self, *args):
        pass  # keep the launcher window quiet


if __name__ == "__main__":
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()

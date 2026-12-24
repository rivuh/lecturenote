"""Serves Lecture Notes to this computer only, at http://127.0.0.1:<port>.

- Only the app's own files are served: the page, its scripts, the libraries in vendor/, and the new
  interface at /new/ if it has been built (frontend/dist).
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
         ".wasm": "application/wasm", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2", "": "text/plain; charset=utf-8"}

# The complete list of what can be requested. Request paths are only looked up
# in this list, never joined onto the folder, so nothing outside it can be reached.
FILES = {"/": "index.html", "/index.html": "index.html", "/app.js": "app.js", "/theme.js": "theme.js",
         "/whisper-worker.js": "whisper-worker.js", "/tap-worklet.js": "tap-worklet.js"}
for dirpath, _, names in os.walk(os.path.join(HERE, "vendor")):
    for name in names:
        if os.path.splitext(name)[1] in TYPES:
            rel = os.path.relpath(os.path.join(dirpath, name), HERE).replace(os.sep, "/")
            FILES["/" + rel] = rel


def add_new_interface():
    """Adds the built interface, whose file names change with each build. Runs whenever its page is opened."""
    for dirpath, _, names in os.walk(os.path.join(HERE, "frontend", "dist")):
        for name in names:
            if os.path.splitext(name)[1] in (".html", ".js", ".css", ".svg", ".woff2"):
                rel = os.path.relpath(os.path.join(dirpath, name), HERE).replace(os.sep, "/")
                FILES["/new/" + rel[len("frontend/dist/"):]] = rel
    if "/new/index.html" in FILES:
        FILES["/new/"] = FILES["/new/index.html"]


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.headers.get("Host", "") not in ALLOWED_HOSTS:
            return self.send_error(403)
        path = self.path.split("?", 1)[0]
        if path in ("/new", "/new/", "/new/index.html"):
            add_new_interface()
        if path == "/new" and "/new/" in FILES:  # the page finds its files relative to the folder
            self.send_response(302)
            self.send_header("Location", "/new/" + self.path[len("/new"):])
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", "0")
            return self.end_headers()
        rel = FILES.get(path)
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


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128  # the default, 5, refuses connections when a page asks for many files at once


if __name__ == "__main__":
    Server(("127.0.0.1", PORT), Handler).serve_forever()

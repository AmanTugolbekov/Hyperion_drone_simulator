"""
Local server for the simulator.

It differs from `python -m http.server` in two ways:
  * it forbids the browser to cache anything;
  * it stamps a version onto module URLs (?v=…) that changes whenever a file
    under js/ is edited.

The second one matters more. Browsers cache ES modules separately and
stubbornly, and a Cache-Control header is often not enough: the page keeps
running the old code even after a hard reload. With a version stamp the URL
changes along with the file, so there is nowhere for stale code to come from.

Run:  python tools/serve.py        (port 8000 by default)
      python tools/serve.py 8080
"""
import sys, os, re, http.server, socketserver

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JS_DIR = os.path.join(ROOT, "js")

# Only our own code is rewritten; three.js in js/vendor is left alone, since it
# is large and only changes when the library is updated.
IMPORT_RE = re.compile(rb"(from\s+['\"])(\./[\w./-]+\.js)(['\"])")
SCRIPT_RE = re.compile(rb"(src=['\"])(\.?/?js/main\.js)(['\"])")


def version() -> str:
    """Version stamp: the newest modification time among our js files."""
    newest = 0.0
    for name in os.listdir(JS_DIR):
        if name.endswith(".js"):
            newest = max(newest, os.path.getmtime(os.path.join(JS_DIR, name)))
    return str(int(newest))


class DevHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path in ("/", ""):
            path = "/index.html"
        full = os.path.join(ROOT, path.lstrip("/").replace("/", os.sep))

        if path.endswith((".js", ".html")) and os.path.isfile(full) and "vendor" not in path:
            v = version().encode()
            body = open(full, "rb").read()
            body = IMPORT_RE.sub(rb"\1\2?v=" + v + rb"\3", body)
            body = SCRIPT_RE.sub(rb"\1\2?v=" + v + rb"\3", body)
            ctype = "text/html; charset=utf-8" if path.endswith(".html") else "text/javascript; charset=utf-8"
            self.send_response(200)
            self.send_header("Content-type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        super().do_GET()

    def log_message(self, fmt, *args):
        pass


if __name__ == "__main__":
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("127.0.0.1", PORT), DevHandler) as httpd:
        print(f"Simulator: http://localhost:{PORT}   (code version {version()})")
        print("Stop with Ctrl+C")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nstopped")

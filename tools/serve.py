"""
Локальный сервер для симулятора.

Отличается от `python -m http.server` двумя вещами:
  * запрещает браузеру кешировать файлы;
  * подставляет к адресам модулей метку версии (?v=…), которая меняется
    при каждой правке в js/.

Второе важнее первого: браузеры кешируют ES-модули отдельно и упорно,
и одного заголовка Cache-Control часто не хватает — страница продолжает
исполнять старый код даже после Ctrl+F5. С меткой версии адрес модуля
меняется вместе с файлом, и взяться старому коду просто неоткуда.

Запуск:  python tools/serve.py        (по умолчанию порт 8000)
         python tools/serve.py 8080
"""
import sys, os, re, http.server, socketserver

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JS_DIR = os.path.join(ROOT, "js")

# Переписываем только свой код; three.js в js/vendor не трогаем,
# он большой и меняется разве что при обновлении библиотеки.
IMPORT_RE = re.compile(rb"(from\s+['\"])(\./[\w./-]+\.js)(['\"])")
SCRIPT_RE = re.compile(rb"(src=['\"])(\.?/?js/main\.js)(['\"])")


def version() -> str:
    """Метка версии: самое свежее время правки среди наших js-файлов."""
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
        print(f"Симулятор: http://localhost:{PORT}   (версия кода {version()})")
        print("Остановить — Ctrl+C")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nостановлен")

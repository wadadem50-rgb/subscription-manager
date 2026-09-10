#!/usr/bin/env python3
# サブスク管理の同期API（1ファイル・依存ゼロ）。127.0.0.1:8787 で待ち受け、Caddy が HTTPS で外に出す。
#   GET  /api/subs/<code>  → {"updatedAt": ms, "subs": [...]}
#   PUT  /api/subs/<code>  → 本文と同じ形。updatedAt が保存済みより古ければ 409 で保存済みを返す
# <code> は .sync_code の値と一致したときだけ応答。データは data.json。
import json, os, sys, time
from http.server import BaseHTTPRequestHandler, HTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "data.json")
CODE = open(os.path.join(HERE, ".sync_code")).read().strip()
ALLOWED_ORIGINS = {"https://wadadem50-rgb.github.io", "http://localhost:8765", "http://127.0.0.1:8765"}

def load():
    try: return json.load(open(DATA, encoding="utf-8"))
    except Exception: return {"updatedAt": 0, "subs": []}

def save(doc):
    tmp = DATA + ".tmp"
    json.dump(doc, open(tmp, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    os.replace(tmp, DATA)
    bdir = os.path.join(HERE, "backup"); os.makedirs(bdir, exist_ok=True)   # 世代バックアップ（1日1つ）
    b = os.path.join(bdir, time.strftime("%Y-%m-%d") + ".json")
    if not os.path.exists(b): json.dump(doc, open(b, "w", encoding="utf-8"), ensure_ascii=False)

class H(BaseHTTPRequestHandler):
    def _cors(self):
        o = self.headers.get("Origin", "")
        if o in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", o); self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, PUT, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Max-Age", "600")
    def _send(self, status, body=None):
        data = json.dumps(body, ensure_ascii=False).encode() if body is not None else b""
        self.send_response(status); self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers(); self.wfile.write(data)
    def _ok_path(self):
        return self.path.split("?")[0] == f"/api/subs/{CODE}"
    def do_OPTIONS(self): self._send(204)
    def do_GET(self):
        if not self._ok_path(): return self._send(404, {"error": "not found"})
        self._send(200, load())
    def do_PUT(self):
        if not self._ok_path(): return self._send(404, {"error": "not found"})
        n = int(self.headers.get("Content-Length", "0"))
        if n > 2_000_000: return self._send(413, {"error": "too large"})
        try:
            body = json.loads(self.rfile.read(n).decode("utf-8"))
            assert isinstance(body.get("subs"), list) and isinstance(body.get("updatedAt"), (int, float))
        except Exception:
            return self._send(400, {"error": "bad json"})
        cur = load()
        if body["updatedAt"] < cur.get("updatedAt", 0): return self._send(409, cur)
        save({"updatedAt": int(body["updatedAt"]), "subs": body["subs"]})
        self._send(200, {"ok": True, "updatedAt": int(body["updatedAt"]), "count": len(body["subs"])})
    def log_message(self, fmt, *a):
        sys.stderr.write("%s %s\n" % (self.address_string(), (fmt % a).replace(CODE, "<code>")))

if __name__ == "__main__":
    HTTPServer(("127.0.0.1", 8787), H).serve_forever()

#!/usr/bin/env python3
"""Local preview server with a scannable QR code.

Double-click serve.bat (or run `python serve.py`). It detects your computer's
IP on the current network (works on a phone hotspot too), opens a page on THIS
computer showing a QR code, and serves the site on port 8000. Scan the QR with
your phone's camera to open the site. Keep this window open while you browse.
"""
import http.server
import socketserver
import socket
import webbrowser
import os
import tempfile
import urllib.parse

PORT = 8000
HERE = os.path.dirname(os.path.abspath(__file__))
os.chdir(HERE)


def lan_ip():
    """Best-effort local network IP (the address your phone should call)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))   # no packets sent; just picks the right interface
        return s.getsockname()[0]
    except Exception:
        return "127.0.0.1"
    finally:
        s.close()


ip = lan_ip()
url = "http://%s:%d" % (ip, PORT)
qr_src = ("https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=12&data="
          + urllib.parse.quote(url))

html = """<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Scan to open on your phone</title>
<style>
  body{font-family:system-ui,-apple-system,Segoe UI,Arial,sans-serif;background:#070d18;color:#e8eef7;
       margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px}
  h1{font-size:1.5rem;margin:0 0 6px}
  p{color:#8ba0bd;margin:6px 0}
  .card{background:#0d1730;border:1px solid rgba(47,230,214,.25);border-radius:18px;padding:26px 30px;box-shadow:0 20px 60px rgba(0,0,0,.5)}
  img{background:#fff;padding:14px;border-radius:14px;width:280px;height:280px;display:block;margin:14px auto}
  .url{font-size:1.35rem;color:#7af0e6;margin-top:14px;word-break:break-all}
  .hint{font-size:.9rem;color:#8ba0bd;margin-top:16px;max-width:360px}
</style></head><body>
  <div class="card">
    <h1>Scan with your phone's camera</h1>
    <p>Point your camera at the code, then tap the link that pops up.</p>
    <img src="QR_SRC" alt="QR code linking to URL">
    <div class="url">URL</div>
    <p class="hint">Your phone must be on the same WiFi / hotspot as this computer.
       Keep the black server window open while you browse. If the code doesn't load,
       just type the address above into your phone's browser.</p>
  </div>
</body></html>"""
html = html.replace("QR_SRC", qr_src).replace("URL", url)

connect = os.path.join(tempfile.gettempdir(), "cleantech_connect.html")
with open(connect, "w", encoding="utf-8") as f:
    f.write(html)

print("\n  ============================================================")
print("   Open on your phone:  " + url)
print("   A QR-code page is opening in your browser - scan it.")
print("   (Keep this window open. Press Ctrl+C to stop.)")
print("  ============================================================\n")

try:
    webbrowser.open("file:///" + connect.replace("\\", "/"))
except Exception:
    pass

socketserver.TCPServer.allow_reuse_address = True
with socketserver.TCPServer(("0.0.0.0", PORT), http.server.SimpleHTTPRequestHandler) as httpd:
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n  Server stopped.")

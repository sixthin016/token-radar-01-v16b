#!/usr/bin/env python3
"""Take the 4 dossier screenshots for token-radar-01 v16b.

Serves the repo root over HTTP (the dashboard loads ../data.js, which
main.ts writes to out/data.js — copied here first), then captures:
  01-board.png            1440x1400  ?view=board
  02-detail-liminal.png   1440x1440  ?view=detail&slug=liminal-basis
  03-farm.png             1440x1244  ?view=farm
  04-detail-figure.png    1440x1440  ?view=detail&slug=figure-markets-prime
Each must be <= 512 KiB (kit cap). PNG only — JPEG q80 was a v15
regression (legibility of the verification strip).

Usage: ~/workspace/firefox_env/bin/python work/shot.py
"""
import http.server
import json
import os
import shutil
import socketserver
import sys
import threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS_DIR = os.path.join(ROOT, "screenshots")
OUT_DATA = os.path.join(ROOT, "out", "data.js")
ROOT_DATA = os.path.join(ROOT, "data.js")

SHOTS = [
    ("01-board.png", 1440, 1400, "?view=board"),
    ("02-detail-liminal.png", 1440, 1440, "?view=detail&slug=liminal-basis"),
    ("03-farm.png", 1440, 1244, "?view=farm"),
    ("04-detail-figure.png", 1440, 1440, "?view=detail&slug=figure-markets-prime"),
]

MAX_BYTES = 512 * 1024


def main():
    # data.js at the repo root is a build artifact: main.ts writes it to
    # out/data.js; the dashboard loads ../data.js from dashboard/.
    if not os.path.exists(OUT_DATA):
        print("FAIL: out/data.js missing — run `node main.ts` first")
        return 1
    shutil.copyfile(OUT_DATA, ROOT_DATA)

    os.makedirs(SHOTS_DIR, exist_ok=True)
    os.chdir(ROOT)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), http.server.SimpleHTTPRequestHandler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()

    from playwright.sync_api import sync_playwright

    results = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for name, w, h, q in SHOTS:
            page = browser.new_page(viewport={"width": w, "height": h})
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{port}/dashboard/index.html{q}",
                      wait_until="networkidle")
            page.wait_for_timeout(600)
            rows = page.evaluate("document.querySelectorAll('tbody tr').length")
            strip = page.evaluate(
                "() => { const el = document.querySelector('.strip');"
                " return el ? el.textContent.slice(0,140) : 'MISSING'; }")
            page.screenshot(path=os.path.join(SHOTS_DIR, name))
            results.append({"name": name, "rows": rows, "strip": strip,
                            "pageerrors": errors})
            page.close()
        browser.close()
    httpd.shutdown()

    print(json.dumps(results, indent=2))
    ok = True
    for name, _, _, _ in SHOTS:
        pth = os.path.join(SHOTS_DIR, name)
        if not os.path.exists(pth):
            print(f"FAIL: {name} not written")
            ok = False
            continue
        size = os.path.getsize(pth)
        flag = "OK " if size <= MAX_BYTES else "OVER"
        if size > MAX_BYTES:
            ok = False
        print(f"{flag} {name}: {size} B ({size/1024:.1f} KiB)")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())

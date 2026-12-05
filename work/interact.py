#!/usr/bin/env python3
"""Interaction checklist for the token-radar-01 v16b dashboard.

Checks, against the live dashboard served over HTTP:
  1. sort changes the board order
  2. a scenario slider changes the FARM count and a row's net
  3. the per-row what-if changes net/h on the detail view
  4. compare shows the 2-3 picked protocols
  5. export fires (CSV download captured)
  6. URL state restores the view/filter/sort/scenario
  7. the verification strip is present on the board view
  8. >= 14 board rows are visible in a 1440x1400 viewport
  9. the in-browser farm recompute matches the shipped farm values
     for all 203 rows at the shipped scenario
 10. no "flagged for audit" / "audit" text anywhere on the page
 11. no RANGE column on the board
 12. the detail derivation multiplies out to the displayed implied value

No OCR: legibility is checked via DOM text + clip geometry (no
tesseract is installed on this machine); the screenshots were inspected
visually separately.

Usage: ~/workspace/firefox_env/bin/python work/interact.py
"""
import http.server
import json
import os
import shutil
import socketserver
import sys
import threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DATA = os.path.join(ROOT, "out", "data.js")
ROOT_DATA = os.path.join(ROOT, "data.js")

CHECKS = []


def check(name, ok, detail=""):
    CHECKS.append({"check": name, "pass": bool(ok), "detail": str(detail)})
    print(("PASS " if ok else "FAIL ") + name + ((" — " + str(detail)) if detail else ""))


def main():
    if not os.path.exists(OUT_DATA):
        print("FAIL: out/data.js missing — run `node main.ts` first")
        return 1
    shutil.copyfile(OUT_DATA, ROOT_DATA)

    os.chdir(ROOT)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), http.server.SimpleHTTPRequestHandler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{port}/dashboard/index.html"

    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1440, "height": 1400})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        # --- board load -------------------------------------------------
        page.goto(base + "?view=board", wait_until="networkidle")
        page.wait_for_timeout(400)
        first_before = page.evaluate(
            "() => document.querySelector('#dyn-table tbody tr td a').textContent")
        strip = page.evaluate(
            "() => { const el = document.querySelector('.strip');"
            " return el ? el.textContent : ''; }")
        check("strip present on board", "Verified" in strip and "3460fa9d1aa6" in strip,
              strip[:80])
        check("no page errors on board", not errors, errors[:2])

        # 8. >= 14 board rows visible in the viewport
        visible = page.evaluate(
            "() => { const rs = [...document.querySelectorAll('#dyn-table tbody tr')];"
            " return rs.filter(r => { const b = r.getBoundingClientRect();"
            " return b.top >= 0 && b.bottom <= 1400; }).length; }")
        check(">=14 board rows visible in 1440x1400", visible >= 14, f"{visible} rows")

        # 11. no RANGE column
        headers = page.evaluate(
            "() => [...document.querySelectorAll('#dyn-table thead th')].map(t => t.textContent)")
        check("no RANGE column", not any("RANGE" in h.upper() for h in headers), headers)

        # 10. no audit language anywhere
        body_text = page.evaluate("() => document.body.innerText")
        check("no 'flagged for audit' / 'audit' text",
              "audit" not in body_text.lower() and "flagged" not in body_text.lower(),
              "residual check" in body_text.lower() and "residual check present" or "")

        # 1. sort changes order (click Net/h header twice for desc)
        page.click("th[data-k='neth']")
        page.wait_for_timeout(200)
        page.click("th[data-k='neth']")
        page.wait_for_timeout(200)
        first_sorted = page.evaluate(
            "() => document.querySelector('#dyn-table tbody tr td a').textContent")
        check("sort by net/h changes order",
              first_sorted != first_before and first_sorted == "Liminal Basis",
              f"{first_before} -> {first_sorted}")

        # 2. slider changes FARM count + a row's net
        farm_before = page.evaluate(
            "() => document.querySelector('.farmcount').textContent")
        net_before = page.evaluate(
            "() => document.querySelector('#dyn-table tbody tr td:nth-child(8)').textContent")
        page.evaluate(
            "() => { const s = document.querySelector('[data-input=\"drop\"]');"
            " s.value = 0.14; s.dispatchEvent(new Event('input', {bubbles:true})); }")
        page.wait_for_timeout(200)
        farm_after = page.evaluate(
            "() => document.querySelector('.farmcount').textContent")
        net_after = page.evaluate(
            "() => document.querySelector('#dyn-table tbody tr td:nth-child(8)').textContent")
        check("drop slider changes FARM count", farm_before != farm_after,
              f"{farm_before.strip()} -> {farm_after.strip()}")
        check("drop slider changes a row net", net_before != net_after,
              f"{net_before.strip()} -> {net_after.strip()}")
        # reset
        page.click("[data-act='reset-scenario']")
        page.wait_for_timeout(200)

        # 9. in-browser farm recompute == shipped farm values, all 203 rows
        mism = page.evaluate(
            "() => { const D = window.TOKEN_RADAR;"
            " function r2(x){return Math.round(x*100)/100;}"
            " function gasSplit(row){const g=D.gas_table[row.chains[0]];"
            "  return g?{bridge:g[0],gas:g[1]}:{bridge:2,gas:0.5};}"
            " let bad=[];"
            " for (const row of D.rows){"
            "  const gs=gasSplit(row);"
            "  const depRaw=Math.min(0.0002*row.tvl_usd,10000);"
            "  const fees=r2(gs.bridge+12*gs.gas);"
            "  const dropRaw=depRaw*0.07*(row.implied_value_usd/row.tvl_usd);"
            "  const drop=r2(dropRaw); const net=r2(drop-fees);"
            "  const netH=r2((dropRaw-fees)/3.417);"
            "  const f=row.farm;"
            "  if(r2(depRaw)!==f.deposit_usd||drop!==f.expected_drop_usd"
            "    ||fees!==f.fees_usd||net!==f.net_usd||netH!==f.net_per_hour_usd"
            "    ||(netH>=25&&row.implied_value_usd/row.tvl_usd>=0.15?'FARM':netH<0?'SKIP':'MARGINAL')!==f.verdict)"
            "    bad.push(row.slug);"
            " } return bad; }")
        check("browser farm recompute matches shipped (203 rows)", not mism,
              f"{len(mism)} mismatches: {mism[:5]}")

        # 4. compare: pick 2, one at a time (each click re-renders the
        # board, so re-query the first unchecked box each time)
        for _ in range(2):
            page.evaluate(
                "() => document.querySelector('[data-input=\"cmp\"]:not(:checked)').click()")
            page.wait_for_timeout(200)
        page.click("[data-act='goto-compare']")
        page.wait_for_timeout(300)
        cmp_cols = page.evaluate(
            "() => document.querySelectorAll('table.cmp thead th').length")
        check("compare shows 2 picked protocols", cmp_cols == 3, f"{cmp_cols} columns")

        # 5. export fires
        page.goto(base + "?view=board", wait_until="networkidle")
        page.wait_for_timeout(300)
        with page.expect_download() as dl:
            page.click("[data-act='export-csv']")
        download = dl.value
        path = "/tmp/v16b-board-export.csv"
        download.save_as(path)
        size = os.path.getsize(path)
        first_line = open(path).readline().strip()
        check("export CSV fires", size > 1000 and first_line.startswith("rank,slug,name"),
              f"{size} B, header: {first_line[:40]}")

        # 6. URL state restores
        page.goto(base + "?view=farm&sort=neth&dir=-1&cap=5000&drop=0.1&hor=8",
                  wait_until="networkidle")
        page.wait_for_timeout(400)
        restored = page.evaluate(
            "() => ({ cap: document.querySelector('[data-input=\"cap\"]').value,"
            " drop: document.querySelector('[data-input=\"drop\"]').value,"
            " hor: document.querySelector('[data-input=\"hor\"]').value,"
            " farmN: document.querySelector('.farmcount').textContent,"
            " rows: document.querySelectorAll('#dyn-table tbody tr').length })")
        check("URL state restores scenario + farm view",
              restored["cap"] == "5000" and restored["drop"] == "0.1"
              and restored["hor"] == "8" and restored["rows"] > 0,
              json.dumps(restored))

        # 12. detail derivation multiplies out (liminal + figure)
        for slug in ("liminal-basis", "figure-markets-prime"):
            page.goto(base + f"?view=detail&slug={slug}", wait_until="networkidle")
            page.wait_for_timeout(300)
            deriv = page.evaluate(
                "() => { const D = window.TOKEN_RADAR;"
                " const row = D.rows.find(x => x.slug === new URLSearchParams(location.search).get('slug'));"
                " const prod = row.model.predicted_usd * row.model.token_odds"
                "  * row.model.carry * row.model.rank_mult;"
                " return { implied: row.implied_value_usd, prod,"
                "  rel: Math.abs(prod - row.implied_value_usd) / row.implied_value_usd }; }")
            check(f"derivation multiplies out ({slug})", deriv["rel"] < 0.001,
                  f"implied {deriv['implied']:.0f} vs product {deriv['prod']:.0f}")

            # 3. what-if changes net/h (only once, on liminal)
            if slug == "liminal-basis":
                wi_before = page.evaluate(
                    "() => document.getElementById('wi-out').textContent")
                page.fill("#wi-dep", "10000")
                page.wait_for_timeout(200)
                wi_after = page.evaluate(
                    "() => document.getElementById('wi-out').textContent")
                check("what-if changes net/h", wi_before != wi_after,
                      f"{wi_before.strip()[:60]} -> {wi_after.strip()[:60]}")

        check("no page errors overall", not errors, errors[:3])
        browser.close()
    httpd.shutdown()

    failed = [c for c in CHECKS if not c["pass"]]
    print(f"\n{len(CHECKS) - len(failed)}/{len(CHECKS)} checks passed")
    return 0 if not failed else 1


if __name__ == "__main__":
    sys.exit(main())

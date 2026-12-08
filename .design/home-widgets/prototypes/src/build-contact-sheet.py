#!/usr/bin/env python3
"""Build prototypes/contact-sheet.html (analysis A3, REPLAN §9.4).

It reuses the widget drawings of prototypes/visual-directions.html (the CSS and
the renderer functions), patched so that:
- the cell size follows a window size (1024x700 up to an ultrawide),
- Paper's padding, row height and corner radius read density and radius values,
- the approved mix (H33) is drawn: Paper, ledger rows for Focus at 4 columns,
  light numbers on faces,
- content can switch to a worst case.
Then it adds the sheet: a pairwise set of theme setups, each drawing the Home,
and checks run in the browser (clipping, text under 11 px, truncation, dead
space, contrast).

Run from anywhere: python3 build-contact-sheet.py
"""
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = (HERE.parent / "visual-directions.html").read_text()
OUT = HERE.parent / "contact-sheet.html"


def between(s, a, b):
    i = s.index(a)
    j = s.index(b, i)
    return s[i:j]


def sub(s, old, new, count=1):
    n = s.count(old)
    assert n >= count, f"patch target not found ({n}): {old[:70]}"
    return s.replace(old, new) if count == -1 else s.replace(old, new, count)


# ---------- CSS ----------
css = between(SRC, "<style>", "</style>")[len("<style>"):]
css = sub(css, ".d-p .tile { background: var(--card); border: 0; border-radius: 18px; }",
          ".d-p .tile { background: var(--card); border: 0; border-radius: var(--tile-r, 18px); }")
css = sub(css, ".d-p .w-in { padding: 16px 18px 14px; gap: 10px; }",
          ".d-p .w-in { padding: calc(var(--pad-y, 10px) + 6px) calc(var(--pad-x, 16px) + 2px) calc(var(--pad-y, 10px) + 4px); gap: 10px; }")
css = sub(css, ".d-p .row { min-height: 44px;", ".d-p .row { min-height: calc(var(--row-h, 36px) + 8px);")

css += r"""
/* ---------- sheet additions ---------- */
.d-p .led .row { min-height: 0; height: calc(var(--row-h, 36px) - 7px); align-items: center; padding-top: 0; border-top: 1px solid var(--hairline); }
.d-p .led .lst .row:first-child { border-top: 0; }
.d-p .led .row .cb { margin-top: 0; }
.d-p .led .col { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; flex: none; text-align: right; }
.surf[data-numfont="geist"] .hero, .surf[data-numfont="geist"] .num, .surf[data-numfont="geist"] .numerals { font-family: "Geist", "Inter", system-ui, sans-serif; }
.win .tile.flag-clip { outline: 3px solid var(--flag-clip); outline-offset: -3px; }
.win .tile.flag-small { box-shadow: inset 0 0 0 3px var(--flag-small); }
:root { --flag-clip: oklch(0.68 0.21 25); --flag-small: oklch(0.8 0.15 80); --flag-ok: oklch(0.72 0.15 150); }
.sheet { display: grid; grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); gap: 14px; }
.card { background: var(--page-card); border: 1px solid var(--page-line); border-radius: 12px; padding: 10px; display: grid; gap: 8px; min-width: 0; cursor: pointer; text-align: left; }
.card:hover { border-color: var(--page-muted); }
.card .thumb { overflow: hidden; border-radius: 8px; position: relative; }
.card .thumb .scaler { position: absolute; left: 0; top: 0; }
.card .cap { font-size: 12px; color: var(--page-muted); display: flex; flex-wrap: wrap; gap: 4px 10px; }
.card .cap b { color: var(--page-fg); font-weight: 500; }
.badges { display: flex; flex-wrap: wrap; gap: 6px; }
.bdg { font-size: 11px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--page-line); color: var(--page-muted); }
.bdg.clip { border-color: var(--flag-clip); color: var(--page-fg); }
.bdg.small { border-color: var(--flag-small); color: var(--page-fg); }
.bdg.ok { border-color: var(--flag-ok); color: var(--page-fg); }
.summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
.summary table { width: 100%; border-collapse: collapse; font-size: 12px; }
.summary td, .summary th { padding: 4px 6px; border-bottom: 1px solid var(--page-line); text-align: left; color: var(--page-muted); }
.summary th { color: var(--page-faint); font-weight: 500; }
.summary td.n { text-align: right; font-variant-numeric: tabular-nums; color: var(--page-fg); }
.inspect { display: grid; gap: 8px; }
.inspect .stage { background: var(--page-card); }
.sizes .stage { margin-bottom: 6px; }
.kv { color: var(--page-muted); font-size: 13px; }
.kv b { color: var(--page-fg); font-weight: 500; }
.legend { display: flex; flex-wrap: wrap; gap: 14px; font-size: 12px; color: var(--page-muted); }
.legend i { display: inline-block; width: 12px; height: 12px; border-radius: 3px; vertical-align: -2px; margin-right: 6px; }
.findings li { margin-bottom: 6px; }
"""

# ---------- JS: the shared renderer code ----------
js = between(SRC, "const esc =", "/* ---------- layouts ---------- */")
js += between(SRC, "/* ---------- layouts ---------- */", "function homeHtml()")

js = sub(js, 'try { Object.assign(S, JSON.parse(localStorage.getItem("hw-vd") || "{}")); } catch (e) { /* storage blocked */ }\n', "")
js = sub(js, 'const save = () => { try { localStorage.setItem("hw-vd", JSON.stringify(S)); } catch (e) { /* storage blocked */ } };\n', "")
js = sub(js, 'const S = { dir: "p", surf: "dark", titles: "on", mono: "off", beyond: "off" };',
         'const S = { dir: "p", surf: "dark", titles: "on", mono: "off", beyond: "off", mix: true };')
js = sub(js, "const now = () => new Date(T0 + (performance.now() - P0));", "const now = () => new Date(T0);")
js = sub(js, "const CW = 169, CH = 187, G = 8, OX = 16, OY = 64;", "let CW = 169, CH = 187; const G = 8, OX = 16, OY = 64;")
js = sub(js, 'S.dir === "g" || S.beyond === "on"', 'S.dir === "g" || S.beyond === "on" || S.mix', count=-1)
js = sub(js, 'S.beyond === "on" ? 300 : 500', 'S.beyond === "on" ? 300 : S.mix ? 250 : 500')
js = sub(js, 'if (d === "i") {\n    const shown = list.slice(0, rows === 1 ? 4 : 9);',
         'if (d === "i" || (S.mix && cols >= 4)) {\n    const shown = list.slice(0, rows === 1 ? 4 : 9);')
js = sub(js, 'return `<div class="w-in">${title("Focus", open.length)}<div class="lst">${rowsHtml}</div></div>`;',
         'return `<div class="w-in${d === "p" ? " led" : ""}">${title("Focus", open.length)}<div class="lst">${rowsHtml}</div></div>`;')
# hub content from DATA
hub_items_start = js.index("  const items = [\n    { ic: I.cal")
hub_items_end = js.index("];", hub_items_start) + 2
js = js[:hub_items_start] + "  const items = DATA.hub.map((x) => ({ ...x, ic: I[x.ic] }));" + js[hub_items_end:]
js = sub(js, 'title("Northwind", "Client")', "title(DATA.client, \"Client\")", count=-1)
js = sub(js, '<span class="kick">Northwind</span>', '<span class="kick">${esc(DATA.client)}</span>')
js = sub(js, "New task in Northwind", "New task in ${esc(DATA.client)}", count=-1)
js = sub(js, "border-radius:12px;padding:14px 16px", "border-radius:var(--inner-r,12px);padding:14px 16px")
js = sub(js, "background:var(--active);border-radius:12px", "background:var(--active);border-radius:var(--inner-r,12px)")
js = sub(js, "const fsz = rows > 1 ? 118 : 64;", "const fsz = rows > 1 ? 118 : 64; /* fixed sizes: the sheet shows where they stop fitting */")
js = sub(js, '<div style="font-size:${fsz}px;line-height:0.84;', '<div class="numerals" style="font-size:${fsz}px;line-height:0.84;')

SHEET_JS = (HERE / "contact-sheet.sheet.js").read_text()
BODY = (HERE / "contact-sheet.body.html").read_text()

FONTS = ('<link rel="preconnect" href="https://fonts.googleapis.com">\n'
         '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@200..700&family=Geist+Mono:wght@300..500'
         '&family=Fraunces:ital,opsz,wght@0,9..144,300..600;1,9..144,300..600&family=Inter:wght@400..700'
         '&family=Source+Serif+4:wght@400..600&family=Cal+Sans&display=swap">\n')

html = ('<meta charset="utf-8">\n<title>Home test sheet</title>\n'
        '<meta name="claude:viewport-fit-sides" content="cover">\n' + FONTS +
        "<style>" + css + "</style>\n" + BODY +
        "\n<script>\n(() => {\n\"use strict\";\nconst $ = (s, r = document) => r.querySelector(s);\n" + js + "\n" + SHEET_JS + "\n})();\n</script>\n")
OUT.write_text(html)
print(f"wrote {OUT} ({len(html)} bytes)")

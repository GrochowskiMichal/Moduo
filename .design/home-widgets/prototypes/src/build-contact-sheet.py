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
from kit import HERE, kit

OUT = HERE.parent / "contact-sheet.html"
css, js = kit()

SHEET_JS = (HERE / "contact-sheet.sheet.js").read_text()
BODY = (HERE / "contact-sheet.body.html").read_text()

FONTS = ('<link rel="preconnect" href="https://fonts.googleapis.com">\n'
         '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@200..700&family=Geist+Mono:wght@300..500'
         '&family=Fraunces:ital,opsz,wght@0,9..144,300..600;1,9..144,300..600&family=Inter:wght@400..700'
         '&family=Source+Serif+4:wght@400..600&family=Cal+Sans&display=swap">\n')

html = ('<!DOCTYPE html>\n<meta charset="utf-8">\n<title>Home test sheet</title>\n'
        '<meta name="claude:search" content="A test sheet for dashboard widgets. It draws the same Home page under 76 theme setups that cover every pair of settings (surface, tint, accent, density, corners, font, window size) and checks each for cut-off content, small text and contrast. Click a setup to inspect it at full size.">\n'
        '<meta name="claude:viewport-fit-sides" content="cover">\n' + FONTS +
        "<style>" + css + "</style>\n" + BODY +
        "\n<script>\n(() => {\n\"use strict\";\nconst $ = (s, r = document) => r.querySelector(s);\n" + js + "\n" + SHEET_JS + "\n})();\n</script>\n")
OUT.write_text(html)
print(f"wrote {OUT} ({len(html)} bytes)")

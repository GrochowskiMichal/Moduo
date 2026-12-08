#!/usr/bin/env python3
"""Build prototypes/widget-concepts.html: the overnight pass's widget concepts
(W53-W60 and new faces), drawn in the approved mix with the shared kit.

Run from anywhere: python3 build-concepts.py
"""
from kit import HERE, kit

OUT = HERE.parent / "widget-concepts.html"
css, js = kit()
CONCEPTS_JS = (HERE / "concepts.js").read_text()
BODY = (HERE / "concepts.body.html").read_text()
FONTS = ('<link rel="preconnect" href="https://fonts.googleapis.com">\n'
         '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@200..700'
         '&family=Geist+Mono:wght@300..500&display=swap">\n')
html = ('<!DOCTYPE html>\n<meta charset="utf-8">\n<title>Widget concepts</title>\n'
        '<meta name="claude:search" content="Concepts for new dashboard widgets that read across tasks, calendar, mail, chat and contacts: close the day, at risk, my promises, a client pulse grid, pick up, on this day, an agent result pin and people who matter. Drawn as true-size dark widget tiles on two composed pages, at each size, and at the smallest window.">\n'
        '<meta name="claude:viewport-fit-sides" content="cover">\n' + FONTS +
        "<style>" + css + "</style>\n" + BODY +
        "\n<script>\n(() => {\n\"use strict\";\nconst $ = (s, r = document) => r.querySelector(s);\n" + js + "\n" + CONCEPTS_JS + "\n})();\n</script>\n")
OUT.write_text(html)
print(f"wrote {OUT} ({len(html)} bytes)")

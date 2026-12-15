"""Inline the group kits (1 to 5) into widget-studio.html between its markers."""
import pathlib, re
here = pathlib.Path(__file__).resolve().parent
page = here.parent / "widget-studio.html"
s = page.read_text()
js = (here / "studio-group1.js").read_text()
css = (here / "studio-group1.css").read_text()
js2 = (here / "studio-group2.js").read_text()
css2 = (here / "studio-group2.css").read_text()
js3 = (here / "studio-group3.js").read_text()
css3 = (here / "studio-group3.css").read_text()
js4 = (here / "studio-group4.js").read_text()
css4 = (here / "studio-group4.css").read_text()
js5 = (here / "studio-group5.js").read_text()
css5 = (here / "studio-group5.css").read_text()
for tag, body in (("G1JS", js), ("G1CSS", css), ("G2JS", js2), ("G2CSS", css2), ("G3JS", js3), ("G3CSS", css3), ("G4JS", js4), ("G4CSS", css4), ("G5JS", js5), ("G5CSS", css5)):
    a, b = f"/* {tag}:BEGIN */", f"/* {tag}:END */"
    assert s.count(a) == 1 and s.count(b) == 1, tag
    s = re.sub(re.escape(a) + r".*?" + re.escape(b), lambda m: a + "\n" + body + "\n" + b, s, flags=re.S)
page.write_text(s)
print("inlined", len(js), len(css), len(js2), len(css2), len(js3), len(css3), len(js4), len(css4), len(js5), len(css5))

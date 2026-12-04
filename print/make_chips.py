"""Generate casino-chip QR codes for the 007 Awards.

Usage:  python3 print/make_chips.py   (then: node print/render.js)
Writes SVG chips + print.html into print/, which render.js turns into PNG/PDF.
"""
import math, os, segno

URL = "https://biomar-digital.github.io/bond007/"
HERE = os.path.dirname(os.path.abspath(__file__))

VARIANTS = {
    #        body       inserts    ring/text   inner rim
    "burgundy": ("#7d1626", "#f1e6d2", "#c9a65a", "#5c0f1b"),
    "black":    ("#151213", "#7d1626", "#c9a65a", "#000000"),
    "gold":     ("#c9a65a", "#121011", "#5c0f1b", "#a8873f"),
}

def qr_group(size, x0, y0):
    q = segno.make(URL, error="h", micro=False)
    m = q.matrix
    n = len(m)
    cell = size / n
    rects = []
    for y, row in enumerate(m):
        x = 0
        while x < n:
            if row[x]:
                s = x
                while x < n and row[x]:
                    x += 1
                rects.append(f'<rect x="{x0 + s*cell:.2f}" y="{y0 + y*cell:.2f}" width="{(x-s)*cell + .4:.2f}" height="{cell + .4:.2f}"/>')
            else:
                x += 1
    return q.version, n, "".join(rects)

def chip(variant):
    body, insert, ring, rim = VARIANTS[variant]
    C, R = 500, 490
    # 8 edge inserts (classic chip stripes)
    ins = []
    for i in range(8):
        a = math.radians(i * 45 + 22.5)
        ins.append(f'<g transform="rotate({i*45+22.5} {C} {C})"><rect x="{C-48}" y="{C-R}" width="96" height="92" rx="6" fill="{insert}"/></g>')
    # small triangle studs between inserts
    studs = []
    for i in range(8):
        studs.append(f'<g transform="rotate({i*45} {C} {C})"><circle cx="{C}" cy="{C-R+46}" r="9" fill="{ring}"/></g>')
    qr_size = 372
    ver, n, rects = qr_group(qr_size, C - qr_size/2, C - qr_size/2)
    txt_r = 343
    # Top arc (left→right, clockwise) and bottom arc (left→right, counter-clockwise) for upright text
    top = f'M {C-txt_r} {C} A {txt_r} {txt_r} 0 0 1 {C+txt_r} {C}'
    bot_r = txt_r + 22
    bot = f'M {C-bot_r} {C} A {bot_r} {bot_r} 0 0 0 {C+bot_r} {C}'
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000">
  <defs>
    <path id="top-{variant}" d="{top}"/>
    <path id="bot-{variant}" d="{bot}"/>
  </defs>
  <circle cx="{C}" cy="{C}" r="{R}" fill="{body}"/>
  <circle cx="{C}" cy="{C}" r="{R}" fill="none" stroke="{rim}" stroke-width="6"/>
  {''.join(ins)}
  {''.join(studs)}
  <circle cx="{C}" cy="{C}" r="392" fill="none" stroke="{ring}" stroke-width="7"/>
  <circle cx="{C}" cy="{C}" r="378" fill="none" stroke="{ring}" stroke-width="2.5" stroke-dasharray="3 11"/>
  <g fill="{ring}" font-family="Jost, 'Futura', 'Avenir Next', Arial, sans-serif" font-weight="600" font-size="44" letter-spacing="9" text-anchor="middle">
    <text><textPath href="#top-{variant}" startOffset="50%">SCAN TO VOTE</textPath></text>
    <text><textPath href="#bot-{variant}" startOffset="50%">THE 007 AWARDS</textPath></text>
  </g>
  <g fill="{ring}" font-family="Georgia, serif" font-size="46" text-anchor="middle">
    <text x="{C-txt_r-2}" y="{C+16}">♠</text><text x="{C+txt_r+2}" y="{C+16}">♦</text>
  </g>
  <circle cx="{C}" cy="{C}" r="292" fill="#fffaf0"/>
  <circle cx="{C}" cy="{C}" r="292" fill="none" stroke="{rim}" stroke-width="4"/>
  <g fill="#121011">{rects}</g>
</svg>'''
    return svg, ver, n

def main():
    names = []
    for v in VARIANTS:
        svg, ver, n = chip(v)
        with open(os.path.join(HERE, f"qr-chip-{v}.svg"), "w") as f:
            f.write(svg)
        names.append(v)
        print(f"{v}: QR version {ver}, {n}x{n} modules (error correction H)")

    def inline(v):
        return open(os.path.join(HERE, f"qr-chip-{v}.svg")).read()

    sheet = "".join(f'<div class="cut">{inline(v)}</div>' for v in ["burgundy", "black", "gold", "burgundy", "black", "gold"])
    html = f'''<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital,opsz,wght@0,6..96,800;1,6..96,800;1,6..96,900&family=Jost:wght@500;600&display=block">
<style>
@page {{ size: A4; margin: 0; }}
* {{ box-sizing: border-box; }}
body {{ margin: 0; font-family: Jost, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }}
.page {{ width: 210mm; height: 297mm; page-break-after: always; position: relative; overflow: hidden; }}
.poster {{ background: #121011; color: #f1e6d2; text-align: center; padding: 22mm 18mm 0; }}
.kick {{ font-weight: 500; letter-spacing: .34em; font-size: 11pt; text-transform: uppercase; margin: 0; }}
.brand {{ font: italic 800 58pt/.9 "Bodoni Moda", serif; text-transform: uppercase; margin: 6mm 0 0; letter-spacing: -.01em; }}
.brand b {{ color: #c9a65a; font-weight: 900; }}
.poster .big {{ width: 132mm; margin: 12mm auto 0; display: block; }}
.poster .big svg {{ width: 100%; height: auto; display: block; filter: drop-shadow(0 4mm 6mm rgba(0,0,0,.6)); }}
.cta {{ font: 600 20pt Jost, sans-serif; letter-spacing: .22em; text-transform: uppercase; margin: 12mm 0 2mm; }}
.sub {{ font-size: 12pt; color: #c9a65a; letter-spacing: .08em; margin: 0; }}
.eyes {{ position: absolute; left: 0; right: 0; bottom: 14mm; font-size: 9pt; letter-spacing: .4em; text-transform: uppercase; color: #f1e6d2; }}
.sheet {{ padding: 14mm 15mm; display: grid; grid-template-columns: 1fr 1fr; gap: 10mm 12mm; align-content: start; }}
.sheet h2 {{ grid-column: 1 / -1; margin: 0; font: 600 10pt Jost, sans-serif; letter-spacing: .2em; text-transform: uppercase; color: #555; }}
.cut svg {{ width: 82mm; height: 82mm; display: block; margin: 0 auto; }}
.single {{ display: grid; place-items: center; background: transparent; }}
</style></head><body>
<section class="page poster">
  <p class="kick">BioMar Christmas Dinner</p>
  <h1 class="brand">The <b>007</b><br>Awards</h1>
  <div class="big">{inline("burgundy")}</div>
  <p class="cta">Scan to nominate</p>
  <p class="sub">Three awards · three nominations · one minute</p>
  <p class="eyes">For your eyes only</p>
</section>
<section class="page sheet"><h2>Cut-out chips — 8 cm · place on tables</h2>{sheet}</section>
</body></html>'''
    with open(os.path.join(HERE, "print.html"), "w") as f:
        f.write(html)

if __name__ == "__main__":
    main()

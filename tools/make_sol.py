#!/usr/bin/env python3
"""Sol, Helios's sun, as a mark: geometric, in round-ended strokes, with six-fold symmetry, in the sun's colours.

    python3 tools/make_sol.py            app/sol.svg (the app's icon), and art/helios-logo*.png if Playwright is here

From the middle out:
  - the core: a gold disc with a pale ring inside it;
  - the corona: an amber ring round the core, and twelve short gold dashes round that, between the rays;
  - the rays, 24 in a rhythm that repeats six times:
      six long ones, broken in two (amber near the sun, deep orange at the tip),
      six middle ones, broken the same way (amber, then a short orange tip),
      twelve short gold ones, each with a pale spark beyond it.
Small (40 pixels or less, like a tab's icon), the fine parts step back and the main rays get bolder, so it still
reads as Sol: the SVG does that by itself, with a media query on its own size.
"""
import math
import os
import sys

C = 256
DEEP, ORANGE, AMBER, GOLD, PALE, CORE = '#dd5a17', '#ec7f1c', '#f49e22', '#fbbf2a', '#ffd560', '#ffc93b'


def _pol(r, deg):
    a = math.radians(deg - 90)
    return C + r * math.cos(a), C + r * math.sin(a)


def _seg(r0, r1, deg, width, colour, cls):
    (x0, y0), (x1, y1) = _pol(r0, deg), _pol(r1, deg)
    return ('<line class="%s" x1="%.2f" y1="%.2f" x2="%.2f" y2="%.2f" stroke="%s" stroke-width="%g"/>'
            % (cls, x0, y0, x1, y1, colour, width))


def svg():
    out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">',
           '<title>Sol</title>',
           '<style>@media (max-width: 40px) { .fine { display: none } .ray { stroke-width: 30px } .ring { stroke-width: 18px } }</style>',
           '<g fill="none" stroke-linecap="round">']
    for i in range(24):
        d = i * 15
        if i % 4 == 0:                                    # six long rays, broken in two
            out += [_seg(112, 146, d, 15, AMBER, 'ray'), _seg(162, 210, d, 15, DEEP, 'ray')]
        elif i % 4 == 2:                                  # six middle rays, broken the same way
            out += [_seg(112, 150, d, 13, AMBER, 'ray'), _seg(164, 182, d, 13, ORANGE, 'fine')]
        else:                                             # twelve short rays, each with a spark beyond it
            out += [_seg(114, 140, d, 10, GOLD, 'fine'), _seg(158, 158.01, d, 10, PALE, 'fine')]
    for i in range(12):                                   # the corona's twelve dashes, between the rays
        out.append(_seg(82, 94, i * 30 + 15, 10, GOLD, 'fine'))
    out.append('<circle class="ring" cx="256" cy="256" r="64" stroke="%s" stroke-width="9"/>' % AMBER)
    out.append('</g>')
    out.append('<circle cx="256" cy="256" r="46" fill="%s"/>' % CORE)
    out.append('<circle class="fine" cx="256" cy="256" r="27" fill="none" stroke="%s" stroke-width="7"/>' % PALE)
    out.append('</svg>')
    return '\n'.join(out) + '\n'


def pngs(root, path):
    """The logo as 1024 x 1024 PNGs, drawn by a browser (Playwright and Chrome)."""
    from playwright.sync_api import sync_playwright
    art = os.path.join(root, 'art')
    os.makedirs(art, exist_ok=True)
    jobs = [('helios-logo.png', None, 0),                 # see-through, edge to edge
            ('helios-logo-github.png', None, 112),        # see-through, with room for GitHub's round badge
            ('helios-logo-night.png', '#111113', 112),    # on the website's night
            ('helios-logo-paper.png', '#f1f0ec', 112)]    # on the website's paper
    with sync_playwright() as p:
        b = p.chromium.launch(**({'executable_path': os.environ['CHROME']} if os.environ.get('CHROME') else {}), args=['--no-sandbox'])
        pg = b.new_page(viewport={'width': 1024, 'height': 1024})
        for name, bg, pad in jobs:
            pg.set_content('<html><body style="margin:0;background:%s"><img src="file://%s" style="display:block;margin:%dpx;width:%dpx;height:%dpx"></body></html>'
                           % (bg or 'transparent', path, pad, 1024 - 2 * pad, 1024 - 2 * pad))
            pg.wait_for_timeout(200)
            pg.screenshot(path=os.path.join(art, name), omit_background=bg is None)
        b.close()


if __name__ == '__main__':
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    path = os.path.join(root, 'app', 'sol.svg')
    with open(path, 'w') as f:
        f.write(svg())
    try:
        pngs(root, path)
        print('Sol: app/sol.svg and art/helios-logo*.png')
    except ImportError:
        print('Sol: app/sol.svg (install Playwright for the PNGs)', file=sys.stderr)

#!/usr/bin/env python3
"""Sol, Helios's sun, drawn square by square: 64 x 64 pixels, in the website's pixel-art style (the same Sol as the
mascot on the website's Helios page, with more detail).

    python3 tools/make_sol.py            app/sol.svg (the app's icon), and art/helios-logo*.png (needs Pillow)

How it's drawn:
  - a face that's a lit ball: light from the top left, seven tones from cream to deep orange, with a 4 x 4 ordered
    dither where two tones meet (so the shading reads as round, not as rings), a soft glint up top, and a 1-pixel
    dark rim all round so it holds up on any colour;
  - sixteen rays: eight long ones (the four straight ones longest), each a tapered spike, lighter on the side that
    faces the light, with the same rim; and eight short sparks between them;
  - Sol's face, as on the website: two eyes with a white catchlight, blush cheeks (dithered), and a smile.
"""
import math
import os
import sys

N = 64
CX = CY = 31.5
R = 17.6                     # the face's radius
LIGHT = (-0.55, -0.62, 0.56)

INK = {
    'rim': '#b8551a',        # the outline round everything
    'ray_dark': '#e8891c', 'ray': '#ffb83a', 'ray_lit': '#ffd76a',
    't0': '#fffbe8', 't1': '#fff1ad', 't2': '#ffe36a', 't3': '#ffd23f', 't4': '#ffc02e', 't5': '#f5a623', 't6': '#e48a1f',
    'glint': '#ffffff',
    'eye': '#3b2410', 'catch': '#ffffff',
    'cheek': '#ff8f7a', 'cheek_dark': '#f0705e',
    'mouth': '#7a3b10', 'tongue': '#d9503a',
}
BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]


def grid():
    g = {}

    # ── the rays (drawn first: the face goes over their roots) ──
    def spike(angle, start, length, half):
        ux, uy = math.cos(angle), math.sin(angle)
        vx, vy = -uy, ux                                         # across the ray
        lit_side = 1 if (vx * LIGHT[0] + vy * LIGHT[1]) > 0 else -1
        for y in range(N):
            for x in range(N):
                px, py = x + 0.5 - (CX + 0.5), y + 0.5 - (CY + 0.5)
                along = px * ux + py * uy
                across = px * vx + py * vy
                if along < start or along > start + length:
                    continue
                k = (along - start) / length                     # 0 at the root, 1 at the tip
                w = half * (1 - k) + 0.35
                if abs(across) <= w:
                    edge = abs(across) > w - 1.0
                    if edge and across * lit_side < 0:
                        g[(x, y)] = 'ray_dark'
                    elif across * lit_side > w * 0.25 or k > 0.75:
                        g[(x, y)] = 'ray_lit'
                    else:
                        g[(x, y)] = 'ray'

    for i in range(8):
        a = i * math.pi / 4 - math.pi / 2
        straight = i % 2 == 0
        spike(a, R + 1.6, 12.5 if straight else 9.5, 2.7 if straight else 2.2)
    for i in range(8):                                           # the short sparks between
        a = i * math.pi / 4 - math.pi / 2 + math.pi / 8
        for d in (R + 3.4, R + 4.4):
            x, y = int(round(CX + 0.5 + math.cos(a) * d - 0.5)), int(round(CY + 0.5 + math.sin(a) * d - 0.5))
            g[(x, y)] = 'ray_lit' if d < R + 4 else 'ray'

    # ── the face: a lit ball, dithered between tones ──
    L = math.sqrt(sum(c * c for c in LIGHT))
    lx, ly, lz = (c / L for c in LIGHT)
    tones = ['t0', 't1', 't2', 't3', 't4', 't5', 't6']
    for y in range(N):
        for x in range(N):
            dx, dy = (x + 0.5 - (CX + 0.5)) / R, (y + 0.5 - (CY + 0.5)) / R
            d2 = dx * dx + dy * dy
            if d2 > 1:
                continue
            dz = math.sqrt(1 - d2)
            lit = max(0.0, dx * lx + dy * ly + dz * lz)          # 0..1
            v = (1 - lit) * (len(tones) - 1) * 1.1 - 0.05
            v += (BAYER[y % 4][x % 4] / 16 - 0.47) * 0.9         # the dither
            g[(x, y)] = tones[max(0, min(len(tones) - 1, int(round(v))))]

    # ── the rim: one dark pixel round every shape, inside the grid ──
    shape = set(g)
    for (x, y) in list(shape):
        for ox, oy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            p = (x + ox, y + oy)
            if p not in shape and 0 <= p[0] < N and 0 <= p[1] < N:
                g[p] = 'rim'

    # ── a glint, top left ──
    for (x, y) in [(20, 18), (21, 18), (22, 18), (19, 19), (20, 19), (21, 19), (19, 20), (20, 20), (24, 17)]:
        g[(x, y)] = 'glint'

    # ── Sol's face ──
    def put(cells, ink):
        for c in cells:
            g[c] = ink
    for ex in (23, 37):                                          # eyes: 4 wide, 5 tall ovals, a catchlight top left
        put([(ex + i, 26 + j) for i in range(4) for j in range(5) if not (i in (0, 3) and j in (0, 4))], 'eye')
        put([(ex + 1, 27), (ex + 1, 28)], 'catch')
        put([(ex + 2, 27)], 'catch')
    for cx in (19, 44):                                          # cheeks, dithered
        for i in range(-2, 3):
            for j in range(0, 3):
                if abs(i) == 2 and j != 1:
                    continue
                put([(cx + i, 34 + j)], 'cheek' if (i + j) % 2 == 0 else 'cheek_dark')
    smile = [(27, 35), (28, 36), (29, 37), (30, 37), (31, 37), (32, 37), (33, 37), (34, 36), (35, 35)]
    put(smile, 'mouth')
    put([(30, 36), (31, 36), (32, 36), (33, 36), (29, 36)], 'mouth')
    put([(31, 36), (32, 36)], 'tongue')
    return g


def svg(g):
    out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" shape-rendering="crispEdges">' % (N, N),
           '<title>Sol</title>']
    order = ['rim', 'ray_dark', 'ray', 'ray_lit', 't6', 't5', 't4', 't3', 't2', 't1', 't0', 'glint', 'cheek_dark', 'cheek', 'mouth', 'tongue', 'eye', 'catch']
    for name in order:
        cells = sorted((y, x) for (x, y), v in g.items() if v == name)
        if not cells:
            continue
        d, i = [], 0
        while i < len(cells):                                    # runs along each row: fewer, longer rectangles
            y, x = cells[i]
            j = i
            while j + 1 < len(cells) and cells[j + 1] == (y, cells[j][1] + 1):
                j += 1
            d.append('M%d %dh%dv1h-%dz' % (x, y, j - i + 1, j - i + 1))
            i = j + 1
        out.append('<path fill="%s" d="%s"/>' % (INK[name], ''.join(d)))
    out.append('</svg>')
    return '\n'.join(out) + '\n'


def png(g, path, size=1024, background=None, pad=0):
    from PIL import Image
    unit = (size - 2 * pad) // N
    off = (size - unit * N) // 2
    im = Image.new('RGBA', (size, size), background or (0, 0, 0, 0))
    px = im.load()
    for (x, y), name in g.items():
        h = INK[name].lstrip('#')
        c = (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255)
        for yy in range(off + y * unit, off + (y + 1) * unit):
            for xx in range(off + x * unit, off + (x + 1) * unit):
                px[xx, yy] = c
    im.save(path, optimize=True)


if __name__ == '__main__':
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    g = grid()
    with open(os.path.join(root, 'app', 'sol.svg'), 'w') as f:
        f.write(svg(g))
    try:
        os.makedirs(os.path.join(root, 'art'), exist_ok=True)
        art = lambda name: os.path.join(root, 'art', name)
        png(g, art('helios-logo.png'))                                                   # see-through, edge to edge
        png(g, art('helios-logo-github.png'), pad=128)                                   # see-through, room for GitHub's round badge
        png(g, art('helios-logo-paper.png'), background=(241, 240, 236, 255), pad=128)   # on the website's paper
        png(g, art('helios-logo-night.png'), background=(17, 17, 19, 255), pad=128)     # on the website's night
    except ImportError:
        print('(Pillow isn\'t installed: made app/sol.svg only)', file=sys.stderr)
    print('Sol: app/sol.svg and art/helios-logo*.png')

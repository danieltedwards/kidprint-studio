# Draws the app icon: an isometric cube on a blue-purple tile.
import sys
from PIL import Image, ImageDraw
def icon(n):
    S = n * 4
    im = Image.new('RGB', (S, S))
    px = im.load()
    for y in range(S):
        for x in range(S):
            t = (x + y) / (2 * S)
            px[x, y] = (int(79 + (166 - 79) * t), int(140 + (108 - 140) * t), 255)
    d = ImageDraw.Draw(im)
    c, r = S / 2, S * 0.3
    import math
    pts = [(c + r * math.cos(math.radians(a)), c + 0.04 * S + r * math.sin(math.radians(a))) for a in (-90, -30, 30, 90, 150, 210)]
    ctr = (c, c + 0.04 * S)
    d.polygon([pts[0], pts[1], ctr, pts[5]], fill=(255, 201, 60))   # top
    d.polygon([pts[5], ctr, pts[3], pts[4]], fill=(255, 140, 66))   # left
    d.polygon([ctr, pts[1], pts[2], pts[3]], fill=(255, 90, 95))    # right
    return im.resize((n, n), Image.LANCZOS)
for n in (180, 512):
    icon(n).save(f'{sys.argv[1]}/icon-{n}.png')

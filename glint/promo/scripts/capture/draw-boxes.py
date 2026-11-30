"""Draws every {x,y,w,h} box of pages/layout.json (CSS px, ×dsf) on its PNG → <out>/<name>.boxes.jpg (verification).
Usage: python3 draw-boxes.py <pages dir> <out dir>"""
import json, os, sys
from PIL import Image, ImageDraw
pages, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
L = json.load(open(os.path.join(pages, 'layout.json')))
dsf = L['viewport']['dsf']
COL = ['#ff2d2d', '#2f6bff', '#00b36b', '#ff9f1a', '#c026d3', '#0891b2']
def boxes(obj, prefix=''):
    if isinstance(obj, dict):
        if all(k in obj for k in ('x', 'y', 'w', 'h')) and all(isinstance(obj[k], (int, float)) for k in ('x', 'y', 'w', 'h')):
            yield prefix, obj
        else:
            for k, v in obj.items():
                if not k.startswith('_'):
                    yield from boxes(v, prefix + ('.' if prefix else '') + k)
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            yield from boxes(v, f'{prefix}[{i}]')
for name, spec in L.items():
    if not name.endswith('.png'):
        continue
    im = Image.open(os.path.join(pages, name)).convert('RGB')
    d = ImageDraw.Draw(im)
    for i, (k, b) in enumerate(boxes(spec)):
        c = COL[i % len(COL)]
        d.rectangle([b['x'] * dsf, b['y'] * dsf, (b['x'] + b['w']) * dsf, (b['y'] + b['h']) * dsf], outline=c, width=4)
        d.text((b['x'] * dsf + 6, b['y'] * dsf + 4), k, fill=c)
    for k in ('cutX', 'playheadX'):
        if k in spec:
            d.line([spec[k] * dsf, 0, spec[k] * dsf, im.height], fill='#ff00ff', width=2)
    im.resize((im.width // 2, im.height // 2)).save(os.path.join(out, name.replace('.png', '.boxes.jpg')), quality=85)
    print(name, sum(1 for _ in boxes(spec)), 'boxes')

"""v2: natives from 02-stills.cjs → promo stills (1080x1920 / 1920x1080, Lanczos) + before-raw.png.
before-raw = the raw take frame (same moment as after-9x16) on flat graphite #28282C, scaled into exactly the
screen-content rect of after-9x16 (built at 2x then downsized with the same filter, so the slider reveal in S2
is pixel-aligned). Usage: python3 finalize-stills.py <WORK/stills> <out dir>"""
import json, sys, os
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
meta = json.load(open(os.path.join(src, 'stills.meta.json')))
report = {}
for name, m in meta['stills'].items():
    if name == 'raw':
        continue
    im = Image.open(os.path.join(src, name + '.native.png')).convert('RGB')
    size = (1920, 1080) if name == 'frame-16x9' else (1080, 1920)
    im = im.resize(size, Image.LANCZOS)
    im.save(os.path.join(out, name + '.png'), optimize=True)
    report[name] = {'w': size[0], 'h': size[1], 't': m['t'], 'content': m['layout']['content'], 'card': m['layout']['card']}

# before-raw: compose at 2x (2160x3840) like the natives, then the same Lanczos downsize.
c = meta['stills']['after-9x16']['layout']['content']
raw = Image.open(os.path.join(src, 'raw.native.png')).convert('RGB')
S = 2
canvas = Image.new('RGB', (1080 * S, 1920 * S), (0x28, 0x28, 0x2C))
w, h = round(c['w'] * S), round(c['h'] * S)
canvas.paste(raw.resize((w, h), Image.LANCZOS), (round(c['x'] * S), round(c['y'] * S)))
canvas.resize((1080, 1920), Image.LANCZOS).save(os.path.join(out, 'before-raw.png'), optimize=True)
report['before-raw'] = {'w': 1080, 'h': 1920, 't': meta['stills']['raw']['t'], 'content': c}
json.dump(report, open(os.path.join(src, 'final.json'), 'w'), indent=1)
for k, v in report.items():
    print(k, v['w'], v['h'], 't', v['t'], {kk: round(vv, 2) for kk, vv in v['content'].items()})

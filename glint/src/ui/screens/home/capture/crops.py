# Landing imagery, phase 2: crop the dpr-2 captures of capture.cjs (rects in CSS px) into small webp files
# in public/landing/ (name.webp = English UI, name.ru.webp = Russian UI). Needs Pillow with WebP.
# Usage: python3 crops.py [names…]   Env: LOCALE=ru, CAPTURE_DIR (same as capture.cjs).
import os, sys, tempfile
from PIL import Image
HERE = os.environ.get('CAPTURE_DIR') or os.path.join(tempfile.gettempdir(), 'glint-landing-capture')
LOCALE = os.environ.get('LOCALE', 'en')
CAP = os.path.join(HERE, 'cap-ru' if LOCALE == 'ru' else 'cap')
SUFFIX = '.ru' if LOCALE == 'ru' else ''
OUT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', '..', '..', 'public', 'landing'))
os.makedirs(OUT, exist_ok=True)
D = 2  # device pixel ratio of the captures
CROPS = {
    # name: (source, (x0, y0, x1, y1) in CSS px, output size). Tight 16:10 regions (~600 x 375 CSS px of UI
    # per 800 x 500 asset), so UI text stays legible at the size the landing shows them.
    'step-record': ('recorder.png', (843, 526, 1291, 806), (800, 500)),  # countdown/quality/fps rows, REC button, next-step hint
    'step-edit': ('editor.png', (0, 680, 352, 900), (800, 500)),  # timeline toolbar + ruler, video, zoom and text tracks
    'step-export': ('export.png', (330, 108, 1110, 595.5), (800, 500)),  # from the dialog's top border
    'f-zoom': ('zoomsel.png', (1100, 48, 1440, 260.5), (400, 250)),  # a selected auto zoom in the inspector
    'f-background': ('editor.png', (1100, 90, 1440, 302.5), (400, 250)),  # 'Presets' + all three rows
    'f-camera': ('webcam.png', (656, 408, 976, 608), (400, 250)),  # the round camera bubble on the preview
    'f-trim': ('trim.png', (1100, 48, 1440, 260.5), (400, 250)),
    'f-text': ('text.png', (312, 300, 792, 600), (400, 250)),
    'f-export': ('export.png', (330, 108, 810, 408), (400, 250)),
    'f-screenshot': ('image.png', (40, 150, 1060, 787.5), (400, 250)),
    'f-local': ('library.png', (8, 110, 632, 500), (400, 250)),  # 'Kept in this browser' + storage used
}
# Russian labels are wider: crops whose edge would cut a word move to the next gap.
CROPS_RU = {
    'step-edit': ('editor.png', (0, 680, 326, 883.75), (800, 500)),  # ends before «Зум» (EN ends after "Zoom")
}
if LOCALE == 'ru':
    CROPS.update(CROPS_RU)
FULL = {'ba-raw': ('ba-raw.png', (1600, 1000)), 'ba-glint': ('ba-glint.png', (1600, 1000))}
only = set(sys.argv[1:])
for name, (src, (x0, y0, x1, y1), size) in CROPS.items():
    if only and name not in only:
        continue
    im = Image.open(os.path.join(CAP, src)).convert('RGB')
    c = im.crop((round(x0 * D), round(y0 * D), round(x1 * D), round(y1 * D))).resize(size, Image.LANCZOS)
    c.save(os.path.join(OUT, name + SUFFIX + '.webp'), 'WEBP', quality=82, method=6)
for name, (src, size) in FULL.items():
    if only and name not in only:
        continue
    im = Image.open(os.path.join(CAP, src)).convert('RGB').resize(size, Image.LANCZOS)
    im.save(os.path.join(OUT, name + SUFFIX + '.webp'), 'WEBP', quality=80, method=6)
tot = 0
for f in sorted(os.listdir(OUT)):
    s = os.path.getsize(os.path.join(OUT, f)); tot += s
    print(f'{f:22s} {s/1024:6.1f} KB')
print(f'total {tot/1024:.1f} KB')

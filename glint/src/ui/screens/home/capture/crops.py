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
    # name: (source, (x0, y0, x1, y1) in CSS px, output size)
    'step-record': ('recorder.png', (830, 540, 1330, 852.5), (800, 500)),  # countdown/quality/fps rows, REC button, privacy lines
    'step-edit': ('editor.png', (0, 450, 720, 900), (800, 500)),
    'step-export': ('export.png', (315, 197, 1125, 703.25), (800, 500)),
    'f-zoom': ('editor.png', (0, 680, 352, 900), (400, 250)),
    'f-background': ('editor.png', (1100, 90, 1440, 302.5), (400, 250)),  # 'Presets' + all three rows
    'f-camera': ('webcam.png', (1100, 48, 1440, 260.5), (400, 250)),
    'f-trim': ('trim.png', (1100, 48, 1440, 260.5), (400, 250)),
    'f-text': ('text.png', (310, 335, 790, 635), (400, 250)),  # ends above the play button
    'f-export': ('export.png', (345, 215, 825, 515), (400, 250)),
    'f-screenshot': ('image.png', (40, 150, 1060, 787.5), (400, 250)),
}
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

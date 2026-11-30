#!/usr/bin/env python3
"""Measure the render pipeline's output-audio offset (sound-design §4.6).

Cross-correlates each synthesized SFX file against the rendered mix around the frame it was placed at
(Sequence.from) and reports how late it actually sounds, in samples and frames. Consistent residuals across
several pins = the pipeline offset (AAC priming etc.).

Usage: python3 scripts/measure-offset.py out/glint-vertical.mp4
"""
import subprocess
import sys
import numpy as np

SR = 48000
FPS = 30
MP4 = sys.argv[1] if len(sys.argv) > 1 else 'out/glint-vertical.mp4'


def decode(path, ch=1):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', str(ch), '-ar', str(SR), '-f', 'f32le', '-'],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


mix = decode(MP4)
# (file, placed-at frame = Sequence.from) — read from the compiled table via node would be nicer; keep in sync.
pins = [(p.split(':')[0], int(p.split(':')[1])) for p in sys.argv[2:]] or []
for name, frm in pins:
    tpl = decode(f'public/audio/sfx/{name}.wav')
    start = int(frm / FPS * SR)
    lo, hi = max(0, start - SR // 5), start + SR // 5 + len(tpl)
    seg = mix[lo:hi]
    # normalized cross-correlation over the window
    n = len(seg) - len(tpl)
    best, best_k = -1.0, 0
    tn = tpl / (np.linalg.norm(tpl) + 1e-9)
    for k in range(0, n, 4):
        w = seg[k:k + len(tpl)]
        c = float(np.dot(w, tn) / (np.linalg.norm(w) + 1e-9))
        if c > best:
            best, best_k = c, k
    # refine
    for k in range(max(0, best_k - 4), min(n, best_k + 5)):
        w = seg[k:k + len(tpl)]
        c = float(np.dot(w, tn) / (np.linalg.norm(w) + 1e-9))
        if c > best:
            best, best_k = c, k
    lag = lo + best_k - start
    print(f'{name:7s} placed f{frm:5d}: lag {lag:6d} samples = {lag / SR * FPS:+.2f} f  (corr {best:.2f})')

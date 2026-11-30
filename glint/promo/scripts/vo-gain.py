#!/usr/bin/env python3
"""Compute the voiceover's per-frame gain curve -> src/data/vo-gain.json.

The ElevenLabs VO sits at about -21 LUFS with -3.5 dBFS peaks. Social delivery wants the final mix at
-14..-16 LUFS without clipping, and the mix is normalized in Remotion volumes (not by re-encoding the
output). So: a base gain lifts the voice, and on the few frames where a syllable peak would exceed the
ceiling the gain dips just enough (look-ahead +-1 frame, 3-frame release) — a frame-accurate limiter
expressed as a volume automation curve. Values are quantized so Remotion's ffmpeg volume expression
stays shallow.

Note: Remotion pre-processes each track with `ffmpeg -ac 2`; a mono source is up-mixed with ffmpeg's
centre-mix law (-3 dB into each channel). The ceiling is therefore checked on the stereo output
(mono peak × gain × 0.707), and the base gain compensates the pan loss.

Usage: python3 scripts/vo-gain.py [base_gain_db] [ceiling_dbfs]
"""
import json
import subprocess
import sys
import numpy as np

BASE_DB = float(sys.argv[1]) if len(sys.argv) > 1 else 5.0
CEIL_DB = float(sys.argv[2]) if len(sys.argv) > 2 else -2.0
FPS = 30
SR = 48000
SRC = 'public/audio/voiceover.mp3'
TOTAL_FRAMES = 1275
STEP = 0.02  # quantization of the gain value
PAN = 10 ** (-3 / 20)  # ffmpeg mono→stereo centre-mix level

pcm = subprocess.run(
    ['ffmpeg', '-v', 'error', '-i', SRC, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
    check=True, capture_output=True,
).stdout
x = np.frombuffer(pcm, dtype=np.float32)
fpf = SR // FPS
n = int(np.ceil(len(x) / fpf))
peak = np.array([np.abs(x[i * fpf:(i + 1) * fpf]).max() if i * fpf < len(x) else 0 for i in range(n)])

base = 10 ** (BASE_DB / 20)
ceil = 10 ** (CEIL_DB / 20)
allowed = np.where(peak > 1e-6, ceil / np.maximum(peak * PAN, 1e-6), base)
g = np.minimum(base, allowed)
# look-ahead / hold: a frame takes the min of its neighbours so the dip is in place before the peak
g = np.minimum(g, np.minimum(np.roll(g, 1), np.roll(g, -1)))
# release: recover by at most ~0.6 dB per frame
rel = 10 ** (0.6 / 20)
for i in range(1, n):
    g[i] = min(g[i], g[i - 1] * rel)
# attack smoothing backwards (no step bigger than ~0.8 dB going down)
att = 10 ** (0.8 / 20)
for i in range(n - 2, -1, -1):
    g[i] = min(g[i], g[i + 1] * att)
g = np.floor(g / STEP) * STEP  # quantize downward (never exceed the ceiling)
curve = [round(float(v), 3) for v in g] + [round(float(np.floor(base / STEP) * STEP), 3)] * max(0, TOTAL_FRAMES - n)

out_peak = max(float(peak[i] * curve[i] * PAN) for i in range(n))
json.dump({'baseDb': BASE_DB, 'ceilingDbfs': CEIL_DB, 'gain': curve}, open('src/data/vo-gain.json', 'w'))
dips = sum(1 for i in range(n) if curve[i] < np.floor(base / STEP) * STEP - 1e-9)
print(f'base {base:.3f} ({BASE_DB} dB); frames dipped: {dips}/{n}; distinct values: {len(set(curve))}; '
      f'max out peak (stereo, per channel) {20*np.log10(out_peak):.2f} dBFS')

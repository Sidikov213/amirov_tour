#!/usr/bin/env bash
# Synthesize the promo's SFX with ffmpeg only (no third-party samples). Deterministic: aevalsrc noise
# uses ffmpeg's seeded random(). Output: public/audio/sfx/*.wav (48 kHz stereo, peak-normalized ~ -3 dBFS;
# mix levels are set in Remotion volumes).
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=public/audio/sfx
mkdir -p "$OUT"
FF="ffmpeg -v error -y"

# 1) Soft UI click — a short, dry mechanical tick: damped mid partials + a tiny low "body" + a 2 ms noise
#    transient. ~90 ms, no tonal tail (reads as a physical switch, not a game bleep).
$FF -f lavfi -i "aevalsrc=exprs='0.55*exp(-t*230)*sin(2*PI*1750*t)+0.25*exp(-t*300)*sin(2*PI*2950*t)+0.45*exp(-t*70)*sin(2*PI*150*t)*(1-exp(-t*900))+0.35*exp(-t*1100)*(2*random(0)-1)':s=48000:d=0.09" \
  -af "highpass=f=90,lowpass=f=9000,afade=t=out:st=0.06:d=0.03,alimiter=limit=0.7:level=false,aformat=channel_layouts=stereo" \
  -ar 48000 "$OUT/click.wav"

# 2) Airy whoosh — band-limited noise whose band sweeps upward then settles, with an asymmetric swell
#    (slow rise, quick release) so the loudest point sits at ~0.42 s. Stereo width from two decorrelated
#    noise seeds.
WF=$(mktemp)
cat > "$WF" <<'EOF2'
asendcmd=c='0.0-0.75 [expr] bandpass@bp f 500+3400*TI*sqrt(TI)',
bandpass@bp=f=500:width_type=q:w=0.9,
highpass=f=180,
volume=volume='if(lt(t\,0.42)\,pow(t/0.42\,2.2)\,pow(max(0\,1-(t-0.42)/0.33)\,1.7))':eval=frame,
afade=t=out:st=0.70:d=0.05,
lowpass=f=7000,
alimiter=limit=0.7:level=false
EOF2
$FF -f lavfi -i "aevalsrc=exprs='(2*random(0)-1)|(2*random(1)-1)':s=48000:d=0.75" -filter_script:a "$WF" -ar 48000 "$OUT/whoosh.wav"
rm -f "$WF"

# 3) Sparkle chime — bell-like additive partials (fundamental + inharmonic 2.76× / 5.40× overtones) on a
#    rising E-major arpeggio with 45 ms staggers, exponential decays, plus a faint airy shimmer; a short
#    echo gives the tail some space. ~1.8 s.
CH=""
i=0
for f in 1318.51 1975.53 2637.02 3322.44; do
  d=$(python3 -c "print(round($i*0.045,3))")
  term="(gte(t,$d))*exp(-(t-$d)*3.2)*(0.5*sin(2*PI*$f*(t-$d))+0.18*sin(2*PI*$f*2.76*(t-$d))*exp(-(t-$d)*6)+0.07*sin(2*PI*$f*5.4*(t-$d))*exp(-(t-$d)*10))"
  CH="${CH}${CH:+ + }${term}"
  i=$((i+1))
done
SHIM="0.05*exp(-t*5)*(1-exp(-t*40))*(2*random(0)-1)"
$FF -f lavfi -i "aevalsrc=exprs='($CH)*0.55 + $SHIM':s=48000:d=1.8" \
  -af "highpass=f=400,aecho=0.8:0.6:70|130:0.25|0.15,afade=t=in:d=0.004,afade=t=out:st=1.35:d=0.45,alimiter=limit=0.7:level=false,aformat=channel_layouts=stereo" \
  -ar 48000 "$OUT/chime.wav"

for f in "$OUT"/*.wav; do
  printf '%s  ' "$f"; ffprobe -v error -show_entries format=duration -of csv=p=0 "$f"
done

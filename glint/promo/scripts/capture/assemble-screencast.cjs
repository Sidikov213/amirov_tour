// v2: encodes a take of record-landing-ru.cjs (uniform 30 fps JPEG frames, 2560x1600) into
//   <out>.mp4      1280x800 H.264 High yuv420p (lanczos downscale) — public/footage/raw-session.mp4
//   <out>-2x.mp4   2560x1600 H.264 master of the same frames — the Glint project source for the export/stills/editor
// Usage: node assemble-screencast.cjs <takeDir> <outBase (no .mp4)>
const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const dir = process.argv[2]; const out = process.argv[3];
const j = JSON.parse(fs.readFileSync(path.join(dir, 'frames.json'), 'utf8'));
const fps = j.fps || 30;
const common = ['-y', '-hide_banner', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(dir, 'f%05d.jpg')];
const enc = ['-c:v', 'libx264', '-preset', 'slow', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', '-r', String(fps)];
execFileSync('ffmpeg', [...common, '-vf', 'scale=1280:800:flags=lanczos,format=yuv420p', ...enc, '-crf', '15', out + '.mp4'], { stdio: 'inherit' });
execFileSync('ffmpeg', [...common, '-vf', 'format=yuv420p', ...enc, '-crf', '17', out + '-2x.mp4'], { stdio: 'inherit' });
console.log('frames', j.frames.length, 'fps', fps, 'duration', (j.frames.length / fps).toFixed(3), '→', out + '.mp4', out + '-2x.mp4');

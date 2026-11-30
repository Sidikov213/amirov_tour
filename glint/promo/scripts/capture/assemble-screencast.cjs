const fs = require('fs'); const path = require('path');
const dir = process.argv[2]; const out = process.argv[3]; const DUR = Number(process.argv[4] || 15.24); const FPS = 25;
const j = JSON.parse(fs.readFileSync(path.join(dir, 'frames.json'), 'utf8'));
const t0 = j.marks.t0; const fr = j.frames;
let lines = []; let k = 0;
const N = Math.round(DUR * FPS);
for (let i = 0; i < N; i++) {
  const t = t0 + i / FPS + 0.5 / FPS; // sample at the middle of the output frame interval
  while (k + 1 < fr.length && fr[k + 1].ts <= t) k++;
  lines.push(`file '${path.join(dir, fr[k].file)}'\nduration ${1 / FPS}`);
}
lines.push(`file '${path.join(dir, fr[k].file)}'`);
fs.writeFileSync(path.join(dir, 'concat.txt'), lines.join('\n') + '\n');
console.log('frames', N, 'first src', fr[0].ts - t0);

<div align="center">

<img src="public/icon-192.png" width="96" height="96" alt="Glint logo" />

# Glint

**Screen recordings that shine.**
Record your screen, let auto‑zoom follow the action, drop it on a gorgeous background and export a polished
MP4, WebM or GIF — in minutes, right in your browser.

**Free · Private (nothing is uploaded) · No sign‑up · Works offline**

<br/>

<img src="docs/demo.gif" width="720" alt="A screen recording polished with Glint: background, window frame, auto-zoom" />

<sub>This GIF was recorded, auto-zoomed and exported with Glint itself.</sub>

</div>

---

## Screenshots

| Landing (live auto-zoom demo) | Editor |
|---|---|
| <img src="docs/landing.png" alt="Glint landing page" /> | <img src="docs/editor.png" alt="Glint editor with timeline, auto-zooms and inspector" /> |
| **Export settings** | **Result** |
| <img src="docs/export.png" alt="Export dialog: MP4, WebM, GIF up to 4K" /> | <img src="docs/export-done.png" alt="Finished GIF with a gradient background and macOS window frame" /> |

## Why Glint

Polished product demos usually mean a paid desktop app (often Mac‑only) or a cloud tool that uploads your
screen to someone else's servers. Glint gives you the same "wow" look for free, on any desktop OS, and your
recordings never leave your device — all processing happens locally with WebCodecs.

| | Glint | Typical desktop studio | Typical cloud recorder |
|---|---|---|---|
| Price | **Free** | $89–$229 | Subscription |
| Platforms | **Any desktop browser** | Often macOS only | Browser + upload |
| Your video is uploaded | **Never** | No | Yes |
| Auto‑zoom on activity | **Yes** | Yes | Rarely |
| Export MP4 / WebM / GIF up to 4K | **Yes** | Yes | Plan‑dependent |
| Watermark | **Optional, one click to remove** | No | Often forced on free plans |

## Features

- **One‑click recording** — screen/window/tab + microphone + system audio + webcam, countdown, pause/resume,
  floating always‑on‑top controls (Document Picture‑in‑Picture).
- **Auto‑zoom** — on‑device motion analysis finds where things happen (typing, clicking, small UI changes) and adds
  smooth, cinematic zooms. Ignores scrolls and page switches. Edit, add or remove zooms on the timeline.
- **Beautiful framing** — 24 curated gradient & mesh backgrounds or your own image (blur/dim), padding, rounded
  corners, realistic shadows, macOS / browser window frames, crop.
- **Webcam bubble** — circle/rounded/square, drag anywhere, auto‑shrinks while zoomed.
- **Editing** — split, trim, delete, speed up boring parts (0.25×–16×), mute clips, text callouts, undo/redo,
  keyboard shortcuts.
- **Social formats** — 16:9, 9:16 (Reels/TikTok/Shorts), 1:1, 4:5, 4:3 in one click.
- **Export** — MP4 (H.264), WebM (VP9), GIF; 720p → 4K; 24/30/60 fps; frame‑accurate offline rendering.
- **Screenshot beautifier** — paste a screenshot (Ctrl/⌘+V) and get a stunning PNG in one second; copy to clipboard.
- **Private & offline** — projects are stored in your browser (IndexedDB). Installable PWA, works without internet.
- **English & Russian** UI.

## Quick start

```bash
cd glint
npm install
npm run dev        # http://127.0.0.1:5173
```

Production build (static files in `dist/`, host anywhere — GitHub Pages, Netlify, Vercel, S3, nginx):

```bash
npm run build
npm run preview
```

Tests:

```bash
npm test                              # 418 unit tests (Vitest)
./tests/fixtures/make-fixtures.sh     # generate synthetic screen recordings (needs ffmpeg)
npm run e2e                           # 6 end-to-end scenarios in headless Chromium with fake camera/mic/screen
```

The E2E suite records with fake devices, imports, edits (split, speed, zoom, text), exports MP4/GIF/PNG and checks
the files with `ffprobe`, verifies persistence across reloads and audits ~2,000 strings of the Russian UI.

## Deploy

- **GitHub Pages**: the repository ships `.github/workflows/glint-pages.yml`. Enable *Settings → Pages → Source:
  GitHub Actions*, push to `main`, done.
- **Netlify / Vercel / Cloudflare Pages**: base directory `glint`, build command `npm run build`, output `dist`.
  No server, no environment variables, no database.

## Browser support

| | Record | Edit & export |
|---|---|---|
| Chrome / Edge / Brave / Arc / Opera (desktop) | ✅ | ✅ |
| Firefox (desktop) | ✅ (no system audio) | ✅ (WebCodecs) |
| Safari 17+ | ⚠️ partial | ✅ |
| Mobile browsers | ❌ (no screen capture API) | ✅ screenshots & imported videos |

## Architecture

100% client‑side: React + TypeScript + Vite, [mediabunny](https://mediabunny.dev) for demuxing/muxing on top of
WebCodecs, a deterministic Canvas2D compositor shared by the live preview and the exporter (what you see is exactly
what you export). See [ARCHITECTURE.md](ARCHITECTURE.md).

## License

MIT

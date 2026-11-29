# Glint — architecture

Glint is a 100% client-side web app (no backend). Media never leaves the device.

```
src/
  core/types.ts            Shared data contract (Project, Clip, ZoomSegment, settings, export types)
  core/ids.ts              uid(), clamp(), lerp()
  core/defaults.ts         Default settings + project factories
  core/timeline.ts         Pure time mapping (output <-> source), clip/zoom/overlay editing ops
  core/camera.ts           Deterministic camera = f(source time, zooms)  (preview == export)
  core/render/             Canvas2D compositor (background, card, chrome, shadow, webcam, overlays, watermark)
  core/analysis/           Motion analysis → auto-zoom (pure algorithm + mediabunny/worker driver)
  core/media/              Probe, remux MediaRecorder output, thumbnails, waveform, filmstrip
  core/export/             WebCodecs export via mediabunny: MP4/WebM/GIF + still images
  core/playback/           Real-time preview engine (<video> + compositor → canvas)
  recorder/                getDisplayMedia/getUserMedia + MediaRecorder
  storage/                 IndexedDB (projects + blobs)
  state/editorStore.ts     Zustand store with undo/redo + autosave
  app/                     App shell, hash router, project creation flows
  i18n/                    EN/RU dictionaries (one namespace file per area)
  ui/kit/                  Design-system components
  ui/screens/              Home (landing + library), Recorder, Editor (preview, timeline, inspector, export)
```

## Conventions
- Source time vs output time: see the header of `core/types.ts`.
- Rendering is a pure function of (project, source frame, time). The preview and the exporter share
  `core/camera.ts`, `core/timeline.ts` and `core/render/compositor.ts`, so what you see is what you export.
- All editing operations are immutable and go through `useEditor().mutate()` (undo/redo + autosave).
- Strings shown to users go through `t('namespace.key')` with English + Russian dictionaries.

## Testing
- `npm test` — unit tests (Vitest, node).
- `npm run e2e` — end-to-end tests in headless Chromium with fake camera/mic/screen
  (`tests/fixtures/make-fixtures.sh` generates synthetic screen recordings with ffmpeg).

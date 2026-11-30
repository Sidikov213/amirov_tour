# Glint end-to-end tests

`tests/e2e/run.mjs` builds the production bundle, serves it with `vite preview` on port 5240 and
drives it in headless Chromium with fake camera, microphone and screen capture. Each scenario runs in
a fresh browser context, so it starts with an empty IndexedDB.

## Run

```bash
bash tests/fixtures/make-fixtures.sh            # once: synthetic screen recordings (needs ffmpeg)
NODE_PATH=/opt/node-tools/node_modules npm run e2e   # this dev container
# elsewhere: npm i -D playwright && npx playwright install chromium && npm run e2e
```

You need `ffmpeg` and `ffprobe` on `PATH`, because the suite checks exported files with them. A full
run takes about 75 seconds. Each scenario prints `PASS` or `FAIL`, and the exit code is non-zero if
any scenario fails.

| Env | Default | Meaning |
| --- | --- | --- |
| `E2E_ONLY=3,5` | all | run only these scenarios |
| `E2E_SKIP_BUILD=1` | off | reuse the last build in `$E2E_OUT/dist` |
| `E2E_PORT` | `5240` | preview port |
| `E2E_OUT` | `/tmp/glint-<port>` | where the build, downloads and `fail-<n>.png` screenshots go |
| `E2E_HEADED=1` | off | show the browser |

## Scenarios

1. **Landing.** The page renders, the hero demo canvas changes within 1s, and the console has no
   errors while scrolling the whole page. Switching to RU translates the page, survives a reload, and
   switching back gives EN.
2. **Record.** The recorder captures screen, camera and mic with no countdown, then *Stop & edit*.
   The editor opens with a webcam track and audio, auto-zoom finishes, and the data is in IndexedDB.
   The recording is exported as WebM and must decode, including its audio.
3. **Import and edit.** Import `screen.webm` through the file picker. Then: a manual zoom (`Z`), a
   split at 3s (`S`), 2× speed on the second clip from the inspector, a text callout (`T`), and
   play/pause (`Space`). Export MP4 at 720p and check it with ffprobe: duration within ±0.15s of the
   edited duration, video and audio present, the size the dialog showed, and the fixture's dark flash
   at the remapped output time. Then export a GIF and check that it is a valid, decodable GIF.
4. **Image paste.** Paste the screenshot as a real `ClipboardEvent`. The image editor opens, and
   PNG exports at 1× and 2× must decode at the size the dialog showed.
5. **Persistence.** Import `screen.mp4`, then split, type text, change the background preset and
   rename the project. Undo and redo work by keyboard and by the top-bar buttons. Autosave writes
   everything to IndexedDB, and after a reload everything is restored without auto-zoom running
   again. Deleting the project from the library removes its record and media blobs.
6. **RU i18n audit.** With a `ru-RU` browser, the suite walks the landing page, recorder, editor
   (every inspector tab and selection panel, inline text editing, shortcuts dialog), the export
   dialog (MP4, GIF, progress, done) and the library. It checks every visible text node and every
   `aria-label`, `title` and `placeholder`. It fails on a raw i18n key, an unfilled `{placeholder}`,
   or an English dictionary value whose Russian translation is different. Phrases that use only Latin
   letters are listed as warnings.

## How the suite reaches app state

The editor store is built into its own chunk (`assets/editorStore-*.js`), and the app loads that chunk
by dynamic import. Importing the same URL from the page returns the same module instance, so
`window.__ed` is the app's real `useEditor` store. Scenarios use it to make precise edits and to
assert state. Projects are always created through the real UI (file picker, paste, recorder), and the
suite checks persistence by reading IndexedDB directly.

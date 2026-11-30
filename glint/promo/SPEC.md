# Glint — vertical promo with voiceover (design spec)

Made with the **video-shotcraft** pipeline (autonomous mode, `references/pipeline.md`) in Remotion.
Skill repo (read-only reference): `/home/user/vincentwei1021/video-shotcraft` — shot cards in
`references/shots/**`, their tuned Remotion demos in `demos/**`, aesthetic rules in
`references/aesthetic-rules.md`, reusable components in `assets/lib/` (PageCam, Caption, FlashCut, DigitRoll).

## Stage 0 — product brief & constraints

- **Product**: Glint — free, private, 100% in-browser studio: record screen + webcam + mic, *auto-zoom* finds the
  action, gorgeous backgrounds / window frame / shadow / webcam bubble, cut & speed up, text callouts, export
  MP4/WebM/GIF up to 4K incl. vertical 9:16. Nothing is uploaded, no sign-up.
- **Audience**: creators, indie devs, marketers watching Reels / TikTok / Shorts. **Language: Russian.**
- **Format**: 1080×1920, 30 fps, H.264 + AAC, ~42.5 s (1275 frames). Sound on (voiceover) but must also read
  with sound off → burned-in captions.
- **Audio**: voiceover = `public/audio/voiceover.mp3` (ElevenLabs, 40.75 s, starts at frame 0). Word timings:
  `src/data/voiceover.json` (`sentences[].words[] {text,start,end}` in seconds). BGM =
  `public/audio/bgm-house-vibez.mp3` (Mixkit free license, House ~123 BPM) at low level under the voice
  (≈ −24 dB relative, i.e. volume ~0.10–0.14, fade in 0.5 s, fade out over the last 1.5 s). Optional synthesized
  SFX (generated with ffmpeg, no third-party samples): soft UI click, airy whoosh, final sparkle chime.
- **Data safety**: all footage is Glint's own UI and synthetic content. No personal data.
- **Truthfulness**: only show features Glint really has.

## Stage 1 — visual direction (from Glint's own design system)

Tokens (from `glint/src/styles/tokens.css`):
- bg `#0A0A0F`, surfaces `#111118` / `#17171F` / `#1E1E28`, hairline `rgba(255,255,255,.08)`
- text `#EDEDF3`, secondary `#A1A1B5`, tertiary `#6B6B80`
- **glint gradient** `linear-gradient(90deg,#FFD36E,#FF7A59,#B45CFF)` — only for the hero accents (key words,
  active states, logo), never as wallpaper everywhere.
- Type: **Inter** 600–800 for headlines/captions (tight tracking −0.02em), **Instrument Serif italic** for the
  single emotional accent word per title (as on the landing: "that *shine*." → «которые *сияют*.»).
- Motion personality: premium creative tool → entrances `Easing.bezier(0.16, 1, 0.3, 1)` (expo-out), main
  duration ~18–24 f, overshoot ≤ 1.04, no squash; holds: logo ≥ 36 f, batch animations rest ≥ 15 f.
- Deterministic rendering only (no Math.random / Date.now; seeded noise).
- Safe zones for vertical social: keep important content within x 60–1020, y 180–1560 (TikTok/Reels UI covers
  the bottom ~360 px and the right ~120 px). Captions live at y ≈ 1330–1480.

## Stage 2 — feature → shot mapping (cards from the library)

| # | Voice line (RU) | Feature | Shot card(s) (adapted to 9:16) |
|---|---|---|---|
| 1 | «Хватит выкладывать скучные записи экрана.» | hook / problem | `typography/lead-word-zoom-assemble` over the raw, desaturated recording |
| 2 | «Glint превращает обычную запись в видео, которое хочется досмотреть.» | core value | `data/before-after-slider-scrub` raw → Glint result |
| 3 | «Нажимаете «Записать» и просто работаете.» | recording | `camera/crash-zoom-punch` onto the Record button + click ripple → countdown «3» |
| 4 | «Автозум сам находит, где происходит действие, и плавно приближает камеру.» | auto-zoom | real Glint 9:16 export with auto-zoom + `effects/fui-hud-moves` (reticle-lock-on) |
| 5 | «Красивый фон, рамка окна, тень и кружок с веб-камерой в один клик.» | styling | word-synced build-up of real Glint compositor stills (bg → chrome → shadow → webcam), chips pop on each spoken word |
| 6 | «Обрезаете лишнее, ускоряете скучные моменты, добавляете подписи.» | editing | `camera/cursor-flyover` over the real editor (timeline) + `ui-entrance/draw-svg-trace` circles on split / 2× / text |
| 7 | «Экспорт в MP4 или GIF до 4K и вертикально, для Reels и TikTok.» | export | export dialog close-up, format chips pop on words, then landscape → vertical aspect morph |
| 8 | «Бесплатно, без регистрации, и видео никуда не загружается: всё прямо в браузере.» | trust | `typography/blur-slide` three statements, each lands on its word |
| 9 | «Glint. Записи экрана, которые сияют.» | brand | `outro/logo-shrink-wordmark-lockup`-style lockup; logo + wordmark + tagline, hold ≥ 36 f |

Each card's tuned demo lives in `demos/<category>/<card>/` (some in `demos/_legacy/...`); read the card
(`references/shots/<category>/<card>.md`) and its demo source before adapting; keep its easing/timing ratios.

## Stage 3 — storyboard (frame-accurate @30 fps; voice starts at frame 0)

Shot boundaries lead the voice by ~4–6 frames. Word cue frame = round(word.start × 30).

| # | from–to (f) | Picture | Notes |
|---|---|---|---|
| 1 | 0–96 | Dark bg. The **raw recording** (`footage/raw-session.mp4`, playing, desaturated 60%, slightly dimmed, small, grey letterbox — deliberately boring) sits in the upper half. Kinetic type: «ХВАТИТ» huge (lead word zoom, 2.3× → settles) then «скучных записей экрана» assembles word by word under it, synced to the spoken words. | No captions (the type is the caption). |
| 2 | 96–232 | Full-frame before/after: left = the same raw frame (`stills/before-raw.png` on flat grey), right = Glint result (`stills/after-9x16.png`). The split bar whips across then slow-sweeps (card timing), revealing Glint fully by ~f190; Glint logo glint-sparkles at the bar on «Glint». End on the full Glint look. | Captions on. |
| 3 | 232–329 | Real recorder page (`pages/recorder-ru.png`, 2x) in a PageCam: start wide (page fitted to width), crash-zoom onto the «Начать запись» button on «Записать» (~f253), click ripple + soft click SFX, then a cut to the countdown (`pages/recorder-countdown-ru.png` or an animated «3 · 2 · 1» in Glint's style) on «просто работаете». | Captions on. |
| 4 | 329–480 | `footage/glint-autozoom-9x16.mp4` (real Glint export of the RU landing, auto-zoom on) plays full-bleed from the Features grid at rest (out frame 232); reticle brackets fly in on «Автозум» and lock onto the «Автозум, который следует за действием» card on «находит» (chip «Автозум» pops in its top-centre slot), hold the lock with a slow anticipation push, then hand off to Glint's own 2.6× zoom, which starts on «плавно приближает» (out frame 329) and plays live to the cut — no freeze. | Captions on. |
| 5 | 480–634 | Real Glint compositor stills, all 1080×1920, a different hero moment and background preset («mint») than S2: `stills/build-0-bare.png` → on «Красивый» the bare recording morphs (scale) into the inset window while presets flick behind it (`build-1-flick-citrus/ocean/berry.png`) and settle on «фон» (`build-1-bg.png`) → on «рамка окна» `build-2-chrome.png` → on «тень» `build-3-shadow.png` → on «кружок с веб-камерой» `build-4-webcam.png`; each later switch is a registered 3–4 f dissolve (content never doubles) with a tiny whole-frame pulse, and a chip (Фон / Рамка окна / Тень / Веб-камера) stacks in at the top on its word; on «в один клик» a cursor clicks and all chips merge into one ✓ pill, settled ≥14 f before the cut. | Captions on. |
| 6 | 634–770 | Real editor (`pages/editor-ru.png`, 2x) — PageCam flyover along the timeline: on «Обрезаете» focus the «Разрезать» (split) tool in the timeline toolbar, on «ускоряете» the «2×» clip badge, on «подписи» the text track block; each focus gets a hand-drawn circle trace (draw-svg-trace) in the glint gradient. | Captions on. |
| 7 | 770–935 | Export dialog close-up (`pages/export-ru.png`, 2x): chips «MP4», «GIF», «4K» pop on their words; on «вертикально» a Glint frame morphs from 16:9 (`stills/frame-16x9.png`) to 9:16 (`stills/frame-9x16.png`) with «Reels · TikTok» labels. | Captions on. |
| 8 | 935–1120 | Dark bg with a faint glint glow. Three statements blur-slide in, each landing on its word: «Бесплатно», «Без регистрации», «Ничего не загружается» (with small line icons), then «Всё — прямо в браузере» as a browser-window outline wraps them. | No captions. |
| 9 | 1120–1275 | Logo lockup: sparkle mark scales in with a single sheen, wordmark «Glint» on «Glint.» (~f1126), tagline «Записи экрана, которые *сияют*.» (italic serif gradient on «сияют») on its words; final hold ≥ 36 f; sparkle chime SFX on the logo. | No captions. |

Captions (shots 2–7): Reels-style chunks of 2–4 words from `voiceover.json`, Inter 800, 60–64 px, white with a
soft dark shadow, current word highlighted with the glint gradient, quick 6 f pop-in per chunk. Keep within the
safe zone. Never show the bracket tags (already removed from the JSON).

## Stage 4 — assets (`public/`)

| Path | What | Source |
|---|---|---|
| `audio/voiceover.mp3` | VO (40.75 s) | ElevenLabs |
| `audio/bgm-house-vibez.mp3` | BGM | Mixkit (free license) |
| `footage/raw-session.mp4` | raw 1280×800 screen recording of the Glint landing, RU locale (15.24 s) | Playwright / CDP screencast |
| `footage/glint-autozoom-9x16.mp4` | Glint's own 9:16 export of that recording with auto-zoom | Glint exporter |
| `stills/before-raw.png`, `stills/after-9x16.png` | same moment raw vs Glint | Glint compositor |
| `stills/build-0..4-*.png`, `stills/build-1-flick-*.png` | styling build-up (1080×1920) + preset flicks | Glint compositor |
| `stills/frame-16x9.png`, `stills/frame-9x16.png` | aspect morph | Glint compositor |
| `pages/recorder-ru.png`, `pages/recorder-countdown-ru.png`, `pages/editor-ru.png`, `pages/export-ru.png` | 2x UI screenshots (RU) + `pages/layout.json` bboxes | Playwright |
| `brand/logo.svg` | Glint mark | glint/public/favicon.svg |

## Stage 7 — acceptance

- Every shot: stills at entrance / peak / settled (`npx remotion still … --frame=N`) looked at.
- Full render → `out/glint-vertical.mp4`; ffmpeg contact sheet looked at; audio peaks checked (no clipping,
  VO intelligible over BGM); captions in sync (±2 f).
- Independent final review by a clean-context reviewer against this spec + `references/aesthetic-rules.md`
  + `references/final-review.md` before delivery.

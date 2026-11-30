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
  SFX (generated with ffmpeg, no third-party samples): soft UI click, airy whoosh, a soft final chime on the logo's
  focus lock (peaks ≈ −15 dBFS in the mix).
- **Data safety**: all footage is Glint's own UI and synthetic content. No personal data.
- **Truthfulness**: only show features Glint really has.

## Stage 1 — visual direction (design language v2 «Studio instrument», `glint/DESIGN.md`)

The product was redesigned after the first cut (owner: v1 looked "too AI-made, template-like, neon"). The promo
follows the same language as the product (`glint/src/styles/tokens.css`, `src/theme.ts` here):

- **Surfaces**: graphite for app/footage shots — stage `#18181A`, panel `#202023`, line `#34343A`, text
  `#ECECEE` / `#A3A3AA` / `#71717A`; paper for the brand end (S8, S9) — `#F6F6F4`, surface `#FFFFFF`, ink
  `#111111` / `#55565A` / `#8B8C90`, rule `#E3E3DF`.
- **Exactly two functional colors**: REC red `#E5322D` only for recording/live moments (S1 REC dot, S3 record
  button + countdown dot, S9 logo dot); Signal blue (`#4C82FF` on graphite, `#2F6BFF` on light content) only
  for selection/focus (S4 lock-on marks + readout, S6 traces, S7 selection rings). Nothing else is colored.
- **Type**: Onest 400–700 for everything read (headlines 600–700, tracking −0.02…−0.035em); JetBrains Mono
  400/500 for metadata — timecodes, resolutions, scales, labels (uppercase, letter-spacing 0.06–0.08em). Both
  self-hosted with their Cyrillic subset (`public/fonts/`, metadata via `@remotion/google-fonts`).
- **Hard rules** (checked per shot): no gradients in titles/captions/tags/rings, no glows/blooms/halos, no
  sparkles/stars, no italic serif accent, no pill badges/chip rows/icon-chip trust rows, no neon; small radii
  (3–8 px), 1 px hairlines, shadows only on floating layers (cursor, dialog); left-aligned grid on a 72 px
  gutter for type; metadata is always true (e.g. «REC 00:00:02:00 · 1280×800 · без монтажа»,
  «АВТОЗУМ 2.6× · 00:10.9» from `footage/autozoom-notes.json`, «9:16 1080×1920»).
- Motion personality: calm and exact — entrances `Easing.bezier(0.16, 1, 0.3, 1)` (expo-out), main duration
  ~18–24 f, overshoot ≤ 1.02, no squash; holds: logo ≥ 36 f, batch animations rest ≥ 15 f. No grain, no
  vignette.
- Deterministic rendering only (no Math.random / Date.now; seeded noise).
- Safe zones for vertical social: keep important content within x 60–1020, y 180–1560 (TikTok/Reels UI covers
  the bottom ~360 px and the right ~120 px). Captions live at y ≈ 1355–1455 (S2/S5: 1412–1512 to clear the webcam
  bubble; S4: 1190–1290 so the demo's cropped hint chip never sits under them) — always inside the 1560 safe line.

## Stage 2 — feature → shot mapping (cards from the library)

| # | Voice line (RU) | Feature | Shot card(s) (adapted to 9:16) |
|---|---|---|---|
| 1 | «Хватит выкладывать скучные записи экрана.» | hook / problem | `typography/lead-word-zoom-assemble` over the raw, desaturated recording |
| 2 | «Glint превращает обычную запись в видео, которое хочется досмотреть.» | core value | `data/before-after-slider-scrub` raw → Glint result |
| 3 | «Нажимаете «Записать» и просто работаете.» | recording | `camera/crash-zoom-punch` onto the Record button + click ripple → countdown «3» |
| 4 | «Автозум сам находит, где происходит действие, и плавно приближает камеру.» | auto-zoom | real Glint 9:16 export with auto-zoom + `effects/fui-hud-moves` (reticle-lock-on) |
| 5 | «Красивый фон, рамка окна, тень и кружок с веб-камерой в один клик.» | styling | word-synced build-up of real Glint compositor stills (bg → chrome → shadow → webcam), a plain mono tag lands on each spoken word |
| 6 | «Обрезаете лишнее, ускоряете скучные моменты, добавляете подписи.» | editing | `camera/cursor-flyover` over the real editor (timeline) + `ui-entrance/draw-svg-trace` circles on split / 2× / text |
| 7 | «Экспорт в MP4 или GIF до 4K и вертикально, для Reels и TikTok.» | export | export dialog close-up, selection rings + a plain mono format line on the words, then landscape → vertical aspect morph |
| 8 | «Бесплатно, без регистрации, и видео никуда не загружается: всё прямо в браузере.» | trust | `typography/blur-slide` three statements, each lands on its word |
| 9 | «Glint. Записи экрана, которые сияют.» | brand | `outro/logo-shrink-wordmark-lockup`-style lockup; logo + wordmark + tagline, hold ≥ 36 f |

Each card's tuned demo lives in `demos/<category>/<card>/` (some in `demos/_legacy/...`); read the card
(`references/shots/<category>/<card>.md`) and its demo source before adapting; keep its easing/timing ratios.

## Stage 3 — storyboard (frame-accurate @30 fps; voice starts at frame 0)

Shot boundaries lead the voice by ~4–6 frames. Word cue frame = round(word.start × 30).

| # | from–to (f) | Picture | Notes |
|---|---|---|---|
| 1 | 0–96 | Graphite stage. The **raw recording** (`footage/raw-session.mp4`, playing, desaturated, dimmed, no frame — deliberately boring) sits in the upper half with a mono metadata bar under it: «● REC 00:00:02:00 · 1280×800 · без монтажа» (timecode runs with the clip). Plain Onest 700, left-aligned: «Хватит» opens at 1.6× centred (lead word zoom) and settles into its slot, then «скучных» (dull grey) / «записей экрана» assemble word by word on the spoken words. | No captions (the type is the caption). |
| 2 | 96–232 | Full-frame before/after: left = the raw frame (`stills/before-raw.png`), right = Glint result (`stills/after-9x16.png`). The divider is the landing's own slider (2–3 px white line, 1 px ink outline, small white grip with two ink hairlines) — whips across then slow-sweeps (card timing), revealing Glint fully by ~f190. Small mono labels «ДО 1280×800» / «ПОСЛЕ 1080×1920» in the top corners of their layers. End on the full Glint look. | Captions on. |
| 3 | 232–329 | Real v2 recorder page (`pages/recorder-ru.png`, 2x) in a PageCam: start wide, crash-zoom onto the REC-red «Начать запись» button on «Записать» (~f253), neutral periphery dim, cursor click + one thin white ring + soft click SFX, then Glint's v2 countdown overlay (rgba(14,14,16,.97), mono «● ЗАПИСЬ НАЧНЁТСЯ ЧЕРЕЗ», white Onest 700 numerals «3 · 2 · 1», Esc hint, outlined «Отмена») on «просто работаете». | Captions on. |
| 4 | 329–480 | `footage/glint-autozoom-9x16.mp4` (Glint's real v2 export of the RU landing take, «Сланец» bg) plays full-bleed from export frame 126 — the hero camera-monitor demo (invoice «Счёт № 0142») at rest. Thin solid Signal-blue corner marks fly in on «Автозум» and bite onto the invoice's add-line row (input · qty · price · «Добавить», `restTargetsAt5s.addBar` — where both of Glint's zooms land) on «находит»; a mono readout tag (32 px) hangs under the bottom-left mark, over the table rows so the invoice header stays readable, and reports Glint's camera live («АВТОЗУМ 1,0× · 00:00:05:13», RU decimal comma as in Glint's RU timeline). On the hand-off (export f183, the page starts to move) the marks open and fade, the tag detaches to the top-left HUD slot and keeps counting: Glint's 1.4× push (export 199→223) on «действие», then the 2.6× punch onto «4 000,00 · Добавить» (249→267) on «приближает камеру», holding to the cut (its zoom-out starts 2 f before the cut — invisible). No freeze, no glow. | Captions on. |
| 5 | 480–634 | Real Glint v2 compositor stills (1080×1920): `stills/build-0-bare.png` → on «Красивый» the bare recording morphs (scale) into the inset window while calm presets flick behind it (`build-1-flick-studio/slate/clay.png`: Студия → Сланец → Глина) and settle on «Шалфей» on «фон» (`build-1-bg.png`) → «рамка окна» `build-2-chrome.png` → «тень» `build-3-shadow.png` → «кружок с веб-камерой» `build-4-webcam.png`; registered 3–4 f dissolves with a tiny whole-frame pulse; a plain mono tag (solid graphite, 1 px hairline, radius 4) with the real setting (Фон Шалфей · Рамка окна macOS тёмное · Тень 50 % · Веб-камера 24 %) stacks in on the left gutter on each word; on «в один клик» a cursor clicks and the tags collapse into one solid light tag «✓ В ОДИН КЛИК», settled ≥14 f before the cut. | Captions on. |
| 6 | 634–770 | Real v2 editor (`pages/editor-ru.png`, 2x) — PageCam flyover along the timeline: on «Обрезаете» the «Разрезать» (split) tool, on «ускоряете» the «2×» clip badge, on «подписи» the text track block; each focus gets a traced loop in solid Signal blue (draw-svg-trace, steady hand, no gradient/glow). | Captions on. |
| 7 | 770–935 | Export dialog (`pages/export-ru.png`, 2x), hard cut at full opacity, then a PageCam close-up (1.75×) flies to the real controls on the words: MP4 card on «MP4», GIF card on «GIF», pull back to the whole dialog on «до 4K». Signal-blue annotation rings sit ~10 px outside each control (a clear gap, so they never read as the product's own selected state). Truthfulness: Glint has no 4K GIF (GIF hides the resolution row; GIF width ≤ 1080), so the GIF ring is gone before the 4K ring lands, MP4 + 4K are ringed together, the caption chunks are «Экспорт в MP4 | или GIF | до 4K и вертикально» and the plain mono line (top-left, gutter) ends as «MP4 ДО 4K · GIF»; on «вертикально» a Glint frame morphs from 16:9 (`stills/frame-16x9.png`) to 9:16 (`stills/frame-9x16.png`) — the container's shape animates with the content masked inside and the content hard-switches at the midpoint (no double exposure) — with a mono tag «16:9 1920×1080 → 9:16 1080×1920» and plain «Reels · TikTok» labels. | Captions on. |
| 8 | 935–1120 | Paper. A left-aligned spec list: mono label + Onest 700 statement per row, 1 px rules between rows — «ЦЕНА · 0 ₽ / Бесплатно», «АККАУНТ · НЕ НУЖЕН / Без регистрации», «НА СЕРВЕР · 0 МБ / Ничего не загружается» — each landing on its word; on «всё» a thin ink browser-window outline (radius 8) is traced around them, neutral chrome fades in, and «Всё — прямо в браузере» lands underneath. | No captions. |
| 9 | 1120–1275 | Paper. New logo: the viewfinder's four corner brackets close from the frame corners onto the mark (focus lock, lands on «Glint.» ~f1130), the REC-red dot switches on and gives one quiet tally blink, lowercase «glint» (Onest 600) slides in; tagline «Записи экрана, которые сияют.» in plain Onest 600 on its words (left-aligned, «сияют.» in ink); final hold ≥ 36 f; soft chime + whoosh on the lock. | No captions. |

Captions (shots 2–7): Reels-style chunks of 2–4 words from `voiceover.json`, Onest 700, 60 px, #ECECEE on a quiet
opaque graphite backing (#18181A, #111111 on graphite UI shots; radius 6, 1 px hairline, no blur/glow); the current word is marked by a solid light chip
(#ECECEE) with near-black text — the same treatment in every shot, no gradients; quick 6 f fade/rise-in per chunk.
Keep within the safe zone. Never show the bracket tags (already removed from the JSON).
Chip timing: the chip is half on at the cue and full at cue + 1 (the rendered voice is heard at ≈ cue + 1.3). Five
scribe starts that sit late against the audible onset are corrected for the chips only (`ONSET` in
`Captions.tsx`: в 19.95, один 20.07, Обрезаете 21.21, добавляете 24.17, для 29.66 s); `voiceover.json`, which also
drives shots and SFX, is unchanged.

## Stage 4 — assets (`public/`)

| Path | What | Source |
|---|---|---|
| `audio/voiceover.mp3` | VO (40.75 s) | ElevenLabs |
| `audio/bgm-house-vibez.mp3` | BGM | Mixkit (free license) |
| `footage/raw-session.mp4` | raw 1280×800 30 fps recording of the v2 RU landing (16.5 s, frame-exact virtual clock) | Playwright |
| `footage/glint-autozoom-9x16.mp4` | Glint's own 9:16 export of that recording with auto-zoom | Glint exporter |
| `stills/before-raw.png`, `stills/after-9x16.png` | same moment raw vs Glint | Glint compositor |
| `stills/build-0..4-*.png`, `stills/build-1-flick-*.png` | styling build-up (1080×1920) + preset flicks | Glint compositor |
| `stills/frame-16x9.png`, `stills/frame-9x16.png` | aspect morph | Glint compositor |
| `pages/recorder-ru.png`, `pages/recorder-countdown-ru.png`, `pages/editor-ru.png`, `pages/export-ru.png` | 2x UI screenshots (RU) + `pages/layout.json` bboxes | Playwright |
| `brand/logo.svg` | Glint v2 mark (viewfinder + REC dot) | glint/public/favicon.svg |
| `fonts/Onest-*.woff2`, `fonts/JetBrainsMono-*.woff2` | Onest / JetBrains Mono, latin + cyrillic (variable) | Google Fonts |

## Stage 7 — acceptance

- Every shot: stills at entrance / peak / settled (`npx remotion still … --frame=N`) looked at.
- Full render → `out/glint-vertical.mp4`; ffmpeg contact sheet looked at; audio peaks checked (no clipping,
  VO intelligible over BGM); captions in sync (±2 f).
- Independent final review by a clean-context reviewer against this spec + `references/aesthetic-rules.md`
  + `references/final-review.md` before delivery.

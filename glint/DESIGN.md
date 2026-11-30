# Glint design language v2 — «Studio instrument»

## Why we are redesigning

The owner's verdict on v1: *"looks too AI-made, template-like, neon colors"*. Reference of what NOT to do:
`/root/.claude/uploads/ad76afdb-5627-5ccb-919c-d26deb046cf2/497d6fd4-image.jpg`.

v1 was built from the exact clichés that read as machine-generated:
near-black blue-ish background + a yellow→orange→purple "glint" gradient on buttons, text and logo; a gradient
italic serif accent word ("that *shine*."); pill eyebrows with a green dot ("Free · No sign-up · Runs in your
browser"); rows of icon "trust" chips; bento feature grids with glowing mini-visuals; grid-paper hero backgrounds,
blurred glow orbs, glass panels, gradient progress rings, sparkle icons and sparkle logo; vivid mesh backgrounds
(orange-pink-violet, neon magenta/cyan) as the default look of the product's own output.

## The idea

Glint is a **precise instrument for making screen videos** — like a camera body or an editing bay. It should feel
designed by people who make video: calm, exact, honest, quietly confident. Personality comes from **typography,
proportion, real product imagery and the vocabulary of video itself** (timecodes, REC, frame counts, safe-area
crop marks, resolution/fps metadata) — used as *real information*, never as decoration.

## Hard rules (the anti-template checklist — every screen must pass all of them)

1. **No gradients in UI chrome.** No gradient buttons, text, borders, progress bars, rings, logos or backgrounds.
   Solid colors only. (Users' *video backgrounds* may be gradients — they are content, see §6.)
2. **No glow.** No blurred colored orbs, no outer glows, no neon, no "aurora", no bloom, no glass/backdrop blur
   for decoration (a plain frosted header on scroll is OK if subtle and neutral).
3. **No sparkles / stars / magic-wand / ✨ / emoji** anywhere in UI or copy. Auto-zoom is shown with a
   viewfinder/crosshair glyph, not a sparkle.
4. **No pill eyebrows, no "badge rows", no icon-chip trust rows, no bento grids.**
5. **No italic serif accent words, no gradient words.** One type family for UI + one mono for data.
6. **Restraint with color:** neutral palette + exactly two functional colors: **REC red** (recording, live,
   destructive) and **Signal blue** (selection, focus, links). Nothing purple, nothing pink, nothing neon.
7. **Left-aligned, grid-based layouts.** No "everything centered" hero. Max line length ~65ch.
8. **Small radii** (4–8 px), hairline 1 px borders, almost no shadows (only floating layers: menus, dialogs,
   toasts — soft, neutral).
9. **Real imagery over illustration:** show the real Glint editor/output (screenshots, the live compositor), not
   abstract decorative visuals.
10. **Structure is information:** numbers only for real sequences (Record → Edit → Export); timecodes and
    metadata must be true (e.g. "1080 × 1920 · 30 fps", "00:04 → 00:07 auto-zoom").

## Tokens

### Landing / marketing (light — default for the home screen)
| token | value | use |
|---|---|---|
| `--paper` | `#F6F6F4` | page background |
| `--surface` | `#FFFFFF` | cards, media frames |
| `--ink` | `#111111` | text, primary buttons |
| `--ink-2` | `#55565A` | secondary text |
| `--ink-3` | `#8B8C90` | captions, metadata |
| `--rule` | `#E3E3DF` | hairlines, borders |
| `--rec` | `#E5322D` | REC dot, record buttons, destructive |
| `--signal` | `#2F6BFF` | links, focus ring, selection |

### App (editor, recorder, export — neutral graphite dark; pro-tool convention for judging video)
| token | value | use |
|---|---|---|
| `--app-bg` | `#18181A` | app background / stage |
| `--panel` | `#202023` | panels (inspector, timeline, top bar) |
| `--panel-2` | `#28282C` | inputs, raised controls |
| `--panel-3` | `#323237` | hover |
| `--line` | `#34343A` | borders, separators |
| `--text` | `#ECECEE` | primary text |
| `--text-2` | `#A3A3AA` | secondary |
| `--text-3` | `#71717A` | tertiary / disabled |
| `--rec` | `#EF3B36` | record, REC dot, destructive |
| `--signal` | `#4C82FF` | selection, focus, active tab/tool, slider fill |
| timeline clip | `#3A3A40` (+ filmstrip) | video track |
| timeline zoom | `#B98A2E` muted amber (fill at 30–40% alpha + solid 1px edge) | zoom segments |
| timeline text | `#3E8E7E` muted teal (same treatment) | text segments |

Primary action in the app (Export) = **solid `--text` (light) button with dark text** or solid `--signal`
— never a gradient. Record actions = solid `--rec`.

### Type
- **UI & headlines: "Onest"** (Google Fonts; excellent Cyrillic, designed by Russian type designers) —
  weights 400/500/600/700. Headlines 600–700, tracking −0.02em, line-height 1.05–1.1.
- **Data & labels: "JetBrains Mono"** (Google Fonts; Cyrillic) — weights 400/500 — for timecodes, durations,
  resolutions, fps, file sizes, keyboard shortcuts, small uppercase labels (letter-spacing 0.04–0.08em).
- Remove Inter and Instrument Serif everywhere (index.html font link, tokens, kit, compositor font preload — the
  compositor's overlay/watermark/chrome text should also use Onest with a system fallback).
- Scale (landing): 64/56/40/28/20/17/15/13 px; app UI: 13 px base, 12 px secondary, 11 px mono labels.

## Logo
A plain mark, no gradient, no sparkle: a **viewfinder** — four corner brackets (stroke 2 at 32 px) framing a
**solid REC-red dot** — plus the lowercase wordmark **"glint"** in Onest 600. Favicon/app icons: the mark on
`#111` (dark) or `#F6F6F4` (light). Update `public/favicon.svg`, `icon-192/512.png`, the kit `Logo`.

## §6 Video backgrounds (content the user chooses)
Replace the preset palette with **refined, low-saturation** presets (no neon, no pink-violet meshes). Keep
gradients/meshes subtle (soft two-tone or tonal blur), and add solid colors. Suggested set (ids are new; update
i18n names EN+RU and tests): `studio` (default — soft neutral grey #D9D9D6→#C9CACC), `paper` (#F1EFEA), `fog`
(#DCE3EA→#C7D0DA), `sage` (#D5DDD1→#B9C6B4), `dune` (#E8DCCB→#D6C4AA), `clay` (#D9B8A6→#C49A86), `slate`
(#4A5563→#2E3640), `ink` (#1E2128→#111317), `charcoal` (solid #2A2A2D), `forest-deep` (#2F3E35→#1D2621),
`ocean-deep` (#2A3F55→#17222F), `sand-light` (#F3ECE1), `white` (#FFFFFF), `black` (#0E0E10), `stone`
(#BDB8B0→#A39E95), `dusk-muted` (#6E6A80→#4A4659 — the only cool-violet, still muted). Default background for
new projects = `studio`. Default frame: padding 0.08, radius 0.012, shadow 0.35 (softer), chrome 'none'.
Watermark: small mono text "Made with Glint" (no sparkle glyph, no pill gradient) — a quiet dark/light label
that adapts to the background luminance.

## Landing page (home) — structure & copy direction
- Header: wordmark left; links (How it works · Features · FAQ); language switch as plain text "EN / RU"; primary
  button **"● Record"** (black button, red dot) on the right.
- Hero (left-aligned, 7/12 columns text + real media): headline EN **"Record your screen. Glint does the editing."**
  RU **«Запишите экран. Монтаж Glint сделает сам.»**; one plain paragraph; buttons: "● Start recording"
  (black) and "Import a video" (outlined); one line of mono metadata underneath, e.g.
  `FREE · NO SIGN-UP · RUNS LOCALLY · MP4 / GIF / 4K` (plain text, not chips).
  Hero media: the **live compositor demo** (keep the engine) but restyled: calm `studio`/`fog` backgrounds, no
  vivid cycling; framed like a camera monitor — thin border, **corner crop marks**, a mono **timecode bar** under
  it ("REC 00:00:07:14 · auto-zoom 1.8× · 1080p"), red REC dot only while "recording". The fake app inside the
  demo should use neutral colors (no purple primary).
- Section "How it works": three real, numbered steps (01 Record / 02 Glint edits / 03 Export) laid out as a
  horizontal sequence on a hairline timeline, each with a real cropped screenshot (recorder, editor timeline,
  export dialog) — not icons.
- Section "What it does": a plain two-column list (feature name in 600, one sentence, a small real crop),
  separated by hairlines. No bento, no glow visuals.
- "Before / after": a real draggable split slider (raw recording ↔ Glint output) — the most convincing proof.
- Comparison table (Glint vs desktop studio vs cloud recorder) — honest, mono numbers.
- Library ("Your projects") stays first after the hero when projects exist: clean list/grid of real thumbnails,
  mono metadata (duration, resolution, edited time), hairline cards.
- FAQ: plain list with +/− toggles. Footer: two lines of small text.
- Mobile: single column, same rules.

## App screens
- **Editor**: graphite tokens above; top bar 48 px, hairline separators; inspector with plain section headers
  (no icons in every header), controls in neutral panels, slider fill in `--signal`; timeline per the colors
  above, playhead in `--rec` thin line with a small square head + mono timecode; no sparkles (auto-zoom badge
  = crosshair glyph + "Auto"); toasts neutral (panel color, 1px line, no glow).
- **Recorder**: big round REC button (solid red, white dot ring), mono timer `00:00:12`, plain lists of devices;
  countdown numerals in Onest 700 white on dim overlay — no gradient numerals.
- **Export dialog**: plain segmented controls; progress = thin solid bar + mono percent / fps / ETA; done view
  with the result preview and plain buttons; no confetti/sparkle burst.
- Keep all functionality and accessibility; only the visual language changes (plus copy where it was cliché).

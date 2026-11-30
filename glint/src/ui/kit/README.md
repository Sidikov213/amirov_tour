# Glint UI kit

Design-system components for Glint, design language v2 «Studio instrument» (see `DESIGN.md`).
**Import everything from `src/ui/kit`** (the barrel also loads `kit.css`). Tokens live in `src/styles/tokens.css`,
the reset/utilities/keyframes in `src/styles/global.css` (both imported by `src/main.tsx`). Live showcase with every
state, in both scopes: `npx vite` → `http://127.0.0.1:5173/dev/kit/index.html` (`?surface=paper`, `?surface=both`).

```tsx
import { Button, IconButton, Slider, Section, Field, toast } from '../../kit';
```

## Conventions

- **Two color scopes.** Graphite (default, the app) and paper (`data-surface="paper"`, the landing). Every kit
  component is token-driven and renders correctly in both. When a page root (a direct child of `#root`) carries
  `data-surface="paper"`, the whole document follows, including the layers portaled to `<body>` (menus, popovers,
  modals, toasts, tooltips). `data-surface="graphite"` restores the app scope for a dark island inside a paper page.
  The light-theme preference (`data-theme="light"` on `<html>`, `setTheme('light')`) maps the app onto paper too;
  call `initTheme()` once before the first render.
- Style screens with **tokens, never raw values**. DESIGN.md names: paper `--paper --surface --ink --ink-2 --ink-3
  --rule`, app `--app-bg --panel --panel-2 --panel-3 --line --text --text-2 --text-3`, both `--rec` (recording,
  destructive) and `--signal` (focus, selection, "on", links; `--signal-text` for small text, `--signal-soft` tint).
  Timeline: `--track-clip --track-zoom --track-text`. Inside a paper scope the app names resolve to their paper
  counterparts, so a component written against `--panel`/`--line`/`--text` works in both.
- Type: `--font-ui` (Onest) and `--font-mono` (JetBrains Mono, for timecodes, sizes, resolutions, fps, shortcuts and
  small uppercase labels). Landing scale `--fs-display/h1/h2/h3/h4/lead/body/caption` (64/56/40/28/20/17/15/13).
- Radii 4–8 px (`--radius-sm/md/lg`), hairlines (`--border` = `--line`), solid fills. Shadows only on floating layers
  (`--shadow-md/lg/xl`, neutral). No gradients, glows, glass blur, sparkles.
- Legacy v1 names (`--bg`, `--surface-1..4`, `--border*`, `--accent*`, `--gradient-glint*`, `--glint-*`,
  `--shadow-glow*`, `--font-sans`, `--font-serif`) are aliases onto the new palette. Every former gradient token is a
  **solid** color (`--gradient-glint*` → `--signal`); glow shadows are invisible. Don't use them in new code.
- Every component takes `className`; buttons/inputs forward `ref` (React 19 ref-as-prop) and native props.
- Built-in labels (close, dismiss, color picker…) are translated via `t('common.*')`. Content text comes via props.
- Utility classes (global.css): `.visually-hidden`, `.row`, `.col`, `.grow`, `.center`, `.between`, `.gap-4…32`,
  `.tabular` (tabular digits), `.timecode` / `.mono` (mono face), `.label-mono` (= `.eyebrow`: 11 px mono uppercase
  label), `.truncate`, `.text-2`, `.text-3`, `.skeleton` (flat, breathing). `.serif` / `.gradient-text` are
  neutralised legacy classes. Keyframes: `g-fade-in/out`, `g-pop-in/out`, `g-slide-up`, `g-spin`, `g-pulse`,
  `g-blink` (REC tally light), `g-skeleton`.
- Motion respects `prefers-reduced-motion` automatically (durations collapse to ~0).

## Components

| Component | Key props |
|---|---|
| `Button` | `variant` primary (solid ink on paper / solid light on graphite) · secondary (outlined, default) · ghost · danger (solid REC red) · record (solid REC red + white dot) · glass (solid scrim over video), `size` sm·md·lg, `icon`, `iconRight`, `recDot` ("● Record": red dot, white on red variants), `loading`, `fullWidth`, + all `<button>` props |
| `IconButton` | `icon`, `label` (aria-label **and** tooltip), `active` (toggle → aria-pressed + signal tint), `size`, `variant` ghost·secondary·glass·primary·danger·record (round, solid red), `shortcut` ("Mod+Z", shown in tooltip), `tooltip` (node or `false`), `tooltipSide`, `dot` |
| `Tooltip` | wraps one element; `content`, `side`, `align`, `delay` (400), `shortcut`, `disabled`, `describeChild` |
| `Slider` | `label`, `value`, `min` (0), `max` (100), `step`, `onChange(v)` live, `onCommit?(v)` on release (use for undo), `format?(v)`, `defaultValue` (double-click resets), `layout` stacked·inline, `showValue`. Clicking the value lets users type an exact number. |
| `Switch` | `checked`, `onChange(checked)`, `label?`, `description?`, `size` sm·md. Without label pass `aria-label`. |
| `Segmented<T>` | `options [{value, label?, icon?, title?, disabled?}]`, `value`, `onChange`, `size` sm·md, `fullWidth`, `aria-label`. Icon-only options need `title`. |
| `Select<T>` | `options [{value, label, disabled?, group?}]`, `value`, `onChange`, `size`, `fullWidth`, `icon`. Native popup. |
| `ColorInput` | `value` (#hex, #hexaa, rgba()), `onChange`, `onCommit?`, `swatches?`, `compact`, `size`. Keeps the input format and alpha. |
| `NumberInput` | `value`, `onChange`, `onCommit?`, `min`, `max`, `step`, `precision`, `suffix` ("px"), `prefix` (drag to scrub), `size`, `fullWidth`. ↑/↓ step, Shift ×10, Alt ×0.1. |
| `TextInput` | `size`, `icon`, `suffix`, `invalid`, `fullWidth`, `onValueChange(str)`, + `<input>` props (`className` → wrapper, `inputClassName` → input). |
| `TextArea` | `invalid`, `autoGrow` (default true), `onValueChange`, + `<textarea>` props. |
| `Section` | collapsible inspector section: `title`, `icon`, `defaultOpen` (true) or `open`/`onOpenChange`, `actions` (right slot, e.g. Switch/reset), `collapsible` |
| `Field` | label + control row: `label`, `htmlFor`, `hint`, `layout` row·column, `trailing`. Label column width: `--g-field-label-w` (92px). |
| `Tabs<T>` / `TabPanel` | `items [{value, label, icon?, badge?, disabled?}]`, `value`, `onChange`, `variant` line·pill, `size`, `fullWidth`, `idPrefix` (wires `TabPanel idPrefix value active`) |
| `Modal` | `open`, `onClose`, `title`, `description`, `footer`, `size` sm·md·lg, `closeOnBackdrop`, `closeOnEscape`, `hideCloseButton`, `initialFocusRef`. Put `data-autofocus` on the field to focus. |
| `Menu` | `trigger` (element), `items` (`{label, icon?, shortcut?, description?, danger?, disabled?, checked?, keepOpen?, onSelect}` · `{type:'separator'}` · `{type:'label', label}`), `side`, `align`, `open`/`onOpenChange` |
| `Popover` | `trigger` **or** `anchorRef` + `open`/`onOpenChange`; `side`, `align`, `offset`, `matchWidth`, `flush`, `autoFocus`; children may be `(close) => node` |
| `toast()` / `ToastHost` | `toast(msg, {kind, description, action:{label,onClick}, duration, id})`, `toast.success/error/warning/info`, `toast.dismiss(id?)`. Same `id` updates in place. `ToastHost` is mounted once in `App`. |
| `Progress` | thin solid bar (`--progress-fill`); `value` 0..1 (null → indeterminate), `size` xs·sm·md, `label` (aria), `showValue` (mono %) |
| `Spinner` | `size` sm·md·lg·px, `tone` accent (neutral `--text-2`) · current, `label` (announces) |
| `Kbd` | `shortcut="Mod+Shift+Z"` (⌘⇧Z on Mac, Ctrl Shift Z elsewhere) or children; `size`, `plain` (text only) |
| `Badge` | small mono tag; `tone` neutral·glint (emphasized neutral)·accent·info·success·warning·danger·rec (REC: neutral label, red dot), `size`, `icon`, `dot`, `pulse` (tally blink) |
| `EmptyState` | `icon`, `title`, `description`, `action`, `size` |
| `Logo` | viewfinder brackets + REC dot (+ lowercase "glint" with `wordmark`); `size` (28), `animated` (dot blinks). Brackets/wordmark use `currentColor` (`--text`). Same mark as `public/favicon.svg` |
| `Dropzone` | `onFiles(files)`, `accept`, `multiple`, `clickable`, `global` (whole window + overlay), `onReject?`, children or `({dragging, open}) => node`. A local zone wins over a global one. |
| `ThemeToggle` | IconButton props minus icon/label |
| `LanguageSwitch` | `className`, `size` sm·md, `variant` segmented (default) · text (plain mono "EN / RU" radiogroup for the landing header) — bound to the app locale |
| `radioGroupKeyDown` / `rovingTabIndex(checked, i, anyChecked)` | Arrow/Home/End keys + roving tab stop for hand-built `role="radiogroup"` grids (selection follows focus via the option's onClick) |
| `Card`, `Divider` | `Card elevation flat·raised padding none·sm·md·lg interactive`; `Divider vertical` |

Helpers: `cx(...)`, `shortcutKeys()`, `isApplePlatform()`, `formatNumber()`, `parseColor()`, `formatColor()`,
`useTheme()`, `openLayerCount()` (skip editor-level Escape handling while a menu/modal is open — the kit already
stops Escape from propagating when it closes a layer).

## Behaviour notes

- Floating layers (Menu, Popover, Modal) share one global stack: Escape / outside press only dismiss the topmost.
- Menus/popovers are portaled to `<body>` and positioned with `position: fixed`; they flip and shift to stay on screen.
- Tooltips: 400 ms hover delay, instant on keyboard focus and when moving between neighbouring tooltips.
- Slider/NumberInput fire `onChange` continuously and `onCommit` once at the end — push undo history on commit.

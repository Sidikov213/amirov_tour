# Glint UI kit

Design-system components for Glint. **Import everything from `src/ui/kit`** (the barrel also loads `kit.css`).
Tokens live in `src/styles/tokens.css`, the reset/utilities/keyframes in `src/styles/global.css` (both imported by
`src/main.tsx`). Live showcase with every state: `npx vite` → `http://127.0.0.1:5173/dev/kit/index.html`.

```tsx
import { Button, IconButton, Slider, Section, Field, toast } from '../../kit';
```

## Conventions

- Dark theme by default; light theme = `data-theme="light"` on `<html>` (`setTheme('light')`, `<ThemeToggle/>`).
  Call `initTheme()` once before the first render so a stored preference applies without a flash.
- Style screens with **tokens, never raw values**: `var(--surface-1)`, `var(--text-2)`, `var(--space-12)`,
  `var(--radius-lg)`, `var(--shadow-lg)`, `var(--dur-base) var(--ease-out)`, `var(--z-popover)`…
  Surfaces stack `--bg` → `--surface-1` (panels) → `--surface-2` (cards) → `--surface-3` (raised).
- The glint gradient (`--gradient-glint`, `--gradient-glint-h`) is for primary CTAs, active states, progress and the
  logo only. Single-color accent: `--accent`, `--accent-text`, `--accent-soft`.
- Every component takes `className`; buttons/inputs forward `ref` (React 19 ref-as-prop) and native props.
- Built-in labels (close, dismiss, color picker…) are translated via `t('common.*')`. Content text comes via props.
- Utility classes (global.css): `.visually-hidden`, `.row`, `.col`, `.grow`, `.center`, `.between`, `.gap-4…32`,
  `.tabular` / `.timecode` (tabular digits), `.truncate`, `.text-2`, `.text-3`, `.serif`, `.gradient-text`,
  `.eyebrow`, `.skeleton`. Keyframes: `g-fade-in/out`, `g-pop-in/out`, `g-slide-up`, `g-shimmer`, `g-spin`, `g-pulse`.
- Motion respects `prefers-reduced-motion` automatically (durations collapse to ~0).

## Components

| Component | Key props |
|---|---|
| `Button` | `variant` primary·secondary·ghost·danger·glass (default secondary), `size` sm·md·lg, `icon`, `iconRight`, `loading`, `fullWidth`, + all `<button>` props |
| `IconButton` | `icon`, `label` (aria-label **and** tooltip), `active` (toggle → aria-pressed + accent), `size`, `variant` ghost·secondary·glass·primary·danger, `shortcut` ("Mod+Z", shown in tooltip), `tooltip` (node or `false`), `tooltipSide`, `dot` |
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
| `Progress` | `value` 0..1 (null → indeterminate), `size` xs·sm·md, `label` (aria), `showValue` |
| `Spinner` | `size` sm·md·lg·px, `tone` accent·current, `label` (announces) |
| `Kbd` | `shortcut="Mod+Shift+Z"` (⌘⇧Z on Mac, Ctrl Shift Z elsewhere) or children; `size`, `plain` (text only) |
| `Badge` | `tone` neutral·accent·glint·success·warning·danger·info, `size`, `icon`, `dot`, `pulse` |
| `EmptyState` | `icon`, `title`, `description`, `action`, `size` |
| `Logo` | `size` (28), `wordmark`, `animated` |
| `Dropzone` | `onFiles(files)`, `accept`, `multiple`, `clickable`, `global` (whole window + overlay), `onReject?`, children or `({dragging, open}) => node`. A local zone wins over a global one. |
| `ThemeToggle` | IconButton props minus icon/label |
| `LanguageSwitch` | `className`, `size` sm·md — EN/RU Segmented bound to the app locale |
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

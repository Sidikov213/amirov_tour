/**
 * Dev showcase for the Glint UI kit: every component in every state, in both color scopes
 * (graphite app scope and the light paper landing scope). Not shipped.
 *
 *   /dev/kit/index.html                  graphite (app)
 *   /dev/kit/index.html?surface=paper    paper (landing)
 *   /dev/kit/index.html?surface=both     graphite and paper one after the other
 */
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AppWindow,
  Copy,
  Crosshair,
  Download,
  Ellipsis,
  Film,
  Image as ImageIcon,
  MonitorPlay,
  MousePointer2,
  Palette,
  Pause,
  Pencil,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Scissors,
  Search,
  Settings2,
  Trash2,
  Type,
  Undo2,
  Upload,
  ZoomIn,
} from 'lucide-react';
import '../../src/styles/tokens.css';
import '../../src/styles/global.css';
import './showcase.css';
import {
  Badge,
  Button,
  Card,
  ColorInput,
  Divider,
  Dropzone,
  EmptyState,
  Field,
  IconButton,
  initTheme,
  Kbd,
  LanguageSwitch,
  Logo,
  Menu,
  Modal,
  NumberInput,
  Popover,
  Progress,
  Section,
  Segmented,
  Select,
  Slider,
  Spinner,
  Switch,
  TabPanel,
  Tabs,
  TextArea,
  TextInput,
  toast,
  ToastHost,
  Tooltip,
} from '../../src/ui/kit';

initTheme();

type Surface = 'graphite' | 'paper';
type View = Surface | 'both';

const SWATCHES = ['#111111', '#ffffff', '#d9d9d6', '#dce3ea', '#d5ddd1', '#e8dccb', '#4a5563', '#2f6bff', 'rgba(17,17,17,0.5)'];

const APP_TOKENS = ['app-bg', 'panel', 'panel-2', 'panel-3', 'line', 'text', 'text-2', 'text-3', 'rec', 'signal'];
const PAPER_TOKENS = ['paper', 'surface', 'ink', 'ink-2', 'ink-3', 'rule', 'rec', 'signal'];

function readView(): View {
  const v = new URLSearchParams(location.search).get('surface');
  return v === 'paper' || v === 'both' ? v : 'graphite';
}

/* ------------------------------------------------------------------ */

function Palette2({ surface }: { surface: Surface }) {
  const names = surface === 'paper' ? PAPER_TOKENS : APP_TOKENS;
  return (
    <div className="sc-palette" data-surface={surface}>
      <div className="sc-palette__head">
        <Logo size={24} wordmark />
        <span className="label-mono">{surface === 'paper' ? 'Paper · landing' : 'Graphite · app'}</span>
      </div>
      <div className="sc-swatches">
        {names.map((n) => (
          <div key={n} className="sc-swatch">
            <i style={{ background: `var(--${n})` }} />
            <span className="mono">--{n}</span>
          </div>
        ))}
      </div>
      <div className="sc-row">
        <Button variant="primary" recDot>
          Record
        </Button>
        <Button variant="secondary">Import a video</Button>
        <Button variant="record">REC</Button>
        <Switch checked onChange={() => {}} aria-label="On" />
        <Badge tone="rec" dot pulse>
          REC 00:00:12
        </Badge>
      </div>
    </div>
  );
}

function Brand() {
  return (
    <div className="sc-card sc-card--wide">
      <h2 className="label-mono">Brand · tokens · type</h2>
      <div className="sc-brand">
        <div className="sc-stack">
          <div className="sc-row" style={{ gap: 28, alignItems: 'center' }}>
            <Logo size={44} wordmark />
            <Logo size={28} wordmark />
            <Logo size={28} />
            <Logo size={20} animated title="Glint (recording)" />
            <img src="/favicon.svg" width={32} height={32} alt="" />
            <img src="/icon-192.png" width={48} height={48} alt="" />
          </div>
          <div className="sc-type">
            <p className="sc-type__display">Record your screen. Glint does the editing.</p>
            <p className="sc-type__display sc-type__display--ru" lang="ru">
              Запишите экран. Монтаж Glint сделает сам.
            </p>
            <p className="sc-type__body">
              Onest 400–700 for UI and headlines; JetBrains Mono for timecodes, sizes and labels. One family, one mono.
            </p>
            <p className="label-mono">Free · no sign-up · runs locally · MP4 / GIF / 4K</p>
            <p className="mono sc-type__meta">REC 00:00:07:14 · auto-zoom 1.8× · 1080 × 1920 · 30 fps · 12.4 MB</p>
          </div>
          <div className="sc-row sc-tracks">
            <span style={{ background: 'var(--track-clip)' }}>clip</span>
            <span className="sc-tracks__seg" style={{ ['--c' as string]: 'var(--track-zoom)' }}>
              zoom 1.8×
            </span>
            <span className="sc-tracks__seg" style={{ ['--c' as string]: 'var(--track-text)' }}>
              text
            </span>
          </div>
        </div>
        <div className="sc-stack">
          <Palette2 surface="graphite" />
          <Palette2 surface="paper" />
        </div>
      </div>
    </div>
  );
}

function Buttons() {
  const [loading, setLoading] = useState(false);
  return (
    <div className="sc-card sc-card--wide">
      <h2 className="label-mono">Buttons</h2>
      <div className="sc-stack">
        <div className="sc-row">
          <Button variant="primary" recDot>
            Start recording
          </Button>
          <Button variant="secondary" icon={<Upload />}>
            Import a video
          </Button>
          <Button variant="ghost">Cancel</Button>
          <Button variant="danger" icon={<Trash2 />}>
            Delete
          </Button>
          <Button variant="record">Record</Button>
          <Button variant="primary" iconRight={<Download />}>
            Export MP4
          </Button>
          <Button
            variant="primary"
            loading={loading}
            onClick={() => {
              setLoading(true);
              setTimeout(() => setLoading(false), 1800);
            }}
          >
            Click to load
          </Button>
          <Button variant="secondary" loading>
            Saving
          </Button>
          <Button variant="primary" disabled>
            Disabled
          </Button>
          <Button variant="secondary" disabled>
            Disabled
          </Button>
        </div>
        <div className="sc-row">
          <Button size="sm" variant="primary">
            Small
          </Button>
          <Button size="sm" variant="secondary" icon={<Plus />}>
            Add zoom
          </Button>
          <Button size="sm" variant="ghost" icon={<Scissors />}>
            Split
          </Button>
          <Button size="sm" variant="record">
            REC
          </Button>
          <Divider vertical />
          <Button size="lg" variant="primary" recDot>
            Start recording
          </Button>
          <Button size="lg" variant="secondary">
            Import a video
          </Button>
          <Button size="lg" variant="record">
            Start recording
          </Button>
        </div>
        <div className="sc-stage">
          <span className="sc-stage__meta mono">1920 × 1080 · 30 fps · 00:00:04:12</span>
          <div className="sc-stage__toolbar">
            <IconButton variant="glass" icon={<Play />} label="Play" shortcut="Space" />
            <IconButton variant="glass" icon={<ZoomIn />} label="Add zoom" shortcut="Z" />
            <Button variant="glass" icon={<Crosshair />}>
              Auto-zoom
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function IconButtons() {
  const [cursor, setCursor] = useState(true);
  const [playing, setPlaying] = useState(false);
  return (
    <div className="sc-card">
      <h2 className="label-mono">Icon buttons · tooltips</h2>
      <div className="sc-stack">
        <div className="sc-row">
          <IconButton icon={<Undo2 />} label="Undo" shortcut="Mod+Z" />
          <IconButton icon={<Redo2 />} label="Redo" shortcut="Mod+Shift+Z" />
          <IconButton
            icon={playing ? <Pause /> : <Play />}
            label={playing ? 'Pause' : 'Play'}
            shortcut="Space"
            onClick={() => setPlaying(!playing)}
          />
          <IconButton icon={<MousePointer2 />} label="Show cursor" active={cursor} onClick={() => setCursor(!cursor)} />
          <IconButton icon={<Settings2 />} label="Settings" variant="secondary" dot />
          <IconButton icon={<Trash2 />} label="Delete clip" variant="danger" />
          <IconButton icon={<Plus />} label="New project" variant="primary" />
          <IconButton icon={<span className="sc-recdot" />} label="Record" variant="record" />
          <IconButton icon={<Copy />} label="Disabled" disabled />
        </div>
        <div className="sc-row">
          <IconButton size="sm" icon={<Scissors />} label="Split (sm)" />
          <IconButton size="md" icon={<Scissors />} label="Split (md)" />
          <IconButton size="lg" icon={<Scissors />} label="Split (lg)" variant="secondary" />
          <Tooltip content="Tooltips work on any element and on keyboard focus" side="bottom">
            <Badge tone="neutral" tabIndex={0}>
              Hover me
            </Badge>
          </Tooltip>
          <Tooltip content="Right side" side="right">
            <Button size="sm">Right tooltip</Button>
          </Tooltip>
        </div>
      </div>
    </div>
  );
}

function Feedback() {
  const [p, setP] = useState(0.62);
  return (
    <div className="sc-card">
      <h2 className="label-mono">Feedback</h2>
      <div className="sc-stack">
        <Progress value={p} showValue label="Exporting" />
        <Progress value={null} label="Analyzing" />
        <Progress value={1} size="md" showValue label="Done" />
        <Progress value={0.3} size="xs" label="Thin" />
        <div className="sc-row">
          <Spinner size="sm" />
          <Spinner />
          <Spinner size="lg" label="Loading" />
          <Button size="sm" variant="ghost" onClick={() => setP(Math.random())}>
            Randomize
          </Button>
        </div>
        <div className="sc-row">
          <Badge>Draft</Badge>
          <Badge tone="glint">New</Badge>
          <Badge tone="accent" icon={<Crosshair />}>
            Auto
          </Badge>
          <Badge tone="success" dot>
            Saved
          </Badge>
          <Badge tone="warning">Large file</Badge>
          <Badge tone="danger">Failed</Badge>
          <Badge tone="rec" dot pulse>
            REC
          </Badge>
          <Badge tone="info" size="sm">
            1080p
          </Badge>
        </div>
        <div className="sc-row">
          <Kbd shortcut="Mod+K" />
          <Kbd shortcut="Shift+?" />
          <Kbd shortcut="Space" />
          <Kbd>Esc</Kbd>
          <span className="timecode" style={{ color: 'var(--text-2)', fontSize: 12 }}>
            00:12.48 / 01:03.00
          </span>
        </div>
      </div>
    </div>
  );
}

function Controls() {
  const [zoom, setZoom] = useState(1.8);
  const [radius, setRadius] = useState(8);
  const [blur, setBlur] = useState(0.4);
  const [on, setOn] = useState(true);
  const [off, setOff] = useState(false);
  const [aspect, setAspect] = useState<'16:9' | '9:16' | '1:1' | '4:3'>('16:9');
  const [kind, setKind] = useState<'type' | 'img' | 'film'>('img');
  const [fps, setFps] = useState<number>(30);
  const [fmt, setFmt] = useState('mp4');
  const [color, setColor] = useState('#2F6BFF');
  const [rgba, setRgba] = useState('rgba(17, 17, 17, 0.5)');
  const [num, setNum] = useState(24);
  const [text, setText] = useState('');
  return (
    <div className="sc-card sc-card--wide">
      <h2 className="label-mono">Controls</h2>
      <div className="sc-grid">
        <div className="sc-stack">
          <Slider label="Zoom level" value={zoom} min={1} max={4} step={0.1} onChange={setZoom} format={(v) => `${v.toFixed(1)}×`} defaultValue={1.8} />
          <Slider label="Corner radius" value={radius} min={0} max={48} step={1} onChange={setRadius} format={(v) => `${v}px`} />
          <Slider label="Blur" value={blur} min={0} max={1} step={0.01} onChange={setBlur} format={(v) => `${Math.round(v * 100)}%`} layout="inline" />
          <Slider label="Disabled" value={0.3} min={0} max={1} onChange={() => {}} disabled />
          <Switch checked={on} onChange={setOn} label="Show cursor" description="Highlights clicks with a ring" />
          <Switch checked={off} onChange={setOff} label="Motion blur" />
          <div className="sc-row">
            <Switch checked={on} onChange={setOn} aria-label="Bare switch" />
            <Switch checked={off} onChange={setOff} size="sm" aria-label="Small switch" />
            <Switch checked onChange={() => {}} disabled aria-label="Disabled" />
            <LanguageSwitch />
            <LanguageSwitch variant="text" />
          </div>
        </div>
        <div className="sc-stack">
          <Segmented
            aria-label="Aspect ratio"
            value={aspect}
            onChange={setAspect}
            options={[
              { value: '16:9', label: '16:9' },
              { value: '9:16', label: '9:16' },
              { value: '1:1', label: '1:1' },
              { value: '4:3', label: '4:3' },
            ]}
          />
          <div className="sc-row">
            <Segmented
              aria-label="Kind"
              size="sm"
              value={kind}
              onChange={setKind}
              options={[
                { value: 'type', icon: <Type />, title: 'Text' },
                { value: 'img', icon: <ImageIcon />, title: 'Image' },
                { value: 'film', icon: <Film />, title: 'Video' },
              ]}
            />
            <Segmented
              aria-label="FPS"
              size="sm"
              value={fps}
              onChange={setFps}
              options={[
                { value: 24, label: '24' },
                { value: 30, label: '30' },
                { value: 60, label: '60 fps' },
              ]}
            />
          </div>
          <div className="sc-row">
            <Select
              aria-label="Format"
              value={fmt}
              onChange={setFmt}
              options={[
                { value: 'mp4', label: 'MP4 (H.264)', group: 'Video' },
                { value: 'webm', label: 'WebM (VP9)', group: 'Video' },
                { value: 'gif', label: 'GIF', group: 'Animated' },
              ]}
            />
            <Select aria-label="Quality" size="sm" icon={<Film />} value="high" onChange={() => {}} options={[{ value: 'high', label: 'High' }, { value: 'low', label: 'Low' }]} />
          </div>
          <ColorInput value={color} onChange={setColor} swatches={SWATCHES} aria-label="Accent color" />
          <div className="sc-row">
            <ColorInput value={rgba} onChange={setRgba} aria-label="Shadow color" />
            <ColorInput value={color} onChange={setColor} compact size="sm" aria-label="Compact" />
          </div>
          <div className="sc-row">
            <TextInput placeholder="Search projects" icon={<Search />} suffix={<Kbd shortcut="Mod+K" size="sm" />} value={text} onValueChange={setText} />
            <NumberInput value={num} onChange={setNum} min={0} max={200} suffix="px" prefix="R" aria-label="Radius" />
          </div>
          <div className="sc-row">
            <TextInput size="sm" placeholder="Small" />
            <TextInput placeholder="Invalid" invalid defaultValue="nope" />
            <TextInput size="lg" placeholder="Large input" />
          </div>
          <TextArea placeholder="Callout text…" defaultValue={'Click “Export” to\nsave your video'} />
        </div>
      </div>
    </div>
  );
}

function Inspector({ idPrefix }: { idPrefix: string }) {
  const [tab, setTab] = useState<'style' | 'zoom' | 'export'>('style');
  const [pad, setPad] = useState(8);
  const [shadow, setShadow] = useState(0.35);
  const [bg, setBg] = useState('#D9D9D6');
  const [cam, setCam] = useState(true);
  const [shape, setShape] = useState<'circle' | 'rounded'>('circle');
  const [size, setSize] = useState(22);
  return (
    <div className="sc-card sc-card--wide">
      <h2 className="label-mono">Inspector composition · Section · Field · Tabs</h2>
      <div className="sc-row" style={{ alignItems: 'flex-start', gap: 24 }}>
        <div className="sc-inspector">
          <div style={{ padding: '10px 12px 4px' }}>
            <Tabs
              idPrefix={idPrefix}
              aria-label="Inspector"
              variant="pill"
              fullWidth
              size="sm"
              value={tab}
              onChange={setTab}
              items={[
                { value: 'style', label: 'Style' },
                { value: 'zoom', label: 'Zoom' },
                { value: 'export', label: 'Export' },
              ]}
            />
          </div>
          <TabPanel idPrefix={idPrefix} value={tab} active>
            <Section title="Background" actions={<IconButton size="sm" icon={<RotateCcw />} label="Reset background" />}>
              <ColorInput value={bg} onChange={setBg} swatches={SWATCHES.slice(2, 8)} aria-label="Background" />
              <Slider label="Padding" value={pad} min={0} max={30} step={1} onChange={setPad} format={(v) => `${v}%`} />
              <Slider label="Shadow" value={shadow} min={0} max={1} step={0.01} onChange={setShadow} format={(v) => `${Math.round(v * 100)}%`} />
            </Section>
            <Section title="Webcam" actions={<Switch size="sm" checked={cam} onChange={setCam} aria-label="Webcam enabled" />}>
              <Field label="Shape">
                <Segmented
                  fullWidth
                  size="sm"
                  aria-label="Shape"
                  value={shape}
                  onChange={setShape}
                  options={[
                    { value: 'circle', label: 'Circle' },
                    { value: 'rounded', label: 'Rounded' },
                  ]}
                />
              </Field>
              <Field label="Size" htmlFor={`${idPrefix}-cam-size`}>
                <NumberInput id={`${idPrefix}-cam-size`} value={size} onChange={setSize} min={5} max={50} suffix="%" fullWidth size="sm" />
              </Field>
              <Field label="Position" hint="Snaps to the safe area">
                <Select size="sm" fullWidth aria-label="Position" value="br" onChange={() => {}} options={[{ value: 'br', label: 'Bottom right' }, { value: 'bl', label: 'Bottom left' }]} />
              </Field>
            </Section>
            <Section title="Cursor" icon={<MousePointer2 />} defaultOpen={false}>
              <Slider label="Size" value={1} min={0.5} max={3} step={0.1} onChange={() => {}} />
            </Section>
          </TabPanel>
        </div>
        <div className="sc-stack" style={{ flex: 1, minWidth: 280 }}>
          <Tabs
            aria-label="Library"
            value="all"
            onChange={() => {}}
            items={[
              { value: 'all', label: 'All projects', badge: <Badge size="sm">12</Badge> },
              { value: 'rec', label: 'Recordings', icon: <MonitorPlay /> },
              { value: 'shots', label: 'Screenshots', icon: <ImageIcon /> },
              { value: 'off', label: 'Disabled', disabled: true },
            ]}
          />
          <Card elevation="raised" padding="none">
            <EmptyState
              icon={<Film />}
              title="No recordings yet"
              description="Record your screen or drop a video here. Everything stays on your device."
              action={
                <>
                  <Button variant="primary" recDot>
                    Record screen
                  </Button>
                  <Button variant="secondary" icon={<Upload />}>
                    Import
                  </Button>
                </>
              }
            />
          </Card>
          <Dropzone onFiles={(f) => toast.success(`${f.length} file(s) received`, { description: f.map((x) => x.name).join(', ') })} accept="video/*,image/*" clickable aria-label="Import media">
            {({ dragging }) => (
              <div className="sc-drop">
                <Upload size={18} />
                {dragging ? 'Drop to import' : 'Drop a video or screenshot, or click to browse'}
              </div>
            )}
          </Dropzone>
        </div>
      </div>
    </div>
  );
}

function Overlays() {
  const [modal, setModal] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [checked, setChecked] = useState(true);
  return (
    <div className="sc-card sc-card--wide">
      <h2 className="label-mono">Menus · popovers · modals · toasts</h2>
      <div className="sc-row">
        <Menu
          aria-label="Project actions"
          trigger={<Button variant="secondary" icon={<Ellipsis />}>Project menu</Button>}
          items={[
            { type: 'label', label: 'Project' },
            { label: 'Rename', icon: <Pencil />, shortcut: 'F2', onSelect: () => toast('Rename') },
            { label: 'Duplicate', icon: <Copy />, shortcut: 'Mod+D', onSelect: () => toast.success('Duplicated') },
            { label: 'Export…', icon: <Download />, description: 'MP4, WebM or GIF', onSelect: () => setModal(true) },
            { label: 'Show cursor', checked, keepOpen: true, onSelect: () => setChecked((c) => !c) },
            { label: 'Disabled item', icon: <AppWindow />, disabled: true, onSelect: () => {} },
            { type: 'separator' },
            { label: 'Delete', icon: <Trash2 />, danger: true, shortcut: 'Backspace', onSelect: () => setConfirm(true) },
          ]}
        />
        <Menu
          trigger={<IconButton icon={<Ellipsis />} label="More actions" variant="secondary" />}
          align="end"
          items={[
            { label: 'Copy link', icon: <Copy />, onSelect: () => toast('Link copied') },
            { label: 'Settings', icon: <Settings2 />, onSelect: () => {} },
          ]}
        />
        <Popover trigger={<Button variant="secondary" icon={<Palette />}>Popover</Button>} aria-label="Quick color">
          {(close) => (
            <div className="sc-stack" style={{ width: 240, gap: 12 }}>
              <div style={{ fontWeight: 600, fontSize: 13 }}>Background</div>
              <ColorInput value="#DCE3EA" onChange={() => {}} swatches={SWATCHES} />
              <Button size="sm" variant="primary" onClick={close}>
                Done
              </Button>
            </div>
          )}
        </Popover>
        <Button variant="secondary" onClick={() => setModal(true)}>
          Open modal
        </Button>
        <Button variant="danger" onClick={() => setConfirm(true)}>
          Confirm dialog
        </Button>
        <Divider vertical />
        <Button size="sm" variant="secondary" onClick={() => toast('Project saved to this device')}>
          Info toast
        </Button>
        <Button size="sm" variant="secondary" onClick={() => toast.success('Exported glint-demo.mp4', { description: '1920 × 1080 · 12.4 MB · 0:42' })}>
          Success
        </Button>
        <Button size="sm" variant="secondary" onClick={() => toast.warning('Microphone is muted')}>
          Warning
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() =>
            toast.error('Export failed', {
              description: 'The encoder ran out of memory. Try a lower resolution.',
              action: { label: 'Retry', onClick: () => toast('Retrying…') },
            })
          }
        >
          Error
        </Button>
        <Button size="sm" variant="secondary" onClick={() => toast('Clip deleted', { action: { label: 'Undo', onClick: () => toast.success('Restored') } })}>
          With action
        </Button>
      </div>

      <Modal
        open={modal}
        onClose={() => setModal(false)}
        title="Export video"
        description="Rendered locally with WebCodecs — nothing is uploaded."
        footer={
          <>
            <Button variant="ghost" onClick={() => setModal(false)}>
              Cancel
            </Button>
            <Button variant="primary" icon={<Download />} onClick={() => setModal(false)}>
              Export
            </Button>
          </>
        }
      >
        <div className="sc-stack" style={{ gap: 14 }}>
          <Field label="Format">
            <Segmented fullWidth aria-label="Format" value="mp4" onChange={() => {}} options={[{ value: 'mp4', label: 'MP4' }, { value: 'webm', label: 'WebM' }, { value: 'gif', label: 'GIF' }]} />
          </Field>
          <Field label="Resolution">
            <Select fullWidth aria-label="Resolution" value="1080" onChange={() => {}} options={[{ value: '1080', label: '1080p · 1920 × 1080' }, { value: '720', label: '720p · 1280 × 720' }, { value: '2160', label: '4K · 3840 × 2160' }]} />
          </Field>
          <Field label="Name" htmlFor="exp-name">
            <TextInput id="exp-name" fullWidth defaultValue="glint-demo" suffix=".mp4" data-autofocus />
          </Field>
          <Progress value={0.42} showValue label="Exporting" />
          <p className="mono" style={{ fontSize: 11, color: 'var(--text-2)' }}>
            142 / 338 frames · 61 fps · ETA 00:03
          </p>
        </div>
      </Modal>

      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        size="sm"
        title="Delete this project?"
        description="“Product demo” and its recordings will be removed from this device. This can’t be undone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              icon={<Trash2 />}
              onClick={() => {
                setConfirm(false);
                toast('Project deleted', { action: { label: 'Undo', onClick: () => {} } });
              }}
            >
              Delete
            </Button>
          </>
        }
      />
    </div>
  );
}

function Components({ surface, idPrefix }: { surface: Surface; idPrefix: string }) {
  return (
    <section className="sc-scope" data-surface={surface} aria-label={surface}>
      <div className="sc">
        <p className="label-mono sc-scope__label">{surface === 'paper' ? 'data-surface="paper" · landing' : 'graphite · app (default)'}</p>
        <div className="sc-grid">
          <Buttons />
          <IconButtons />
          <Feedback />
          <Controls />
          <Inspector idPrefix={idPrefix} />
          <Overlays />
        </div>
      </div>
    </section>
  );
}

function App() {
  const view = readView();
  const go = (v: View) => {
    const url = new URL(location.href);
    url.searchParams.set('surface', v);
    location.href = url.toString();
  };
  // The page chrome follows the first scope shown.
  const top: Surface = view === 'paper' ? 'paper' : 'graphite';
  return (
    <>
      <header className="sc-top" data-surface={top}>
        <Logo size={22} wordmark />
        <span className="label-mono">UI kit · v2</span>
        <span className="grow" />
        <Segmented<View>
          size="sm"
          aria-label="Surface"
          value={view}
          onChange={go}
          options={[
            { value: 'graphite', label: 'Graphite' },
            { value: 'paper', label: 'Paper' },
            { value: 'both', label: 'Both' },
          ]}
        />
        <LanguageSwitch variant="text" />
      </header>
      <div data-surface={top}>
        <div className="sc sc-intro">
          <h1>Glint UI kit</h1>
          <p>
            A studio instrument, not a landing-page template: one type family plus one mono, hairlines, small radii, solid
            fills. Two functional colors — REC red and signal blue.
          </p>
        </div>
        <div className="sc">
          <Brand />
        </div>
      </div>
      {view !== 'paper' && <Components surface="graphite" idPrefix="g" />}
      {view !== 'graphite' && <Components surface="paper" idPrefix="p" />}
      <Dropzone global onFiles={(f) => toast.success(`Dropped ${f.length} file(s)`)} accept="video/*,image/*" />
      <ToastHost />
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

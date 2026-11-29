/** Dev showcase for the Glint UI kit: every component in every state. Not shipped. */
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AppWindow,
  Camera,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Layers,
  MonitorPlay,
  MousePointer2,
  Palette,
  Pause,
  Pencil,
  Play,
  Plus,
  Redo2,
  Scissors,
  Search,
  Settings2,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  Upload,
  Video,
  WandSparkles,
  ZoomIn,
  Ellipsis,
  RotateCcw,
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
  ThemeToggle,
  toast,
  ToastHost,
  Tooltip,
} from '../../src/ui/kit';
import { useLocale } from '../../src/i18n';

initTheme();

const SWATCHES = ['#0a0a0f', '#ffffff', '#ffd36e', '#ff7a59', '#b45cff', '#3dd68c', '#7aa7ff', 'rgba(255,255,255,0.5)'];

function Brand() {
  const colors: Array<[string, string]> = [
    ['bg', 'var(--bg)'],
    ['surface-1', 'var(--surface-1)'],
    ['surface-2', 'var(--surface-2)'],
    ['surface-3', 'var(--surface-3)'],
    ['text', 'var(--text)'],
    ['text-2', 'var(--text-2)'],
    ['text-3', 'var(--text-3)'],
    ['glint', 'var(--gradient-glint)'],
    ['success', 'var(--success)'],
    ['warning', 'var(--warning)'],
    ['danger', 'var(--danger)'],
    ['info', 'var(--info)'],
  ];
  return (
    <div className="sc-card sc-card--wide">
      <h2>Brand &amp; tokens</h2>
      <div className="sc-row" style={{ gap: 28, marginBottom: 20 }}>
        <Logo size={44} wordmark />
        <Logo size={32} wordmark />
        <Logo size={28} />
        <Logo size={28} animated />
        <span className="serif" style={{ fontSize: 40, lineHeight: 1 }}>
          Make it <em className="gradient-text">glint.</em>
        </span>
      </div>
      <div className="sc-row" style={{ gap: 12 }}>
        {colors.map(([name, v]) => (
          <div key={name} className="sc-swatch">
            <i style={{ background: v }} />
            {name}
          </div>
        ))}
      </div>
    </div>
  );
}

function Buttons() {
  const [loading, setLoading] = useState(false);
  return (
    <div className="sc-card sc-card--wide">
      <h2>Buttons</h2>
      <div className="sc-stack">
        <div className="sc-row">
          <Button variant="primary" icon={<Video />}>
            Start recording
          </Button>
          <Button variant="secondary" icon={<Upload />}>
            Import video
          </Button>
          <Button variant="ghost">Cancel</Button>
          <Button variant="danger" icon={<Trash2 />}>
            Delete
          </Button>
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
          <Divider vertical />
          <Button size="lg" variant="primary" icon={<Sparkles />}>
            Make it beautiful
          </Button>
          <Button size="lg" variant="secondary">
            Large secondary
          </Button>
        </div>
        <div className="sc-row" style={{ alignItems: 'stretch' }}>
          <div className="sc-stage">
            <span style={{ color: 'rgba(255,255,255,.75)', fontSize: 13 }}>Glass controls over media</span>
            <div className="sc-stage__toolbar">
              <IconButton variant="glass" icon={<Play />} label="Play" shortcut="Space" />
              <IconButton variant="glass" icon={<ZoomIn />} label="Add zoom" shortcut="Z" />
              <Button variant="glass" icon={<WandSparkles />}>
                Auto-zoom
              </Button>
            </div>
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
      <h2>Icon buttons &amp; tooltips</h2>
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
      <h2>Feedback</h2>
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
          <Badge tone="accent" icon={<Sparkles />}>
            Auto
          </Badge>
          <Badge tone="success" dot>
            Saved
          </Badge>
          <Badge tone="warning">Large file</Badge>
          <Badge tone="danger" dot pulse>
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
          <span className="tabular" style={{ color: 'var(--text-2)', fontSize: 13 }}>
            00:12.48 / 01:03.00
          </span>
        </div>
      </div>
    </div>
  );
}

function Controls() {
  const [zoom, setZoom] = useState(1.8);
  const [radius, setRadius] = useState(14);
  const [blur, setBlur] = useState(0.4);
  const [on, setOn] = useState(true);
  const [off, setOff] = useState(false);
  const [aspect, setAspect] = useState<'16:9' | '9:16' | '1:1' | '4:3'>('16:9');
  const [align, setAlign] = useState<'type' | 'img' | 'film'>('img');
  const [fps, setFps] = useState<number>(60);
  const [fmt, setFmt] = useState('mp4');
  const [color, setColor] = useState('#FF7A59');
  const [rgba, setRgba] = useState('rgba(10, 10, 15, 0.6)');
  const [num, setNum] = useState(24);
  const [text, setText] = useState('');
  return (
    <div className="sc-card sc-card--wide">
      <h2>Controls</h2>
      <div className="sc-grid">
        <div className="sc-stack">
          <Slider label="Zoom level" value={zoom} min={1} max={4} step={0.1} onChange={setZoom} format={(v) => `${v.toFixed(1)}×`} defaultValue={1.8} />
          <Slider label="Corner radius" value={radius} min={0} max={48} step={1} onChange={setRadius} format={(v) => `${v}px`} />
          <Slider label="Blur" value={blur} min={0} max={1} step={0.01} onChange={setBlur} format={(v) => `${Math.round(v * 100)}%`} layout="inline" />
          <Slider label="Disabled" value={0.3} min={0} max={1} onChange={() => {}} disabled />
          <Switch checked={on} onChange={setOn} label="Show cursor" description="Highlights clicks with a soft ripple" />
          <Switch checked={off} onChange={setOff} label="Motion blur" />
          <div className="sc-row">
            <Switch checked={on} onChange={setOn} aria-label="Bare switch" />
            <Switch checked={off} onChange={setOff} size="sm" aria-label="Small switch" />
            <Switch checked onChange={() => {}} disabled aria-label="Disabled" />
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
              value={align}
              onChange={setAlign}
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

function Inspector() {
  const [tab, setTab] = useState<'style' | 'zoom' | 'export'>('style');
  const [pad, setPad] = useState(64);
  const [shadow, setShadow] = useState(0.6);
  const [bg, setBg] = useState('#B45CFF');
  const [cam, setCam] = useState(true);
  const [shape, setShape] = useState<'circle' | 'rounded'>('circle');
  const [size, setSize] = useState(22);
  return (
    <div className="sc-card sc-card--wide">
      <h2>Inspector composition (Section · Field · Tabs)</h2>
      <div className="sc-row" style={{ alignItems: 'flex-start', gap: 24 }}>
        <div className="sc-inspector">
          <div style={{ padding: '10px 12px 0' }}>
            <Tabs
              idPrefix="insp"
              aria-label="Inspector"
              variant="pill"
              fullWidth
              value={tab}
              onChange={setTab}
              items={[
                { value: 'style', label: 'Style', icon: <Palette /> },
                { value: 'zoom', label: 'Zoom', icon: <ZoomIn /> },
                { value: 'export', label: 'Export', icon: <Download /> },
              ]}
            />
          </div>
          <TabPanel idPrefix="insp" value={tab} active>
            <Section title="Background" icon={<Layers />} actions={<IconButton size="sm" icon={<RotateCcw />} label="Reset background" />}>
              <ColorInput value={bg} onChange={setBg} swatches={SWATCHES.slice(2, 8)} aria-label="Background" />
              <Slider label="Padding" value={pad} min={0} max={160} step={1} onChange={setPad} format={(v) => `${v}px`} />
              <Slider label="Shadow" value={shadow} min={0} max={1} step={0.01} onChange={setShadow} format={(v) => `${Math.round(v * 100)}%`} />
            </Section>
            <Section title="Webcam" icon={<Camera />} actions={<Switch size="sm" checked={cam} onChange={setCam} aria-label="Webcam enabled" />}>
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
              <Field label="Size" htmlFor="cam-size">
                <NumberInput id="cam-size" value={size} onChange={setSize} min={5} max={50} suffix="%" fullWidth size="sm" />
              </Field>
              <Field label="Position">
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
              icon={<Video />}
              title="No recordings yet"
              description="Record your screen or drop a video here. Everything stays on your device."
              action={
                <>
                  <Button variant="primary" icon={<Video />}>
                    Record screen
                  </Button>
                  <Button icon={<Upload />}>Import</Button>
                </>
              }
            />
          </Card>
          <Dropzone onFiles={(f) => toast.success(`${f.length} file(s) received`, { description: f.map((x) => x.name).join(', ') })} accept="video/*,image/*" clickable aria-label="Import media">
            {({ dragging }) => (
              <div className="sc-drop">
                <Upload size={20} />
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
      <h2>Menus, popovers, modals, toasts</h2>
      <div className="sc-row">
        <Menu
          aria-label="Project actions"
          trigger={<Button icon={<Ellipsis />} iconRight={undefined}>Project menu</Button>}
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
        <Popover trigger={<Button icon={<Palette />}>Popover</Button>} aria-label="Quick color">
          {(close) => (
            <div className="sc-stack" style={{ width: 240, gap: 12 }}>
              <div style={{ fontWeight: 600, fontSize: 13 }}>Background</div>
              <ColorInput value="#FFD36E" onChange={() => {}} swatches={SWATCHES} />
              <Button size="sm" variant="primary" onClick={close}>
                Done
              </Button>
            </div>
          )}
        </Popover>
        <Button onClick={() => setModal(true)}>Open modal</Button>
        <Button variant="danger" onClick={() => setConfirm(true)}>
          Confirm dialog
        </Button>
        <Divider vertical />
        <Button size="sm" onClick={() => toast('Project saved to this device')}>
          Info toast
        </Button>
        <Button size="sm" onClick={() => toast.success('Exported glint-demo.mp4', { description: '1920×1080 · 12.4 MB · 0:42' })}>
          Success
        </Button>
        <Button size="sm" onClick={() => toast.warning('Microphone is muted')}>
          Warning
        </Button>
        <Button
          size="sm"
          onClick={() =>
            toast.error('Export failed', {
              description: 'The encoder ran out of memory. Try a lower resolution.',
              action: { label: 'Retry', onClick: () => toast('Retrying…') },
            })
          }
        >
          Error
        </Button>
        <Button size="sm" onClick={() => toast('Clip deleted', { action: { label: 'Undo', onClick: () => toast.success('Restored') } })}>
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
            <Select fullWidth aria-label="Resolution" value="1080" onChange={() => {}} options={[{ value: '1080', label: '1080p · 1920×1080' }, { value: '720', label: '720p · 1280×720' }, { value: '2160', label: '4K · 3840×2160' }]} />
          </Field>
          <Field label="Name" htmlFor="exp-name">
            <TextInput id="exp-name" fullWidth defaultValue="glint-demo" suffix=".mp4" data-autofocus />
          </Field>
          <Progress value={0.42} showValue label="Exporting" />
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

function App() {
  const [locale, setLocale] = useLocale();
  return (
    <>
      <div className="sc-top">
        <Logo size={26} wordmark />
        <Badge tone="glint" size="sm">
          UI kit
        </Badge>
        <span className="grow" />
        <Segmented
          size="sm"
          aria-label="Language"
          value={locale}
          onChange={setLocale}
          options={[
            { value: 'en', label: 'EN' },
            { value: 'ru', label: 'RU' },
          ]}
        />
        <ThemeToggle />
        <Button size="sm" variant="primary" icon={<Video />}>
          Record
        </Button>
      </div>
      <main className="sc">
        <div className="sc-hero">
          <h1>
            Glint <span className="gradient-text">design system</span>
          </h1>
          <p>Dark, crisp and calm. A spark of warm light where it matters — primary actions, active states and progress.</p>
        </div>
        <div className="sc-grid">
          <Brand />
          <Buttons />
          <IconButtons />
          <Feedback />
          <Controls />
          <Inspector />
          <Overlays />
        </div>
      </main>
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

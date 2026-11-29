/** "Your projects": responsive grid of project cards with open / rename / duplicate / delete + storage meter. */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Copy, Image as ImageIcon, MoreHorizontal, Pencil, Play, Trash2, Video, ExternalLink } from 'lucide-react';
import type { ProjectSummary } from '../../../core/types';
import { formatTime } from '../../../core/timeline';
import { useLocale, useT, type Locale } from '../../../i18n';
import { navigate, routeToHash } from '../../../app/router';
import { deleteProject, duplicateProject, getProject, saveProject, storageEstimate } from '../../../storage/db';
import { Button, IconButton, Menu, Modal, TextInput, toast, type MenuItem } from '../../kit';
import { importErrorText } from './useImporter';
import { copyName } from './projectNames';

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

const DIVISIONS: Array<[number, Intl.RelativeTimeFormatUnit]> = [
  [60, 'second'],
  [60, 'minute'],
  [24, 'hour'],
  [7, 'day'],
  [4.34524, 'week'],
  [12, 'month'],
  [Number.POSITIVE_INFINITY, 'year'],
];

export function relativeTime(ts: number, now: number, rtf: Intl.RelativeTimeFormat, justNow: string): string {
  let d = (ts - now) / 1000;
  if (Math.abs(d) < 45) return justNow;
  for (const [step, unit] of DIVISIONS) {
    if (Math.abs(d) < step) return rtf.format(Math.round(d), unit);
    d /= step;
  }
  return rtf.format(Math.round(d), 'year');
}

export function formatBytes(n: number, locale: Locale, units: string[]): string {
  let v = Math.max(0, n);
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  const digits = i === 0 || v >= 100 ? 0 : 1;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(v)} ${units[i] ?? ''}`.trim();
}

/** Re-render every minute so "5 minutes ago" stays honest. */
function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

// ---------------------------------------------------------------------------
// Card
// ---------------------------------------------------------------------------

interface CardProps {
  project: ProjectSummary;
  edited: string;
  onRename: (p: ProjectSummary) => void;
  onDuplicate: (p: ProjectSummary) => void;
  onDelete: (p: ProjectSummary) => void;
}

const ProjectCard = memo(function ProjectCard({ project: p, edited, onRename, onDuplicate, onDelete }: CardProps) {
  const t = useT();
  const isVideo = p.kind === 'video';
  const name = p.name || t('common.untitled');
  const items: MenuItem[] = [
    { label: t('common.open'), icon: <ExternalLink size={14} />, onSelect: () => navigate({ name: 'edit', id: p.id }) },
    { label: t('common.rename'), icon: <Pencil size={14} />, onSelect: () => onRename(p) },
    { label: t('common.duplicate'), icon: <Copy size={14} />, onSelect: () => onDuplicate(p) },
    { type: 'separator' },
    { label: t('common.delete'), icon: <Trash2 size={14} />, danger: true, onSelect: () => onDelete(p) },
  ];
  return (
    <li className="home-card">
      <a className="home-card__link" href={routeToHash({ name: 'edit', id: p.id })} aria-label={t('home.lib.openAria', { name })}>
        <div className="home-card__thumb">
          {p.thumbnail ? (
            <img src={p.thumbnail} alt="" loading="lazy" decoding="async" draggable={false} />
          ) : (
            <span className="home-card__placeholder" aria-hidden="true">
              {isVideo ? <Video size={28} /> : <ImageIcon size={28} />}
            </span>
          )}
          <span className="home-card__kind">
            {isVideo ? <Video size={12} aria-hidden="true" /> : <ImageIcon size={12} aria-hidden="true" />}
            {isVideo ? t('home.lib.video') : t('home.lib.image')}
          </span>
          {isVideo && p.duration > 0 && (
            // Rounded (not floored) whole seconds: a 6.6 s video reads 0:07 and a short clip never shows 0:00.
            <span className="home-card__duration tabular">{formatTime(Math.max(1, Math.round(p.duration)), false)}</span>
          )}
          <span className="home-card__play" aria-hidden="true">
            <Play size={18} />
          </span>
        </div>
        <div className="home-card__body">
          <span className="home-card__name" title={name}>
            {name}
          </span>
          <span className="home-card__meta">
            <span className="truncate">{edited}</span>
            {p.width > 0 && p.height > 0 && (
              <span className="home-card__res tabular">
                {p.width}×{p.height}
              </span>
            )}
          </span>
        </div>
      </a>
      <div className="home-card__menu">
        <Menu
          align="end"
          aria-label={t('home.lib.menu')}
          items={items}
          trigger={<IconButton size="sm" variant="glass" icon={<MoreHorizontal size={16} />} label={t('home.lib.menu')} tooltip={false} />}
        />
      </div>
    </li>
  );
});

// ---------------------------------------------------------------------------
// Storage meter
// ---------------------------------------------------------------------------

function StorageMeter({ refreshKey }: { refreshKey: number }) {
  const t = useT();
  const [locale] = useLocale();
  const [est, setEst] = useState<{ usage: number; quota: number } | null>(null);
  useEffect(() => {
    let alive = true;
    void storageEstimate().then((e) => {
      if (alive) setEst(e);
    });
    return () => {
      alive = false;
    };
  }, [refreshKey]);
  if (!est) return null;
  const units = t('home.lib.units').split('|');
  const used = formatBytes(est.usage, locale, units);
  const hasQuota = est.quota > 0;
  const pct = hasQuota ? Math.min(100, (est.usage / est.quota) * 100) : 0;
  const label = hasQuota ? t('home.lib.storage', { used, total: formatBytes(est.quota, locale, units) }) : t('home.lib.storageOnly', { used });
  return (
    <div className="home-storage">
      <span className="home-storage__label tabular">{label}</span>
      {hasQuota && (
        <div
          className="home-storage__bar"
          role="meter"
          aria-label={t('home.lib.storageAria')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pct)}
          aria-valuetext={label}
        >
          <span style={{ width: `${Math.max(pct, 1.5)}%` }} />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Rename / delete dialogs
// ---------------------------------------------------------------------------

/** Keeps the last non-null value so dialog content doesn't vanish during the exit animation. */
function useSticky<T>(value: T | null): T | null {
  const ref = useRef<T | null>(value);
  if (value) ref.current = value;
  return value ?? ref.current;
}

function RenameDialog({ target, onClose, onDone }: { target: ProjectSummary | null; onClose: () => void; onDone: () => void }) {
  const t = useT();
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (target) setName(target.name);
  }, [target]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next = name.trim();
    if (!target || !next || saving) return;
    if (next === target.name) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      const p = await getProject(target.id);
      if (!p) throw new Error('Project not found.');
      await saveProject({ ...p, name: next });
      toast.success(t('home.lib.renamed'));
      onClose();
      onDone();
    } catch (err) {
      toast.error(t('home.lib.actionError'), { description: importErrorText(err) });
    } finally {
      setSaving(false);
    }
  };
  const formId = 'home-rename-form';
  return (
    <Modal
      open={!!target}
      onClose={onClose}
      size="sm"
      title={t('home.lib.renameTitle')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form={formId} loading={saving} disabled={!name.trim()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="home-rename">
        <label className="visually-hidden" htmlFor="home-rename-input">
          {t('home.lib.nameLabel')}
        </label>
        <TextInput
          id="home-rename-input"
          data-autofocus
          fullWidth
          size="lg"
          maxLength={120}
          value={name}
          onValueChange={setName}
          onFocus={(e) => e.currentTarget.select()}
          aria-label={t('home.lib.nameLabel')}
        />
      </form>
    </Modal>
  );
}

function DeleteDialog({ target, onClose, onDone }: { target: ProjectSummary | null; onClose: () => void; onDone: () => void }) {
  const t = useT();
  const shown = useSticky(target);
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    if (!target || busy) return;
    setBusy(true);
    try {
      await deleteProject(target.id);
      toast.success(t('home.lib.deleted'));
      onClose();
      onDone();
    } catch (err) {
      toast.error(t('home.lib.actionError'), { description: importErrorText(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={!!target}
      onClose={onClose}
      size="sm"
      title={t('home.lib.deleteTitle', { name: shown?.name || t('common.untitled') })}
      description={t('home.lib.deleteBody')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} data-autofocus>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" icon={<Trash2 size={15} />} onClick={confirm} loading={busy}>
            {t('common.delete')}
          </Button>
        </>
      }
    />
  );
}

// ---------------------------------------------------------------------------
// Library section
// ---------------------------------------------------------------------------

export interface LibraryProps {
  projects: ProjectSummary[];
  onChanged: () => void;
  onRecord: () => void;
}

export function Library({ projects, onChanged, onRecord }: LibraryProps) {
  const t = useT();
  const [locale] = useLocale();
  const now = useNow(60_000);
  const [renaming, setRenaming] = useState<ProjectSummary | null>(null);
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);
  const [version, setVersion] = useState(0);
  const rtf = useMemo(() => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }), [locale]);

  const changed = useCallback(() => {
    setVersion((v) => v + 1);
    onChanged();
  }, [onChanged]);

  const duplicate = useCallback(
    async (p: ProjectSummary) => {
      const taken = new Set(projects.map((q) => q.name));
      const name = copyName(p.name || t('common.untitled'), taken, (base, n) =>
        n === 1 ? t('home.lib.copyName', { name: base }) : t('home.lib.copyNameN', { name: base, n }),
      );
      try {
        await duplicateProject(p.id, name);
        toast.success(t('home.lib.duplicated'));
        changed();
      } catch (err) {
        toast.error(t('home.lib.actionError'), { description: importErrorText(err) });
      }
    },
    [changed, projects, t],
  );

  return (
    <section id="projects" className="home-lib" aria-labelledby="home-lib-title">
      <div className="home-lib__head">
        <div className="home-lib__heading">
          <h2 id="home-lib-title" className="home-lib__title">
            {t('home.lib.title')}
            <span className="home-lib__count tabular" aria-label={t('home.lib.countAria', { count: projects.length })}>
              {projects.length}
            </span>
          </h2>
          <p className="home-lib__sub">{t('home.lib.subtitle')}</p>
        </div>
        <div className="home-lib__side">
          <StorageMeter refreshKey={version + projects.length} />
          <Button size="sm" variant="secondary" onClick={onRecord}>
            {t('home.lib.newRecording')}
          </Button>
        </div>
      </div>
      <ul className="home-lib__grid" role="list">
        {projects.map((p) => (
          <ProjectCard
            key={p.id}
            project={p}
            edited={t('home.lib.edited', { time: relativeTime(p.updatedAt, now, rtf, t('home.lib.justNow')) })}
            onRename={setRenaming}
            onDuplicate={duplicate}
            onDelete={setDeleting}
          />
        ))}
      </ul>
      <RenameDialog target={renaming} onClose={() => setRenaming(null)} onDone={changed} />
      <DeleteDialog target={deleting} onClose={() => setDeleting(null)} onDone={changed} />
    </section>
  );
}

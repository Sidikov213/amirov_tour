/** Loading skeleton and error state of the editor (shown before a project is ready). */
import { ArrowLeft, FileQuestionMark, FileX, RotateCcw } from 'lucide-react';
import { navigate } from '../../../../app/router';
import { useT } from '../../../../i18n';
import { Button, EmptyState } from '../../../kit';
import { TopBar } from './TopBar';

export function EditorSkeleton() {
  const t = useT();
  return (
    <div className="ed-root ed-root--loading" aria-busy="true">
      <TopBar minimal />
      <div className="ed-main">
        <div className="ed-center">
          <div className="ed-stage">
            <div className="ed-stage__fit">
              <div className="ed-stage__skeleton" aria-hidden="true">
                <span className="ed-stage__skeleton-card skeleton" />
              </div>
            </div>
          </div>
          <div className="ed-playbar ed-playbar--skeleton" aria-hidden="true">
            <span className="skeleton ed-sk ed-sk--time" />
            <span className="skeleton ed-sk ed-sk--play" />
            <span className="skeleton ed-sk ed-sk--tools" />
          </div>
        </div>
        <aside className="ed-inspector ed-inspector--skeleton" aria-hidden="true">
          <span className="skeleton ed-sk ed-sk--tabs" />
          <span className="skeleton ed-sk ed-sk--title" />
          <span className="skeleton ed-sk ed-sk--grid" />
          <span className="skeleton ed-sk ed-sk--title" />
          <span className="skeleton ed-sk ed-sk--row" />
          <span className="skeleton ed-sk ed-sk--row" />
          <span className="skeleton ed-sk ed-sk--row" />
        </aside>
      </div>
      <div className="ed-timeline ed-timeline--skeleton" aria-hidden="true">
        <span className="skeleton ed-sk ed-sk--ruler" />
        <span className="skeleton ed-sk ed-sk--track" />
        <span className="skeleton ed-sk ed-sk--track ed-sk--short" />
      </div>
      <p className="visually-hidden" role="status">
        {t('editor.loading')}
      </p>
    </div>
  );
}

export type EditorErrorKind = 'notFound' | 'mediaMissing' | 'generic';

/** The store reports English messages; map them to a stable kind (see contract request: error codes). */
export function classifyError(message: string | null): EditorErrorKind {
  const m = (message ?? '').toLowerCase();
  if (m.includes('could not be found') || m.includes('not found')) return 'notFound';
  if (m.includes('missing')) return 'mediaMissing';
  return 'generic';
}

export function EditorError({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  const t = useT();
  const kind = classifyError(message);
  return (
    <div className="ed-root ed-root--error">
      <TopBar minimal />
      <main className="ed-error" role="alert">
        <EmptyState
          icon={kind === 'notFound' ? <FileQuestionMark /> : <FileX />}
          title={t(`editor.error.${kind}Title`)}
          description={
            <>
              {t(`editor.error.${kind}`)}
              {kind === 'generic' && message && (
                <details className="ed-error-details">
                  <summary>{t('editor.error.details')}</summary>
                  <pre>{message}</pre>
                </details>
              )}
            </>
          }
          action={
            <div className="row gap-8 ed-error__actions">
              <Button variant="primary" icon={<ArrowLeft />} onClick={() => navigate({ name: 'home' })}>
                {t('editor.backToLibrary')}
              </Button>
              {kind === 'generic' && (
                <Button variant="secondary" icon={<RotateCcw />} onClick={onRetry}>
                  {t('common.retry')}
                </Button>
              )}
            </div>
          }
        />
      </main>
    </div>
  );
}

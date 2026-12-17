import { useEffect, useRef, type ReactNode } from 'react';
import type { Page } from '../api/types';

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="state" role="status">
      <span className="spinner" aria-hidden /> {label}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string | null; onRetry?: () => void }) {
  if (!message) return null;
  return (
    <div className="alert alert-error" role="alert">
      <span>{message}</span>
      {onRetry && (
        <button className="btn btn-small" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="state empty">{children}</div>;
}

/** Shows loading, error or empty states, or the content. */
export function DataState<T>({
  loading,
  error,
  data,
  isEmpty,
  empty,
  onRetry,
  children,
}: {
  loading: boolean;
  error: string | null;
  data: T | null;
  isEmpty?: (d: T) => boolean;
  empty?: ReactNode;
  onRetry?: () => void;
  children: (d: T) => ReactNode;
}) {
  if (error) return <ErrorBanner message={error} onRetry={onRetry} />;
  if (loading && data === null) return <Spinner />;
  if (data === null) return null;
  if (isEmpty && isEmpty(data)) return <Empty>{empty ?? 'Nothing here yet.'}</Empty>;
  return <>{children(data)}</>;
}

export function Pagination<T>({ page, onPage }: { page: Page<T>; onPage: (p: number) => void }) {
  if (page.totalPages <= 1) return <div className="pager muted">{page.totalElements} total</div>;
  return (
    <div className="pager">
      <button className="btn btn-small" disabled={page.page === 0} onClick={() => onPage(page.page - 1)}>
        Previous
      </button>
      <span className="muted">
        Page {page.page + 1} of {page.totalPages} · {page.totalElements} total
      </span>
      <button className="btn btn-small" disabled={page.page + 1 >= page.totalPages} onClick={() => onPage(page.page + 1)}>
        Next
      </button>
    </div>
  );
}

export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const backdropRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // With a modal opened from inside another (the camera over a product form), Escape closes only the top one.
      const all = document.querySelectorAll('.modal-backdrop');
      if (all[all.length - 1] === backdropRef.current) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div ref={backdropRef} className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' modal-wide' : '')} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className={'field' + (error ? ' has-error' : '')}>
      <span className="field-label">{label}</span>
      {children}
      {hint && !error && <span className="field-hint">{hint}</span>}
      {error && <span className="field-error">{error}</span>}
    </label>
  );
}

export function StatusPill({ tone, children }: { tone: 'ok' | 'warn' | 'bad' | 'muted'; children: ReactNode }) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}

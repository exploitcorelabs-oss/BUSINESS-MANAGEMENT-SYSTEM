import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, errorMessage } from '../api/client';
import type { Page } from '../api/types';
import { useT } from '../i18n/I18nProvider';
import Icon, { type IconName } from './Icon';

// ------------------------------------------------------------------ States

export function Spinner({ label }: { label?: string }) {
  const t = useT();
  return (
    <div className="state loading" role="status">
      <span className="spinner" aria-hidden /> {label ?? t('Loading…')}
    </div>
  );
}

export function Skeleton({ rows = 6 }: { rows?: number }) {
  const t = useT();
  return (
    <div className="skeleton" role="status" aria-label={t('Loading…')}>
      {Array.from({ length: rows }, (_, i) => (
        <i key={i} />
      ))}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string | null | undefined; onRetry?: () => void }) {
  const t = useT();
  if (!message) return null;
  return (
    <div className="alert alert-error" role="alert">
      <Icon name="alert" />
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="btn btn-small" onClick={onRetry}>
          {t('Try again')}
        </button>
      )}
    </div>
  );
}

export function Alert({ tone, children }: { tone: 'info' | 'ok' | 'warn' | 'error'; children: ReactNode }) {
  return (
    <div className={`alert alert-${tone}`} role="status">
      <Icon name={tone === 'ok' ? 'check' : tone === 'info' ? 'info' : 'alert'} />
      <div>{children}</div>
    </div>
  );
}

/** Says what is missing and offers the next step. */
export function Empty({ icon, title, children, action, compact }: { icon?: IconName; title?: string; children?: ReactNode; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={'state' + (compact ? ' compact' : ' boxed')}>
      {icon && !compact && (
        <span className="state-icon">
          <Icon name={icon} size={36} />
        </span>
      )}
      {title && <strong>{title}</strong>}
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

/** Shows loading, error or empty states, or the content. */
export function DataState<T>({
  loading,
  error,
  data,
  isEmpty,
  empty,
  onRetry,
  rows,
  children,
}: {
  loading: boolean;
  error: string | null;
  data: T | null;
  isEmpty?: (d: T) => boolean;
  empty?: ReactNode;
  onRetry?: () => void;
  rows?: number;
  children: (d: T) => ReactNode;
}) {
  const t = useT();
  if (error) return <ErrorBanner message={error} onRetry={onRetry} />;
  if (loading && data === null) return <Skeleton rows={rows} />;
  if (data === null) return null;
  if (isEmpty && isEmpty(data)) return typeof empty === 'string' || empty === undefined ? <Empty>{empty ?? t('Nothing here yet.')}</Empty> : <>{empty}</>;
  return <>{children(data)}</>;
}

export function Pagination<T>({ page, onPage }: { page: Page<T>; onPage: (p: number) => void }) {
  const t = useT();
  if (page.totalPages <= 1) return <div className="pager">{t('{n} total', { n: page.totalElements })}</div>;
  return (
    <div className="pager">
      <span>{t('Page {page} of {pages} · {n} total', { page: page.page + 1, pages: page.totalPages, n: page.totalElements })}</span>
      <button className="btn btn-small" disabled={page.page === 0} onClick={() => onPage(page.page - 1)}>
        {t('Previous')}
      </button>
      <button className="btn btn-small" disabled={page.page + 1 >= page.totalPages} onClick={() => onPage(page.page + 1)}>
        {t('Next')}
      </button>
    </div>
  );
}

const ToastContext = createContext<(text: string) => void>(() => {});

/** Short confirmations that leave by themselves. Errors never go here; they stay next to what caused them. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; text: string }[]>([]);
  const next = useRef(1);
  const show = useCallback((text: string) => {
    const id = next.current++;
    setItems((x) => [...x.slice(-2), { id, text }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 3500);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((i) => (
          <div className="toast" key={i.id}>
            <Icon name="check" /> {i.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

// ------------------------------------------------------------------ Page anatomy

export function PageHead({ title, text, crumbs, children, pill }: { title: ReactNode; text?: ReactNode; crumbs?: [string, string][]; children?: ReactNode; pill?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        {crumbs && (
          <nav className="crumbs">
            {crumbs.map(([to, label]) => (
              <span key={to}>
                <Link to={to}>{label}</Link> /
              </span>
            ))}
          </nav>
        )}
        <h1>
          {title} {pill}
        </h1>
        {text && <p>{text}</p>}
      </div>
      {children && <div className="actions">{children}</div>}
    </div>
  );
}

export function Tabs<K extends string>({ value, onChange, items }: { value: K; onChange: (k: K) => void; items: { key: K; label: string; count?: number }[] }) {
  return (
    <div className="tabs" role="tablist">
      {items.map((i) => (
        <button key={i.key} type="button" role="tab" aria-selected={i.key === value} className={'tab' + (i.key === value ? ' active' : '')} onClick={() => onChange(i.key)}>
          {i.label}
          {i.count !== undefined && <span className="count">{i.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Segment<K extends string>({ value, onChange, items, label }: { value: K; onChange: (k: K) => void; items: [K, string][]; label: string }) {
  return (
    <div className="segment" role="group" aria-label={label}>
      {items.map(([k, text]) => (
        <button key={k} type="button" aria-pressed={k === value} className={k === value ? 'active' : ''} onClick={() => onChange(k)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return <input type="search" className="grow" placeholder={placeholder} aria-label={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />;
}

export function Figures({ children }: { children: ReactNode }) {
  return <div className="figures">{children}</div>;
}

export function Figure({ label, value, note, tone, to }: { label: string; value: ReactNode; note?: ReactNode; tone?: 'bad' | 'ok' | 'warn'; to?: string }) {
  const body = (
    <>
      <div className="figure-label">{label}</div>
      <div className={'figure-value' + (tone ? ` text-${tone}` : '')}>{value}</div>
      {note && <div className="figure-note">{note}</div>}
    </>
  );
  return to ? (
    <Link className="figure" to={to}>
      {body}
    </Link>
  ) : (
    <div className="figure">{body}</div>
  );
}

export function StatusPill({ tone, children }: { tone: 'ok' | 'warn' | 'bad' | 'muted'; children: ReactNode }) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}

// ------------------------------------------------------------------ Tables

export interface Col<T> {
  head: string;
  cell: (row: T) => ReactNode;
  num?: boolean;
  /** The heading of the row when it is shown as a list entry on a phone. */
  main?: boolean;
  /** The figure shown at the right of that heading. */
  side?: boolean;
  actions?: boolean;
  /** Leaves the column label out on phones, where the value explains itself. */
  bare?: boolean;
}

/** A table that turns into a list on phones. `to` or `onRow` makes the whole row open something. */
export function DataTable<T>({
  cols,
  rows,
  rowKey,
  to,
  onRow,
  rowClass,
  foot,
}: {
  cols: (Col<T> | false | null | undefined)[];
  rows: T[];
  rowKey: (row: T) => string | number;
  to?: (row: T) => string | null;
  onRow?: (row: T) => void;
  rowClass?: (row: T) => string;
  foot?: ReactNode;
}) {
  const navigate = useNavigate();
  const shown = cols.filter((c): c is Col<T> => !!c);
  return (
    <div className="table-wrap">
      <table className="table cards">
        <thead>
          <tr>
            {shown.map((c, i) => (
              <th key={i} className={c.num ? 'num' : undefined}>
                {c.head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const href = to?.(r) ?? null;
            const open = href ? () => navigate(href) : onRow ? () => onRow(r) : undefined;
            return (
              <tr
                key={rowKey(r)}
                className={((open ? 'link ' : '') + (rowClass?.(r) ?? '')).trim() || undefined}
                onClick={
                  open &&
                  ((e) => {
                    // Buttons, links and inputs inside the row keep their own click; so does selecting text.
                    if ((e.target as HTMLElement).closest('a,button,input,select,label') || window.getSelection()?.toString()) return;
                    open();
                  })
                }
              >
                {shown.map((c, i) => {
                  const value = c.cell(r);
                  return (
                    <td
                      key={i}
                      data-label={c.bare || c.actions ? '' : c.head}
                      className={[c.num && 'num', c.main && 'cell-main', c.side && 'cell-side', c.actions && 'cell-actions'].filter(Boolean).join(' ') || undefined}
                    >
                      {c.main && href ? (
                        <Link to={href}>{value}</Link>
                      ) : c.main && onRow ? (
                        <button type="button" className="row-button" onClick={() => onRow(r)}>
                          {value}
                        </button>
                      ) : c.actions ? (
                        value && <div className="row-actions">{value}</div>
                      ) : (
                        value
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
        {foot && <tfoot>{foot}</tfoot>}
      </table>
    </div>
  );
}

// ------------------------------------------------------------------ Dialogs

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const t = useT();
  const backdropRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const box = backdropRef.current!;
    if (!box.contains(document.activeElement)) box.querySelector<HTMLElement>('.modal-body :is(input,select,textarea,button):not(:disabled)')?.focus();
    const onKey = (e: KeyboardEvent) => {
      // With a dialog opened from inside another, only the top one reacts.
      const all = document.querySelectorAll('.modal-backdrop');
      if (all[all.length - 1] !== box) return;
      if (e.key === 'Escape') closeRef.current();
      if (e.key === 'Tab') {
        const items = [...box.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')].filter((x) => x.offsetParent);
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last?.focus());
        else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first?.focus());
      }
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      if (document.querySelectorAll('.modal-backdrop').length <= 1) document.body.style.overflow = '';
      before?.focus?.();
    };
  }, []);
  return createPortal(
    <div ref={backdropRef} className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' modal-wide' : '')} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head no-print">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('Close')}>
            <Icon name="close" />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ Forms

export function Field({ label, error, hint, children, optional, span }: { label: string; error?: string; hint?: ReactNode; children: ReactNode; optional?: boolean; span?: boolean }) {
  const t = useT();
  return (
    <label className={'field' + (error ? ' has-error' : '') + (span ? ' span' : '')}>
      <span className="field-label">
        {label} {optional && <span className="opt">({t('optional')})</span>}
      </span>
      {children}
      {hint && !error && <span className="field-hint">{hint}</span>}
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
    </label>
  );
}

export function PasswordInput({ value, onChange, autoComplete, autoFocus, minLength }: { value: string; onChange: (v: string) => void; autoComplete: string; autoFocus?: boolean; minLength?: number }) {
  const t = useT();
  const [shown, setShown] = useState(false);
  return (
    <span className="password">
      <input type={shown ? 'text' : 'password'} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} required autoFocus={autoFocus} minLength={minLength} maxLength={72} />
      <button type="button" className="icon-btn" onClick={() => setShown(!shown)} aria-label={shown ? t('Hide password') : t('Show password')} aria-pressed={shown}>
        <Icon name={shown ? 'eyeOff' : 'eye'} />
      </button>
    </span>
  );
}

export function Switch({ label, text, checked, onChange, disabled }: { label: string; text?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="switch-row">
      <span>
        {label}
        {text && <span className="sub">{text}</span>}
      </span>
      <input type="checkbox" role="switch" className="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

/** Runs a save: blocks double submits, keeps the error next to the form. */
export function useSave() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);
  const running = useRef(false);
  const run = async (fn: () => Promise<unknown>): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e : errorMessage(e));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return {
    busy,
    run,
    setError,
    message: error instanceof ApiError ? error.message : error,
    field: (name: string) => (error instanceof ApiError ? error.fieldError(name) : undefined),
  };
}

export type FormValues = Record<string, string | boolean>;

export interface FieldDef {
  name: string;
  label: string;
  type?: 'text' | 'email' | 'tel' | 'password' | 'number' | 'money' | 'date' | 'month' | 'textarea' | 'select' | 'check' | 'combo';
  options?: [string, string][];
  /** Suggestions for a combo field: pick one or type a new one. */
  suggestions?: string[];
  required?: boolean;
  hint?: ReactNode;
  half?: boolean;
  min?: number | string;
  max?: number | string;
  maxLength?: number;
  placeholder?: string;
  show?: (v: FormValues) => boolean;
}

/** Empty strings become null, so an empty field is sent as "not given". */
export function cleanValues(v: FormValues): Record<string, string | boolean | null> {
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' ? x.trim() || null : x]));
}

export function FormFields({ fields, values, set, errorOf }: { fields: FieldDef[]; values: FormValues; set: (name: string, value: string | boolean) => void; errorOf?: (name: string) => string | undefined }) {
  const listId = useId();
  const shown = fields.filter((f) => !f.show || f.show(values));
  return (
    <div className="grid-2">
      {shown.map((f) => {
        const value = values[f.name];
        if (f.type === 'check') {
          return (
            <label key={f.name} className="check field span" style={{ flexDirection: 'row' }}>
              <input type="checkbox" checked={!!value} onChange={(e) => set(f.name, e.target.checked)} /> {f.label}
            </label>
          );
        }
        const common = { value: String(value ?? ''), required: f.required, onChange: (e: { target: { value: string } }) => set(f.name, e.target.value) };
        return (
          <Field key={f.name} label={f.label} optional={!f.required && f.type !== 'select'} hint={f.hint} error={errorOf?.(f.name)} span={!f.half}>
            {f.type === 'select' ? (
              <select {...common}>
                {(f.options ?? []).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            ) : f.type === 'textarea' ? (
              <textarea {...common} maxLength={f.maxLength ?? 500} placeholder={f.placeholder} />
            ) : f.type === 'number' || f.type === 'money' ? (
              <input {...common} type="number" inputMode={f.type === 'money' ? 'decimal' : 'numeric'} step={f.type === 'money' ? '0.01' : '1'} min={f.min ?? 0} max={f.max} placeholder={f.placeholder} />
            ) : (
              <>
                <input
                  {...common}
                  type={f.type === 'combo' ? 'text' : (f.type ?? 'text')}
                  min={f.min}
                  max={f.max}
                  maxLength={f.type === 'date' || f.type === 'month' ? undefined : (f.maxLength ?? 150)}
                  placeholder={f.placeholder}
                  list={f.suggestions ? listId + f.name : undefined}
                  autoComplete={f.type === 'password' ? 'new-password' : 'off'}
                />
                {f.suggestions && (
                  <datalist id={listId + f.name}>
                    {f.suggestions.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                )}
              </>
            )}
          </Field>
        );
      })}
    </div>
  );
}

/** A dialog with a form described by its fields. onSubmit throws to keep the dialog open with the server's message. */
export function FormModal({
  title,
  fields,
  initial = {},
  submitLabel,
  danger,
  wide,
  intro,
  children,
  onSubmit,
  onClose,
}: {
  title: string;
  fields: FieldDef[];
  initial?: FormValues;
  submitLabel?: string;
  danger?: boolean;
  wide?: boolean;
  intro?: ReactNode;
  children?: (values: FormValues) => ReactNode;
  onSubmit: (values: Record<string, string | boolean | null>, raw: FormValues) => Promise<unknown>;
  onClose: () => void;
}) {
  const t = useT();
  const [values, setValues] = useState<FormValues>(() => ({
    ...Object.fromEntries(fields.map((f) => [f.name, f.type === 'check' ? false : f.type === 'select' ? (f.options?.[0]?.[0] ?? '') : ''])),
    ...initial,
  }));
  const save = useSave();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save.run(() => onSubmit(cleanValues(values), values));
  };
  return (
    <Modal title={title} onClose={() => !save.busy && onClose()} wide={wide}>
      <form className="form" onSubmit={submit}>
        {intro && <div className="muted" style={{ marginBottom: '0.8rem' }}>{intro}</div>}
        <ErrorBanner message={save.message} />
        <FormFields fields={fields} values={values} set={(n, v) => setValues((x) => ({ ...x, [n]: v }))} errorOf={save.field} />
        {children?.(values)}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose} disabled={save.busy}>
            {t('Cancel')}
          </button>
          <button className={'btn ' + (danger ? 'btn-danger' : 'btn-primary')} disabled={save.busy}>
            {save.busy ? t('Saving…') : (submitLabel ?? t('Save'))}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Asks before something that cannot be taken back. */
export function ConfirmModal({ title, text, confirmLabel, onConfirm, onClose, danger = true }: { title: string; text: ReactNode; confirmLabel: string; onConfirm: () => Promise<unknown>; onClose: () => void; danger?: boolean }) {
  return <FormModal title={title} fields={[]} intro={text} submitLabel={confirmLabel} danger={danger} onSubmit={onConfirm} onClose={onClose} />;
}

// ------------------------------------------------------------------ Menus

/** Closes a popover on an outside click or Escape. */
export function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && closeRef.current();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current();
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return ref;
}

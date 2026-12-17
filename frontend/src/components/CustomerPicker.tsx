import { useEffect, useState } from 'react';
import { api, errorMessage } from '../api/client';
import type { Customer, Page } from '../api/types';
import { useDebounced } from '../lib/useAsync';
import { useAuth } from '../auth/AuthContext';
import { useT } from '../i18n/I18nProvider';
import { ErrorBanner, Field, Modal } from './ui';

export default function CustomerPicker({
  value,
  onChange,
}: {
  value: Customer | null;
  onChange: (c: Customer | null) => void;
}) {
  const t = useT();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Customer[]>([]);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const dq = useDebounced(q, 250);

  useEffect(() => {
    if (!open) return;
    api.get<Page<Customer>>('/api/customers', { q: dq, size: 8 }).then((p) => setResults(p.content), () => setResults([]));
  }, [dq, open]);

  if (value) {
    return (
      <div className="customer-chip">
        <span>
          {t('Customer:')} <strong>{value.name}</strong>
          {value.phone ? ` · ${value.phone}` : ''}
        </span>
        <button className="btn btn-small" onClick={() => onChange(null)}>
          {t('Walk-in')}
        </button>
      </div>
    );
  }
  return (
    <div className="customer-picker">
      <input
        placeholder={t('Walk-in customer · search to attach one')}
        value={q}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => setQ(e.target.value)}
      />
      {open && (
        <div className="dropdown">
          {results.map((c) => (
            <button key={c.id} className="dropdown-item" onMouseDown={() => (onChange(c), setQ(''))}>
              {c.name} <span className="muted">{c.phone ?? c.email ?? ''}</span>
            </button>
          ))}
          <button className="dropdown-item accent" onMouseDown={() => setAdding(true)}>
            + {t('New customer')}{q ? `: ${q}` : ''}
          </button>
        </div>
      )}
      {adding && (
        <NewCustomerModal
          initialName={q}
          onClose={() => setAdding(false)}
          onCreated={(c) => {
            setAdding(false);
            setQ('');
            onChange(c);
          }}
        />
      )}
    </div>
  );
}

export function NewCustomerModal({
  initialName = '',
  customer,
  onClose,
  onCreated,
}: {
  initialName?: string;
  customer?: Customer;
  onClose: () => void;
  onCreated: (c: Customer) => void;
}) {
  const t = useT();
  const [form, setForm] = useState({
    name: customer?.name ?? initialName,
    phone: customer?.phone ?? '',
    email: customer?.email ?? '',
    notes: customer?.notes ?? '',
  });
  const { can } = useAuth();
  const canGrantCredit = can('OWNER', 'MANAGER');
  const [allowCredit, setAllowCredit] = useState(customer?.creditLimit !== undefined && customer?.creditLimit !== null);
  const [creditLimit, setCreditLimit] = useState(customer?.creditLimit != null ? String(customer.creditLimit) : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  return (
    <Modal title={customer ? t('Edit customer') : t('New customer')} onClose={onClose}>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          const body = { ...form, creditLimit: canGrantCredit && allowCredit ? creditLimit || '0' : null };
          try {
            onCreated(
              customer
                ? await api.put<Customer>(`/api/customers/${customer.id}`, body)
                : await api.post<Customer>('/api/customers', body),
            );
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <ErrorBanner message={error} />
        <Field label={t('Name')}>
          <input value={form.name} onChange={set('name')} required maxLength={150} autoFocus />
        </Field>
        <div className="grid-2">
          <Field label={t('Phone (optional)')}>
            <input value={form.phone} onChange={set('phone')} maxLength={50} />
          </Field>
          <Field label={t('Email (optional)')}>
            <input type="email" value={form.email} onChange={set('email')} maxLength={254} />
          </Field>
        </div>
        <Field label={t('Notes (optional)')}>
          <input value={form.notes} onChange={set('notes')} maxLength={500} />
        </Field>
        {canGrantCredit && (
          <>
            <label className="check">
              <input type="checkbox" checked={allowCredit} onChange={(e) => setAllowCredit(e.target.checked)} />{' '}
              {t('Allow this customer to buy on credit (pay later)')}
            </label>
            {allowCredit && (
              <Field label={t('Credit limit')} hint={t('The most this customer may owe at any time')}>
                <input type="number" min="0" step="0.01" inputMode="decimal" value={creditLimit} onChange={(e) => setCreditLimit(e.target.value)} required />
              </Field>
            )}
          </>
        )}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? t('Saving…') : t('Save customer')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

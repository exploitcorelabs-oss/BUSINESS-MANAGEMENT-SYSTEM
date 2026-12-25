import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { Customer, Page } from '../api/types';
import { useAsync, useDebounced } from '../lib/useAsync';
import { useAuth } from '../auth/AuthContext';
import { useT } from '../i18n/I18nProvider';
import Icon from './Icon';
import { FormModal, type FormValues } from './ui';

export default function CustomerPicker({
  value,
  onChange,
  required,
}: {
  value: Customer | null;
  onChange: (c: Customer | null) => void;
  /** For documents that always belong to a customer; without it, leaving it empty means a walk-in. */
  required?: boolean;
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
          <strong>{value.name}</strong>
          {value.phone ? ` · ${value.phone}` : ''}
        </span>
        <button type="button" className="icon-btn" onClick={() => onChange(null)} aria-label={required ? t('Choose another customer') : t('Change to walk-in customer')}>
          <Icon name="close" size={16} />
        </button>
      </div>
    );
  }
  return (
    <div className="customer-picker">
      <input
        placeholder={required ? t('Search customers by name or phone') : t('Walk-in customer · search to attach one')}
        aria-label={t('Customer')}
        value={q}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => setQ(e.target.value)}
      />
      {open && (
        <div className="dropdown">
          {results.map((c) => (
            <button type="button" key={c.id} className="dropdown-item" onMouseDown={() => (onChange(c), setQ(''))}>
              {c.name} <span className="muted">{c.phone ?? c.email ?? ''}</span>
            </button>
          ))}
          <button type="button" className="dropdown-item accent" onMouseDown={() => setAdding(true)}>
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

/** Adds a customer or changes one. Credit is set only by people who may manage customers. */
export function NewCustomerModal({ initialName = '', customer, onClose, onCreated }: { initialName?: string; customer?: Customer; onClose: () => void; onCreated: (c: Customer) => void }) {
  const t = useT();
  const { has } = useAuth();
  const manage = has('CUSTOMERS_MANAGE');
  const segments = useAsync(() => (manage ? api.get<{ name: string }[]>('/api/customers/segments') : Promise.resolve([])), [manage]);
  const looksLikePhone = /^[+\d][\d\s-]{5,}$/.test(initialName);
  return (
    <FormModal
      key={segments.data ? 'ready' : 'loading'}
      title={customer ? t('Edit customer') : t('New customer')}
      submitLabel={customer ? t('Save') : t('Add customer')}
      initial={{
        name: customer?.name ?? (looksLikePhone ? '' : initialName),
        phone: customer?.phone ?? (looksLikePhone ? initialName : ''),
        email: customer?.email ?? '',
        company: customer?.company ?? '',
        address: customer?.address ?? '',
        taxNumber: customer?.taxNumber ?? '',
        segment: customer?.segment ?? '',
        notes: customer?.notes ?? '',
        allowCredit: customer?.creditLimit != null,
        creditLimit: customer?.creditLimit != null ? String(customer.creditLimit) : '',
      }}
      fields={[
        { name: 'name', label: t('Name'), required: true, half: true },
        { name: 'phone', label: t('Phone'), type: 'tel', half: true, maxLength: 50 },
        { name: 'email', label: t('Email'), type: 'email', half: true, maxLength: 254 },
        { name: 'company', label: t('Company'), half: true },
        { name: 'address', label: t('Address'), maxLength: 300 },
        { name: 'taxNumber', label: t('Tax number'), half: true, maxLength: 60 },
        ...(manage ? [{ name: 'segment', label: t('Group'), type: 'combo' as const, half: true, maxLength: 40, suggestions: (segments.data ?? []).map((s) => s.name), hint: t('For example Wholesale or VIP') }] : []),
        { name: 'notes', label: t('Notes') },
        ...(manage
          ? [
              { name: 'allowCredit', label: t('Allow this customer to buy on credit'), type: 'check' as const },
              { name: 'creditLimit', label: t('Credit limit'), type: 'money' as const, required: true, half: true, hint: t('The most they may owe at any time'), show: (v: FormValues) => !!v.allowCredit },
            ]
          : []),
      ]}
      onClose={onClose}
      onSubmit={async ({ allowCredit, creditLimit, ...v }) => {
        const body = { ...v, creditLimit: allowCredit ? creditLimit : null };
        onCreated(customer ? await api.put<Customer>(`/api/customers/${customer.id}`, body) : await api.post<Customer>('/api/customers', body));
      }}
    />
  );
}

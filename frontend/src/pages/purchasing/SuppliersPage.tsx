import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import type { Supplier } from '../../api/types';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import SupplierForm from '../../components/SupplierForm';
import { DataState, DataTable, Empty, PageHead, SearchBox, StatusPill } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { money } from '../../lib/format';
import { useAsync, useDebounced } from '../../lib/useAsync';

export default function SuppliersPage() {
  const t = useT();
  const { has } = useAuth();
  const navigate = useNavigate();
  const fmt = money(useBusiness());
  const [q, setQ] = useState('');
  const [inactive, setInactive] = useState(false);
  const [adding, setAdding] = useState(false);
  const dq = useDebounced(q);
  const list = useAsync(() => api.get<Supplier[]>('/api/suppliers', { q: dq, includeInactive: inactive }), [dq, inactive]);
  return (
    <div>
      <PageHead title={t('Suppliers')}>
        {has('PURCHASING') && (
          <button className="btn btn-primary" onClick={() => setAdding(true)}>
            <Icon name="plus" size={16} /> {t('Add supplier')}
          </button>
        )}
      </PageHead>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder={t('Search by name or phone')} />
        <label className="check">
          <input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} /> {t('Show inactive')}
        </label>
      </div>
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.length === 0} empty={<Empty icon="truck" title={t('No suppliers here')} />}>
        {(d) => (
          <DataTable
            rows={d}
            rowKey={(s) => s.id}
            to={(s) => `/suppliers/${s.id}`}
            cols={[
              {
                head: t('Name'),
                main: true,
                cell: (s) => (
                  <>
                    {s.name} {!s.active && <StatusPill tone="muted">{t('Inactive')}</StatusPill>}
                  </>
                ),
              },
              { head: t('Contact person'), cell: (s) => s.contactPerson, bare: true },
              { head: t('Phone'), cell: (s) => s.phone, bare: true },
              { head: t('Open orders'), cell: (s) => s.openOrders || '', num: true },
              { head: t('Pay within'), cell: (s) => t('{n} days', { n: s.paymentDays }), num: true },
              { head: t('You owe'), cell: (s) => (s.balance > 0 ? fmt(s.balance) : s.balance < 0 ? <span className="muted">{t('{amount} in credit', { amount: fmt(-s.balance) })}</span> : ''), num: true, side: true },
            ]}
          />
        )}
      </DataState>
      {adding && <SupplierForm onClose={() => setAdding(false)} onSaved={(s) => navigate(`/suppliers/${s.id}`)} />}
    </div>
  );
}

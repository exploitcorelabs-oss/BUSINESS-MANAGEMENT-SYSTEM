import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import type { Customer, Page } from '../../api/types';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import { NewCustomerModal } from '../../components/CustomerPicker';
import Icon from '../../components/Icon';
import { DataState, DataTable, Empty, PageHead, Pagination, SearchBox } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { money } from '../../lib/format';
import { useAsync, useDebounced } from '../../lib/useAsync';

export default function CustomersPage() {
  const t = useT();
  const { has } = useAuth();
  const navigate = useNavigate();
  const fmt = money(useBusiness());
  const [q, setQ] = useState('');
  const [segment, setSegment] = useState('');
  const [owing, setOwing] = useState(false);
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const dq = useDebounced(q);
  const manage = has('CUSTOMERS_MANAGE');
  const segments = useAsync(() => (manage ? api.get<{ name: string; customers: number }[]>('/api/customers/segments') : Promise.resolve([])), [manage]);
  const list = useAsync(() => api.get<Page<Customer>>('/api/customers', { q: dq, segment, owing, page, size: 25 }), [dq, segment, owing, page]);
  return (
    <div>
      <PageHead title={t('Customers')}>
        <button className="btn btn-primary" onClick={() => setAdding(true)}>
          <Icon name="plus" size={16} /> {t('Add customer')}
        </button>
      </PageHead>
      <div className="toolbar">
        <SearchBox value={q} onChange={(v) => (setQ(v), setPage(0))} placeholder={t('Search by name, phone or email')} />
        {(segments.data ?? []).length > 0 && (
          <select value={segment} aria-label={t('Group')} onChange={(e) => (setSegment(e.target.value), setPage(0))}>
            <option value="">{t('Every group')}</option>
            {segments.data!.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name} ({s.customers})
              </option>
            ))}
          </select>
        )}
        <label className="check">
          <input type="checkbox" checked={owing} onChange={(e) => (setOwing(e.target.checked), setPage(0))} /> {t('Owes money')}
        </label>
      </div>
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.content.length === 0} empty={<Empty icon="people" title={t('No customers here')}>{t('Sales can be made without a customer. Add one to give credit, send invoices or keep their history.')}</Empty>}>
        {(d) => (
          <>
            <DataTable
              rows={d.content}
              rowKey={(c) => c.id}
              to={(c) => `/customers/${c.id}`}
              cols={[
                {
                  head: t('Name'),
                  main: true,
                  cell: (c) => (
                    <>
                      {c.name}
                      {c.company && <span className="sub">{c.company}</span>}
                    </>
                  ),
                },
                { head: t('Phone'), cell: (c) => c.phone ?? '', bare: true },
                { head: t('Email'), cell: (c) => c.email ?? '', bare: true },
                { head: t('Group'), cell: (c) => c.segment && <span className="tag">{c.segment}</span>, bare: true },
                { head: t('Credit limit'), cell: (c) => (c.creditLimit != null ? fmt(c.creditLimit) : ''), num: true },
                {
                  head: t('Owes'),
                  num: true,
                  side: true,
                  cell: (c) => (c.balance > 0 ? <span className={c.creditLimit != null && c.balance > c.creditLimit ? 'text-bad' : ''}>{fmt(c.balance)}</span> : c.balance < 0 ? <span className="muted">{t('{amount} in credit', { amount: fmt(-c.balance) })}</span> : ''),
                },
              ]}
            />
            <Pagination page={d} onPage={setPage} />
          </>
        )}
      </DataState>
      {adding && <NewCustomerModal onClose={() => setAdding(false)} onCreated={(c) => navigate(`/customers/${c.id}`)} />}
    </div>
  );
}

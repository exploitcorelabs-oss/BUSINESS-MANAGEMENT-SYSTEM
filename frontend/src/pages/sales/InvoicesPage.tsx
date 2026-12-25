import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { Page } from '../../api/types';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import { DataState, DataTable, Empty, Figure, Figures, PageHead, Pagination, SearchBox, StatusPill, Tabs } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDate, formatDay, money } from '../../lib/format';
import { billStates, toneOf } from '../../lib/labels';
import { useAsync, useDebounced } from '../../lib/useAsync';

interface InvoiceRow {
  id: number;
  number: string;
  createdAt: string;
  dueDate: string;
  total: number;
  openAmount: number;
  state: string;
  customerName: string;
  userName: string;
}
export interface OpenSummary {
  openAmount: number;
  openCount: number;
  overdueAmount: number;
  overdueCount: number;
  dueSoonAmount: number;
}

export default function InvoicesPage() {
  const t = useT();
  const { has } = useAuth();
  const business = useBusiness();
  const fmt = money(business);
  const [params, setParams] = useSearchParams();
  const state = params.get('state') ?? '';
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const dq = useDebounced(q);
  const summary = useAsync(() => api.get<OpenSummary>('/api/invoices/summary'), []);
  const list = useAsync(() => api.get<Page<InvoiceRow>>('/api/invoices', { state, q: dq, page, size: 25 }), [state, dq, page]);
  return (
    <div>
      <PageHead title={t('Invoices')} text={t('Sales to customers who pay later.')}>
        {has('SALES_DOCUMENTS') && (
          <Link className="btn btn-primary" to="/invoices/new">
            <Icon name="plus" size={16} /> {t('New invoice')}
          </Link>
        )}
      </PageHead>
      {summary.data && (
        <Figures>
          <Figure label={t('Unpaid')} value={fmt(summary.data.openAmount)} note={t('{n} invoices', { n: summary.data.openCount })} />
          <Figure label={t('Overdue')} value={fmt(summary.data.overdueAmount)} tone={summary.data.overdueAmount > 0 ? 'bad' : undefined} note={t('{n} invoices', { n: summary.data.overdueCount })} />
          <Figure label={t('Due in the next 7 days')} value={fmt(summary.data.dueSoonAmount)} />
        </Figures>
      )}
      <Tabs
        value={state}
        onChange={(k) => (setParams(k ? { state: k } : {}), setPage(0))}
        items={[
          { key: '', label: t('All') },
          { key: 'OPEN', label: t('Unpaid') },
          { key: 'OVERDUE', label: t('Overdue') },
          { key: 'PAID', label: t('Paid') },
        ]}
      />
      <div className="toolbar">
        <SearchBox value={q} onChange={(v) => (setQ(v), setPage(0))} placeholder={t('Search by number or customer')} />
      </div>
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.content.length === 0} empty={<Empty icon="invoice" title={t('No invoices here')}>{t('Invoice a customer when they take goods now and pay later.')}</Empty>}>
        {(d) => (
          <>
            <DataTable
              rows={d.content}
              rowKey={(r) => r.id}
              to={(r) => `/sales/${r.id}`}
              cols={[
                { head: t('Number'), cell: (r) => <span className="mono">{r.number}</span>, main: true },
                { head: t('Customer'), cell: (r) => r.customerName, bare: true },
                { head: t('Date'), cell: (r) => formatDay(r.createdAt, business.timezone), bare: true },
                { head: t('Due'), cell: (r) => formatDate(r.dueDate) },
                { head: t('Status'), cell: (r) => <StatusPill tone={toneOf(r.state)}>{t(billStates[r.state])}</StatusPill>, bare: true },
                { head: t('Total'), cell: (r) => fmt(r.total), num: true },
                { head: t('Still to pay'), cell: (r) => (r.openAmount > 0 ? fmt(r.openAmount) : <span className="muted">{fmt(0)}</span>), num: true, side: true },
              ]}
            />
            <Pagination page={d} onPage={setPage} />
          </>
        )}
      </DataState>
    </div>
  );
}

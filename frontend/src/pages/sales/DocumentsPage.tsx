import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import type { Page } from '../../api/types';
import { useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import { DataState, DataTable, Empty, PageHead, Pagination, SearchBox, StatusPill } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDate, money } from '../../lib/format';
import { documentStatuses, toneOf } from '../../lib/labels';
import { useAsync, useDebounced } from '../../lib/useAsync';

export interface DocRow {
  id: number;
  type: 'QUOTE' | 'ORDER';
  number: string;
  status: string;
  issueDate: string;
  dueDate?: string;
  total: number;
  customerId: number;
  customerName: string;
}

export default function DocumentsPage({ kind }: { kind: 'QUOTE' | 'ORDER' }) {
  const t = useT();
  const fmt = money(useBusiness());
  const quote = kind === 'QUOTE';
  const base = quote ? '/quotes' : '/orders';
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const dq = useDebounced(q);
  const list = useAsync(() => api.get<Page<DocRow>>('/api/sales-documents', { type: kind, status, q: dq, page, size: 25 }), [kind, status, dq, page]);
  const statuses = quote ? ['DRAFT', 'SENT', 'ACCEPTED', 'DECLINED', 'CONVERTED', 'CANCELLED'] : ['CONFIRMED', 'CONVERTED', 'CANCELLED'];
  return (
    <div>
      <PageHead title={quote ? t('Quotations') : t('Customer orders')} text={quote ? t('Prices you offered. Turn an accepted one into an order or invoice.') : t('What customers have ordered and you still have to deliver.')}>
        <Link className="btn btn-primary" to={base + '/new'}>
          <Icon name="plus" size={16} /> {quote ? t('New quotation') : t('New order')}
        </Link>
      </PageHead>
      <div className="toolbar">
        <SearchBox value={q} onChange={(v) => (setQ(v), setPage(0))} placeholder={t('Search by number or customer')} />
        <select value={status} aria-label={t('Status')} onChange={(e) => (setStatus(e.target.value), setPage(0))}>
          <option value="">{t('Any status')}</option>
          <option value="OPEN">{t('Still open')}</option>
          {statuses.map((s) => (
            <option key={s} value={s}>
              {t(documentStatuses[s])}
            </option>
          ))}
        </select>
      </div>
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.content.length === 0} empty={<Empty icon="note" title={quote ? t('No quotations here') : t('No orders here')}>{quote ? t('Write one when a customer asks what something will cost.') : t('Take one when a customer wants goods later.')}</Empty>}>
        {(d) => (
          <>
            <DataTable
              rows={d.content}
              rowKey={(r) => r.id}
              to={(r) => `${base}/${r.id}`}
              cols={[
                { head: t('Number'), cell: (r) => <span className="mono">{r.number}</span>, main: true },
                { head: t('Customer'), cell: (r) => r.customerName, bare: true },
                { head: t('Date'), cell: (r) => formatDate(r.issueDate), bare: true },
                { head: quote ? t('Valid until') : t('Wanted by'), cell: (r) => formatDate(r.dueDate) },
                { head: t('Status'), cell: (r) => <StatusPill tone={toneOf(r.status)}>{t(documentStatuses[r.status])}</StatusPill>, bare: true },
                { head: t('Total'), cell: (r) => fmt(r.total), num: true, side: true },
              ]}
            />
            <Pagination page={d} onPage={setPage} />
          </>
        )}
      </DataState>
    </div>
  );
}

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import type { Page, PurchaseOrder } from '../../api/types';
import { useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import { DataState, DataTable, Empty, PageHead, Pagination, StatusPill } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDate, formatDay, money, todayIn } from '../../lib/format';
import { optionsOf, purchaseStatuses, toneOf } from '../../lib/labels';
import { useAsync } from '../../lib/useAsync';

export default function OrdersPage() {
  const t = useT();
  const business = useBusiness();
  const fmt = money(business);
  const today = todayIn(business.timezone);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(0);
  const list = useAsync(() => api.get<Page<PurchaseOrder>>('/api/purchase-orders', { status, page, size: 25 }), [status, page]);
  return (
    <div>
      <PageHead title={t('Purchase orders')}>
        <Link className="btn" to="/purchasing/reorder">
          {t('What to reorder')}
        </Link>
        <Link className="btn btn-primary" to="/purchasing/new">
          <Icon name="plus" size={16} /> {t('New order')}
        </Link>
      </PageHead>
      <div className="toolbar">
        <select value={status} aria-label={t('Status')} onChange={(e) => (setStatus(e.target.value), setPage(0))}>
          <option value="">{t('Any status')}</option>
          {optionsOf(purchaseStatuses, t).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.content.length === 0} empty={<Empty icon="truck" title={t('No purchase orders here')}>{t('Order from a supplier, then receive the goods against the order so stock and what you owe stay right.')}</Empty>}>
        {(d) => (
          <>
            <DataTable
              rows={d.content}
              rowKey={(o) => o.id}
              to={(o) => `/purchasing/${o.id}`}
              cols={[
                { head: t('Number'), cell: (o) => <span className="mono">{o.poNumber}</span>, main: true },
                { head: t('Supplier'), cell: (o) => o.supplierName, bare: true },
                { head: t('Ordered'), cell: (o) => formatDay(o.createdAt, business.timezone), bare: true },
                {
                  head: t('Expected'),
                  cell: (o) => o.expectedDate && <span className={o.expectedDate < today && ['ORDERED', 'PARTIALLY_RECEIVED'].includes(o.status) ? 'text-bad' : ''}>{formatDate(o.expectedDate)}</span>,
                },
                { head: t('Status'), cell: (o) => <StatusPill tone={toneOf(o.status)}>{t(purchaseStatuses[o.status])}</StatusPill>, bare: true },
                { head: t('Total'), cell: (o) => fmt(o.totalCost), num: true, side: true },
              ]}
            />
            <Pagination page={d} onPage={setPage} />
          </>
        )}
      </DataState>
    </div>
  );
}

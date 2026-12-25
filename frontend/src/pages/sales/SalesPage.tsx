import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import type { Page, PaymentMethod, SaleStatus, SaleSummary } from '../../api/types';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import { DataState, DataTable, Empty, PageHead, Pagination, SearchBox, StatusPill } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDateTime, money, paymentLabels, statusLabels } from '../../lib/format';
import { optionsOf, toneOf } from '../../lib/labels';
import { useAsync, useDebounced } from '../../lib/useAsync';

export default function SalesPage() {
  const business = useBusiness();
  const { has, uses } = useAuth();
  const t = useT();
  const fmt = money(business);
  const everyone = has('SALES_VIEW_ALL');
  const [f, setF] = useState({ receipt: '', from: '', to: '', cashierId: '', status: '' as SaleStatus | '', paymentMethod: '' as PaymentMethod | '', kind: '' });
  const [page, setPage] = useState(0);
  const receipt = useDebounced(f.receipt);
  const set = (patch: Partial<typeof f>) => (setF({ ...f, ...patch }), setPage(0));
  const staff = useAsync(() => (everyone ? api.get<{ id: number; fullName: string }[]>('/api/staff') : Promise.resolve([])), [everyone]);
  const list = useAsync(() => api.get<Page<SaleSummary>>('/api/sales', { ...f, receipt, page, size: 25 }), [receipt, f.from, f.to, f.cashierId, f.status, f.paymentMethod, f.kind, page]);

  return (
    <div>
      <PageHead title={t('Sales')} text={everyone ? undefined : t('You see the sales you made.')}>
        {has('SALES_CREATE') && uses('POS') && (
          <Link className="btn btn-primary" to="/checkout">
            <Icon name="plus" size={16} /> {t('New sale')}
          </Link>
        )}
      </PageHead>
      <div className="toolbar">
        <SearchBox value={f.receipt} onChange={(v) => set({ receipt: v })} placeholder={t('Find a receipt number')} />
        <span className="inline">
          <input type="date" aria-label={t('From')} value={f.from} max={f.to || undefined} onChange={(e) => set({ from: e.target.value })} />
          <span className="muted">{t('to')}</span>
          <input type="date" aria-label={t('To')} value={f.to} min={f.from || undefined} onChange={(e) => set({ to: e.target.value })} />
        </span>
        <select value={f.status} aria-label={t('Status')} onChange={(e) => set({ status: e.target.value as SaleStatus | '' })}>
          <option value="">{t('Any status')}</option>
          {optionsOf(statusLabels, t).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <select value={f.paymentMethod} aria-label={t('Paid by')} onChange={(e) => set({ paymentMethod: e.target.value as PaymentMethod | '' })}>
          <option value="">{t('Any payment')}</option>
          {optionsOf(paymentLabels, t).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        {everyone && (
          <select value={f.cashierId} aria-label={t('Sold by')} onChange={(e) => set({ cashierId: e.target.value })}>
            <option value="">{t('Everyone')}</option>
            {(staff.data ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName}
              </option>
            ))}
          </select>
        )}
      </div>
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.content.length === 0} empty={<Empty icon="receipt" title={t('No sales match')}>{t('Change the filters, or make a sale at the point of sale.')}</Empty>}>
        {(data) => (
          <>
            <DataTable
              rows={data.content}
              rowKey={(s) => s.id}
              to={(s) => `/sales/${s.id}`}
              cols={[
                { head: t('Receipt'), cell: (s) => <span className="mono">{s.receiptNumber}</span>, main: true },
                { head: t('When'), cell: (s) => formatDateTime(s.createdAt, business.timezone), bare: true },
                { head: t('Customer'), cell: (s) => s.customerName ?? <span className="muted">{t('Walk-in')}</span>, bare: true },
                everyone && { head: t('Sold by'), cell: (s) => s.cashierName },
                { head: t('Paid by'), cell: (s) => s.paymentMethods.map((m) => t(paymentLabels[m])).join(', '), bare: true },
                {
                  head: t('Status'),
                  cell: (s) => (
                    <>
                      <StatusPill tone={toneOf(s.status)}>{t(statusLabels[s.status])}</StatusPill> {s.kind === 'INVOICE' && <span className="tag">{t('Invoice')}</span>}
                    </>
                  ),
                  bare: true,
                },
                { head: t('Refunded'), cell: (s) => (s.refundedTotal > 0 ? fmt(s.refundedTotal) : ''), num: true },
                { head: t('Total'), cell: (s) => fmt(s.total), num: true, side: true },
              ]}
            />
            <Pagination page={data} onPage={setPage} />
          </>
        )}
      </DataState>
    </div>
  );
}

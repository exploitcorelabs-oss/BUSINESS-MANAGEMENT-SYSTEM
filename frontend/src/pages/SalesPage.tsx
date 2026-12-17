import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { Page, PaymentMethod, SaleStatus, SaleSummary } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import { DataState, Pagination, StatusPill } from '../components/ui';
import { useT } from '../i18n/I18nProvider';
import { formatDateTime, money, paymentLabels, statusLabels } from '../lib/format';
import { useAsync, useDebounced } from '../lib/useAsync';

export default function SalesPage() {
  const business = useBusiness();
  const { can } = useAuth();
  const t = useT();
  const fmt = money(business);
  const [receipt, setReceipt] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [cashierId, setCashierId] = useState('');
  const [method, setMethod] = useState<PaymentMethod | ''>('');
  const [status, setStatus] = useState<SaleStatus | ''>('');
  const [page, setPage] = useState(0);
  const dReceipt = useDebounced(receipt);
  const isManager = can('OWNER', 'MANAGER');
  const staff = useAsync(
    () => (isManager ? api.get<{ id: number; fullName: string }[]>('/api/staff') : Promise.resolve([])),
    [isManager],
  );
  const sales = useAsync(
    () =>
      api.get<Page<SaleSummary>>('/api/sales', {
        receipt: dReceipt,
        from,
        to,
        cashierId,
        paymentMethod: method,
        status,
        page,
        size: 25,
      }),
    [dReceipt, from, to, cashierId, method, status, page],
  );
  const reset = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    setPage(0);
  };
  const cashierOptions = (staff.data ?? []).map((u) => ({ id: u.id, name: u.fullName }));

  return (
    <div>
      <div className="page-head">
        <h1>{t('Sales history')}</h1>
        {!isManager && <span className="muted">{t('Showing your sales')}</span>}
      </div>
      <div className="toolbar wrap">
        <input placeholder={t('Receipt number')} value={receipt} onChange={(e) => reset(setReceipt)(e.target.value)} />
        <label className="inline">
          {t('From')} <input type="date" value={from} onChange={(e) => reset(setFrom)(e.target.value)} />
        </label>
        <label className="inline">
          {t('To')} <input type="date" value={to} onChange={(e) => reset(setTo)(e.target.value)} />
        </label>
        {isManager && (
          <select value={cashierId} onChange={(e) => reset(setCashierId)(e.target.value)}>
            <option value="">{t('All cashiers')}</option>
            {cashierOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
        <select value={method} onChange={(e) => reset(setMethod)(e.target.value as PaymentMethod | '')}>
          <option value="">{t('Any payment')}</option>
          {(Object.keys(paymentLabels) as PaymentMethod[]).map((m) => (
            <option key={m} value={m}>
              {t(paymentLabels[m])}
            </option>
          ))}
        </select>
        <select value={status} onChange={(e) => reset(setStatus)(e.target.value as SaleStatus | '')}>
          <option value="">{t('Any status')}</option>
          {(Object.keys(statusLabels) as SaleStatus[]).map((s) => (
            <option key={s} value={s}>
              {t(statusLabels[s])}
            </option>
          ))}
        </select>
      </div>
      <DataState {...sales} onRetry={sales.reload} isEmpty={(d) => d.content.length === 0} empty={t('No sales match these filters.')}>
        {(data) => (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('Receipt')}</th>
                    <th>{t('Date')}</th>
                    <th>{t('Cashier')}</th>
                    <th>{t('Customer')}</th>
                    <th>{t('Payment')}</th>
                    <th>{t('Status')}</th>
                    <th className="num">{t('Total')}</th>
                    <th className="num">{t('Refunded')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.content.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <Link to={`/sales/${s.id}`} className="mono">
                          {s.receiptNumber}
                        </Link>
                      </td>
                      <td>{formatDateTime(s.createdAt, business.timezone)}</td>
                      <td>{s.cashierName}</td>
                      <td>{s.customerName ?? <span className="muted">{t('Walk-in')}</span>}</td>
                      <td>{s.paymentMethods.map((m) => t(paymentLabels[m])).join(', ')}</td>
                      <td>
                        <StatusPill tone={s.status === 'COMPLETED' ? 'ok' : s.status === 'REFUNDED' ? 'bad' : 'warn'}>
                          {t(statusLabels[s.status])}
                        </StatusPill>
                      </td>
                      <td className="num">{fmt(s.total)}</td>
                      <td className="num">{s.refundedTotal > 0 ? fmt(s.refundedTotal) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={data} onPage={setPage} />
          </>
        )}
      </DataState>
    </div>
  );
}

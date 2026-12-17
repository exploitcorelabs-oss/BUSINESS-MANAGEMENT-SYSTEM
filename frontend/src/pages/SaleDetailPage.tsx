import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import type { PaymentMethod, SaleDetail } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import Receipt from '../components/Receipt';
import { DataState, ErrorBanner, Field, Modal, StatusPill } from '../components/ui';
import { useT } from '../i18n/I18nProvider';
import { formatDateTime, money, paymentLabels, statusLabels } from '../lib/format';
import { fromCents, toCents } from '../lib/money';
import { useAsync } from '../lib/useAsync';

export default function SaleDetailPage() {
  const { id } = useParams();
  const business = useBusiness();
  const { can } = useAuth();
  const t = useT();
  const taxLabel = t(business.taxLabel);
  const fmt = money(business);
  const sale = useAsync(() => api.get<SaleDetail>(`/api/sales/${id}`), [id]);
  const [refunding, setRefunding] = useState(false);
  const [printing, setPrinting] = useState(false);

  return (
    <DataState {...sale} onRetry={sale.reload}>
      {(s) => (
        <div>
          <div className="page-head no-print">
            <div>
              <Link to="/sales" className="muted">
                ← {t('Sales')}
              </Link>
              <h1>
                {t('Receipt')} <span className="mono">{s.receiptNumber}</span>{' '}
                <StatusPill tone={s.status === 'COMPLETED' ? 'ok' : s.status === 'REFUNDED' ? 'bad' : 'warn'}>{t(statusLabels[s.status])}</StatusPill>
              </h1>
            </div>
            <div className="actions">
              <button className="btn" onClick={() => setPrinting(true)}>
                {t('Print receipt')}
              </button>
              {can('OWNER', 'MANAGER') && s.status !== 'REFUNDED' && (
                <button className="btn btn-danger" onClick={() => setRefunding(true)}>
                  {t('Refund / return')}
                </button>
              )}
            </div>
          </div>
          <div className="grid-2 no-print">
            <div className="card">
              <h2>{t('Details')}</h2>
              <dl className="kv">
                <dt>{t('Date')}</dt>
                <dd>{formatDateTime(s.createdAt, business.timezone)}</dd>
                <dt>{t('Cashier')}</dt>
                <dd>{s.cashierName}</dd>
                <dt>{t('Customer')}</dt>
                <dd>{s.customerName ?? t('Walk-in')}</dd>
                <dt>{t('Subtotal')}</dt>
                <dd>{fmt(s.subtotal)}</dd>
                <dt>{t('Discounts')}</dt>
                <dd>{fmt(s.discountTotal)}</dd>
                <dt>{taxLabel}</dt>
                <dd>
                  {fmt(s.taxTotal)} {s.pricesIncludeTax && <span className="muted">({t('included in prices')})</span>}
                </dd>
                <dt>{t('Total')}</dt>
                <dd className="strong">{fmt(s.total)}</dd>
                <dt>{t('Tendered / change')}</dt>
                <dd>
                  {fmt(s.amountTendered)} / {fmt(s.changeDue)}
                </dd>
                <dt>{t('Refunded')}</dt>
                <dd>{fmt(s.refundedTotal)}</dd>
                {s.note && (
                  <>
                    <dt>{t('Note')}</dt>
                    <dd>{s.note}</dd>
                  </>
                )}
              </dl>
            </div>
            <div className="card">
              <h2>{t('Payments')}</h2>
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('Method')}</th>
                    <th>{t('Reference')}</th>
                    <th className="num">{t('Tendered')}</th>
                    <th className="num">{t('Applied')}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.payments.map((p) => (
                    <tr key={p.id}>
                      <td>{t(paymentLabels[p.method])}</td>
                      <td>{p.reference ?? ''}</td>
                      <td className="num">{fmt(p.amountTendered)}</td>
                      <td className="num">{fmt(p.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="card no-print">
            <h2>{t('Items')}</h2>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('Item')}</th>
                    <th>{t('Barcode')}</th>
                    <th className="num">{t('Unit price')}</th>
                    <th className="num">{t('Qty')}</th>
                    <th className="num">{t('Discount')}</th>
                    <th className="num">{taxLabel}</th>
                    <th className="num">{t('Line total')}</th>
                    <th className="num">{t('Refunded qty')}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.items.map((i) => (
                    <tr key={i.id}>
                      <td>{i.productName}</td>
                      <td className="mono">{i.barcode ?? ''}</td>
                      <td className="num">{fmt(i.unitPrice)}</td>
                      <td className="num">{i.quantity}</td>
                      <td className="num">{fmt(i.discountAmount)}</td>
                      <td className="num">
                        {fmt(i.taxAmount)} <span className="muted small">({i.taxRate}%)</span>
                      </td>
                      <td className="num">{fmt(i.lineTotal)}</td>
                      <td className="num">{i.refundedQuantity || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {s.refunds.length > 0 && (
            <div className="card no-print">
              <h2>{t('Refunds')}</h2>
              {s.refunds.map((r) => (
                <div key={r.id} className="refund-block">
                  <div>
                    <strong className="mono">{r.refundNumber}</strong> · {formatDateTime(r.createdAt, business.timezone)} ·{' '}
                    {t('by {name}', { name: r.userName })} · {t(paymentLabels[r.method])} · <strong>{fmt(r.total)}</strong>
                  </div>
                  <div className="muted">{t('Reason: {reason}', { reason: r.reason })}</div>
                  <ul>
                    {r.items.map((i) => (
                      <li key={i.id}>
                        {i.quantity} × {i.productName} · {fmt(i.amount)} · {i.restocked ? t('returned to stock') : t('not restocked')}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
          {refunding && (
            <RefundModal
              sale={s}
              onClose={() => setRefunding(false)}
              onDone={() => {
                setRefunding(false);
                sale.reload();
              }}
            />
          )}
          {printing && (
            <Modal title={t('Receipt')} onClose={() => setPrinting(false)}>
              <Receipt sale={s} />
              <div className="actions no-print">
                <button className="btn btn-primary" onClick={() => window.print()} autoFocus>
                  {t('Print')}
                </button>
              </div>
            </Modal>
          )}
        </div>
      )}
    </DataState>
  );
}

function RefundModal({ sale, onClose, onDone }: { sale: SaleDetail; onClose: () => void; onDone: () => void }) {
  const business = useBusiness();
  const t = useT();
  const fmt = money(business);
  const refundable = sale.items.filter((i) => i.quantity > i.refundedQuantity);
  const [qty, setQty] = useState<Record<number, number>>({});
  const [restock, setRestock] = useState<Record<number, boolean>>({});
  const [reason, setReason] = useState('');
  const [method, setMethod] = useState<PaymentMethod>(sale.payments[0]?.method ?? 'CASH');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Estimate mirrors the server's pro-rata split; the server's figure is final.
  const estimateCents = refundable.reduce((sum, i) => {
    const q = qty[i.id] ?? 0;
    if (!q) return sum;
    const share = (n: number) => (n === i.quantity ? toCents(i.lineTotal) : Math.round((toCents(i.lineTotal) * n) / i.quantity));
    return sum + share(i.refundedQuantity + q) - share(i.refundedQuantity);
  }, 0);
  const selected = refundable.filter((i) => (qty[i.id] ?? 0) > 0);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/sales/${sale.id}/refunds`, {
        reason,
        method,
        items: selected.map((i) => ({ saleItemId: i.id, quantity: qty[i.id], restock: !!restock[i.id] })),
      });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={t('Refund items from {receipt}', { receipt: sale.receiptNumber })} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <ErrorBanner message={error} />
        <table className="table">
          <thead>
            <tr>
              <th>{t('Item')}</th>
              <th className="num">{t('Sold')}</th>
              <th className="num">{t('Already refunded')}</th>
              <th className="num">{t('Refund qty')}</th>
              <th>{t('Return to sellable stock?')}</th>
            </tr>
          </thead>
          <tbody>
            {refundable.map((i) => (
              <tr key={i.id}>
                <td>
                  {i.productName} <span className="muted small">{fmt(i.lineTotal)}</span>
                </td>
                <td className="num">{i.quantity}</td>
                <td className="num">{i.refundedQuantity}</td>
                <td className="num">
                  <input
                    className="qty-input"
                    type="number"
                    min={0}
                    max={i.quantity - i.refundedQuantity}
                    value={qty[i.id] ?? 0}
                    onChange={(e) =>
                      setQty({ ...qty, [i.id]: Math.max(0, Math.min(i.quantity - i.refundedQuantity, Math.floor(Number(e.target.value) || 0))) })
                    }
                    aria-label={t('Refund quantity for {name}', { name: i.productName })}
                  />
                </td>
                <td>
                  <label className="check">
                    <input type="checkbox" checked={!!restock[i.id]} onChange={(e) => setRestock({ ...restock, [i.id]: e.target.checked })} />
                    {t('Yes, item is sellable')}
                  </label>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="grid-2">
          <Field label={t('Reason (required)')}>
            <input value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={500} />
          </Field>
          <Field label={t('Refund paid by')} hint={method === 'CREDIT' ? t('Reduces what {name} owes', { name: sale.customerName ?? '' }) : undefined}>
            <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {(Object.keys(paymentLabels) as PaymentMethod[])
                .filter((m) => m !== 'CREDIT' || sale.customerId)
                .map((m) => (
                <option key={m} value={m}>
                  {t(paymentLabels[m])}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="due">
          {t('Refund amount')} <strong>{fmt(fromCents(estimateCents))}</strong>
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn btn-danger" disabled={busy || selected.length === 0 || !reason.trim()}>
            {busy ? t('Recording…') : t('Record refund')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

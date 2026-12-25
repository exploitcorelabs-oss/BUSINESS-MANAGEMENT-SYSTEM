import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorMessage } from '../../api/client';
import type { PaymentMethod, SaleDetail } from '../../api/types';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import Paper from '../../components/Paper';
import Receipt from '../../components/Receipt';
import ReceivePaymentModal from '../../components/ReceivePaymentModal';
import { DataState, DataTable, ErrorBanner, Field, Modal, PageHead, StatusPill, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { dayIn, formatDateTime, money, paymentLabels, statusLabels, todayIn } from '../../lib/format';
import { fromCents, toCents } from '../../lib/money';
import { useAsync } from '../../lib/useAsync';

export default function SaleDetailPage() {
  const { id } = useParams();
  const business = useBusiness();
  const { has, uses } = useAuth();
  const t = useT();
  const fmt = money(business);
  const toast = useToast();
  const sale = useAsync(() => api.get<SaleDetail>(`/api/sales/${id}`), [id]);
  const invoiceOf = sale.data?.kind === 'INVOICE' && has('CUSTOMERS_MANAGE') ? sale.data.customerId : undefined;
  // What is still open on an invoice depends on the customer's later payments, so it comes from their account.
  const account = useAsync(
    () => (invoiceOf ? api.get<{ openInvoices: { id: number; openAmount: number }[] }>(`/api/customers/${invoiceOf}/profile`) : Promise.resolve(null)),
    [invoiceOf],
  );
  const [refunding, setRefunding] = useState(false);
  const [paying, setPaying] = useState(false);
  const [printing, setPrinting] = useState(false);

  return (
    <DataState {...sale} onRetry={sale.reload}>
      {(s) => {
        const invoice = s.kind === 'INVOICE';
        const open = account.data?.openInvoices.find((i) => i.id === s.id)?.openAmount ?? 0;
        const overdue = open > 0 && !!s.dueDate && s.dueDate < todayIn(business.timezone);
        return (
          <div>
            <PageHead
              crumbs={[invoice && has('SALES_DOCUMENTS', 'ACCOUNTING') ? ['/invoices', t('Invoices')] : ['/sales', t('Sales')]]}
              title={<span className="mono">{s.receiptNumber}</span>}
              pill={
                <>
                  {invoice && account.data && <StatusPill tone={open <= 0 ? 'ok' : overdue ? 'bad' : 'warn'}>{open <= 0 ? t('Paid') : overdue ? t('Overdue') : t('Unpaid')}</StatusPill>}
                  {(!invoice || s.status !== 'COMPLETED') && <StatusPill tone={s.status === 'COMPLETED' ? 'ok' : s.status === 'REFUNDED' ? 'bad' : 'warn'}>{t(statusLabels[s.status])}</StatusPill>}
                </>
              }
              text={`${formatDateTime(s.createdAt, business.timezone)} · ${t('Served by {name}', { name: s.cashierName })}${s.branch ? ' · ' + s.branch.name : ''}`}
            >
              <button className="btn" onClick={() => (invoice ? window.print() : setPrinting(true))}>
                <Icon name="print" size={16} /> {invoice ? t('Print invoice') : t('Print receipt')}
              </button>
              {has('SALES_REFUND') && s.status !== 'REFUNDED' && (
                <button className="btn" onClick={() => setRefunding(true)}>
                  {t('Refund / return')}
                </button>
              )}
              {invoice && open > 0 && (uses('POS') || uses('INVOICING')) && (
                <button className="btn btn-primary" onClick={() => setPaying(true)}>
                  {t('Take payment')}
                </button>
              )}
            </PageHead>

            {invoice ? (
              <Paper
                business={s.business}
                branch={s.branch}
                title={t('Invoice')}
                number={s.receiptNumber}
                date={dayIn(s.createdAt, business.timezone)}
                due={s.dueDate}
                customer={s.customer}
                lines={s.items.map((i) => ({ name: i.productName, quantity: i.quantity, unitPrice: i.unitPrice, discount: i.discountAmount, total: i.lineTotal }))}
                totals={{ subtotal: s.subtotal, discount: s.discountTotal, tax: s.taxTotal, total: s.total, pricesIncludeTax: s.pricesIncludeTax }}
                note={s.note}
              >
                {s.refundedTotal > 0 && (
                  <>
                    <dt>{t('Refunded')}</dt>
                    <dd>−{fmt(s.refundedTotal)}</dd>
                  </>
                )}
                {account.data && (
                  <>
                    <dt>{t('Still to pay')}</dt>
                    <dd className="strong">{fmt(open)}</dd>
                  </>
                )}
              </Paper>
            ) : (
              <div className="split no-print">
                <section className="card">
                  <h2>{t('Items')}</h2>
                  <DataTable
                    rows={s.items}
                    rowKey={(i) => i.id}
                    cols={[
                      {
                        head: t('Item'),
                        cell: (i) => (
                          <>
                            <Link to={`/products/${i.productId}`}>{i.productName}</Link>
                            {i.barcode && <span className="sub mono">{i.barcode}</span>}
                          </>
                        ),
                        main: true,
                      },
                      { head: t('Qty'), cell: (i) => i.quantity, num: true },
                      { head: t('Unit price'), cell: (i) => fmt(i.unitPrice), num: true },
                      { head: t('Discount'), cell: (i) => (i.discountAmount > 0 ? fmt(i.discountAmount) : ''), num: true },
                      { head: t(business.taxLabel), cell: (i) => (i.taxAmount > 0 ? `${fmt(i.taxAmount)} (${i.taxRate}%)` : ''), num: true },
                      { head: t('Returned'), cell: (i) => i.refundedQuantity || '', num: true },
                      { head: t('Total'), cell: (i) => fmt(i.lineTotal), num: true, side: true },
                    ]}
                  />
                </section>
                <aside className="stack">
                  <section className="card">
                    <dl className="totals">
                      <dt>{t('Subtotal')}</dt>
                      <dd>{fmt(s.subtotal)}</dd>
                      {s.discountTotal > 0 && (
                        <>
                          <dt>{t('Discounts')}</dt>
                          <dd>−{fmt(s.discountTotal)}</dd>
                        </>
                      )}
                      <dt>
                        {t(business.taxLabel)}
                        {s.pricesIncludeTax ? ` (${t('included')})` : ''}
                      </dt>
                      <dd>{fmt(s.taxTotal)}</dd>
                      <dt className="grand">{t('Total')}</dt>
                      <dd className="grand">{fmt(s.total)}</dd>
                      {s.refundedTotal > 0 && (
                        <>
                          <dt>{t('Refunded')}</dt>
                          <dd className="text-bad">−{fmt(s.refundedTotal)}</dd>
                        </>
                      )}
                    </dl>
                  </section>
                  <section className="card">
                    <h2>{t('Payments')}</h2>
                    <ul className="plain-list">
                      {s.payments.map((p) => (
                        <li key={p.id}>
                          <span>
                            {t(paymentLabels[p.method])}
                            {p.reference && <span className="muted small" style={{ display: 'block' }}>{p.reference}</span>}
                          </span>
                          <span className="strong">{fmt(p.amountTendered)}</span>
                        </li>
                      ))}
                      {s.changeDue > 0 && (
                        <li>
                          <span>{t('Change')}</span>
                          <span>−{fmt(s.changeDue)}</span>
                        </li>
                      )}
                    </ul>
                  </section>
                  <section className="card">
                    <h2>{t('Customer')}</h2>
                    {s.customerId ? <Link to={`/customers/${s.customerId}`}>{s.customerName}</Link> : <span className="muted">{t('Walk-in')}</span>}
                    {s.note && <p className="pre-line" style={{ marginTop: '0.6rem' }}>{s.note}</p>}
                  </section>
                </aside>
              </div>
            )}

            {s.refunds.length > 0 && (
              <section className="card no-print" style={{ marginTop: '1rem' }}>
                <h2>{t('Refunds')}</h2>
                {s.refunds.map((r) => (
                  <div key={r.id} className="refund-block">
                    <div>
                      <strong className="mono">{r.refundNumber}</strong> · {formatDateTime(r.createdAt, business.timezone)} · {t('by {name}', { name: r.userName })} · {t(paymentLabels[r.method])} ·{' '}
                      <strong>{fmt(r.total)}</strong>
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
              </section>
            )}
            {refunding && (
              <RefundModal
                sale={s}
                onClose={() => setRefunding(false)}
                onDone={() => {
                  setRefunding(false);
                  sale.reload();
                  account.reload();
                  toast(t('Refund recorded'));
                }}
              />
            )}
            {paying && s.customerId && (
              <ReceivePaymentModal
                customerId={s.customerId}
                name={s.customerName ?? ''}
                owed={open}
                onClose={() => setPaying(false)}
                onDone={() => {
                  setPaying(false);
                  account.reload();
                }}
              />
            )}
            {printing && (
              <Modal title={t('Receipt')} onClose={() => setPrinting(false)}>
                <Receipt sale={s} />
                <div className="actions no-print">
                  <button className="btn btn-primary" onClick={() => window.print()}>
                    {t('Print')}
                  </button>
                </div>
              </Modal>
            )}
          </div>
        );
      }}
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

import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { PurchaseOrder } from '../../api/types';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import BillForm from '../../components/BillForm';
import Icon from '../../components/Icon';
import { DataState, DataTable, ErrorBanner, FormModal, Modal, PageHead, StatusPill, Switch, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDate, formatDateTime, money } from '../../lib/format';
import { purchaseStatuses, toneOf } from '../../lib/labels';
import { useAsync } from '../../lib/useAsync';

export default function OrderPage() {
  const { id } = useParams();
  const t = useT();
  const toast = useToast();
  const { has } = useAuth();
  const business = useBusiness();
  const fmt = money(business);
  const order = useAsync(() => api.get<PurchaseOrder>(`/api/purchase-orders/${id}`), [id]);
  const [dialog, setDialog] = useState<'receive' | 'cancel' | 'bill' | null>(null);
  const done = (message: string) => {
    setDialog(null);
    order.reload();
    toast(message);
  };
  return (
    <DataState {...order} onRetry={order.reload}>
      {(o) => {
        const open = o.status === 'ORDERED' || o.status === 'PARTIALLY_RECEIVED';
        return (
          <div>
            <PageHead crumbs={[['/purchasing', t('Purchase orders')]]} title={<span className="mono">{o.poNumber}</span>} pill={<StatusPill tone={toneOf(o.status)}>{t(purchaseStatuses[o.status])}</StatusPill>}>
              <button className="btn" onClick={() => window.print()}>
                <Icon name="print" size={16} /> {t('Print')}
              </button>
              {open && (
                <button className="btn" onClick={() => setDialog('cancel')}>
                  {o.status === 'ORDERED' ? t('Cancel order') : t('Close the rest')}
                </button>
              )}
              {o.receivedCost > 0 && has('SUPPLIER_PAYMENTS') && (
                <button className="btn" onClick={() => setDialog('bill')}>
                  {t('Record supplier invoice')}
                </button>
              )}
              {open && (
                <button className="btn btn-primary" onClick={() => setDialog('receive')}>
                  {t('Receive goods')}
                </button>
              )}
            </PageHead>
            <div className="split">
              <div className="print-sheet stack">
                <DataTable
                  rows={o.items}
                  rowKey={(i) => i.id}
                  cols={[
                    {
                      head: t('Product'),
                      main: true,
                      cell: (i) => (
                        <>
                          <Link to={`/products/${i.productId}`}>{i.productName}</Link>
                          {i.barcode && <span className="sub mono">{i.barcode}</span>}
                        </>
                      ),
                    },
                    { head: t('Ordered'), cell: (i) => i.quantityOrdered, num: true },
                    { head: t('Received'), cell: (i) => <span className={i.quantityReceived < i.quantityOrdered ? 'muted' : 'text-ok'}>{i.quantityReceived}</span>, num: true },
                    { head: t('Cost each'), cell: (i) => fmt(i.unitCost), num: true },
                    { head: t('Total'), cell: (i) => fmt(i.lineTotal), num: true, side: true },
                  ]}
                />
                <dl className="totals">
                  <div>
                    <dt>{t('Received so far')}</dt>
                    <dd>{fmt(o.receivedCost)}</dd>
                  </div>
                  <div className="grand">
                    <dt>{t('Order total')}</dt>
                    <dd>{fmt(o.totalCost)}</dd>
                  </div>
                </dl>
              </div>
              <aside className="card">
                <dl className="kv">
                  <dt>{t('Supplier')}</dt>
                  <dd>
                    <Link to={`/suppliers/${o.supplierId}`}>{o.supplierName}</Link>
                    {o.supplierPhone && <a className="small" style={{ display: 'block' }} href={`tel:${o.supplierPhone}`}>{o.supplierPhone}</a>}
                  </dd>
                  <dt>{t('Ordered')}</dt>
                  <dd>
                    {formatDateTime(o.createdAt, business.timezone)}
                    <br />
                    {o.createdByName}
                  </dd>
                  {o.branchName && (
                    <>
                      <dt>{t('Deliver to')}</dt>
                      <dd>{o.branchName}</dd>
                    </>
                  )}
                  {o.expectedDate && (
                    <>
                      <dt>{t('Expected')}</dt>
                      <dd>{formatDate(o.expectedDate)}</dd>
                    </>
                  )}
                  {o.note && (
                    <>
                      <dt>{t('Note')}</dt>
                      <dd className="pre-line">{o.note}</dd>
                    </>
                  )}
                </dl>
              </aside>
            </div>
            {dialog === 'receive' && <Receive order={o} onClose={() => setDialog(null)} onDone={() => done(t('Goods received and added to stock'))} />}
            {dialog === 'bill' && <BillForm supplierId={o.supplierId} order={o} onClose={() => setDialog(null)} onSaved={() => done(t('Supplier invoice recorded'))} />}
            {dialog === 'cancel' && (
              <FormModal
                title={o.status === 'ORDERED' ? t('Cancel this order?') : t('Close the rest of this order?')}
                intro={o.status === 'ORDERED' ? undefined : t('What you already received stays in stock. The remaining items are no longer expected.')}
                danger
                submitLabel={t('Confirm')}
                fields={[{ name: 'reason', label: t('Reason'), required: true, maxLength: 500 }]}
                onClose={() => setDialog(null)}
                onSubmit={async (v) => {
                  await api.post(`/api/purchase-orders/${o.id}/cancel`, v);
                  done(t('Order closed'));
                }}
              />
            )}
          </div>
        );
      }}
    </DataState>
  );
}

function Receive({ order, onClose, onDone }: { order: PurchaseOrder; onClose: () => void; onDone: () => void }) {
  const t = useT();
  const open = order.items.filter((i) => i.quantityReceived < i.quantityOrdered);
  const [rows, setRows] = useState(open.map((i) => ({ ...i, left: i.quantityOrdered - i.quantityReceived, quantity: String(i.quantityOrdered - i.quantityReceived), batch: '', expiry: '' })));
  const [updateCostPrices, setUpdateCosts] = useState(true);
  const [batches, setBatches] = useState(false);
  const save = useSave();
  const edit = (id: number, patch: Partial<(typeof rows)[number]>) => setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  return (
    <Modal title={t('Receive goods')} onClose={onClose} wide>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save.run(async () => {
            await api.post(`/api/purchase-orders/${order.id}/receive`, {
              updateCostPrices,
              items: rows.filter((r) => Number(r.quantity) > 0).map((r) => ({ itemId: r.id, quantity: Number(r.quantity), batchNumber: r.batch.trim() || null, expiryDate: r.expiry || null })),
            });
            onDone();
          });
        }}
      >
        <ErrorBanner message={save.message} />
        <p className="muted">{t('Enter what really arrived. Anything missing stays on the order.')}</p>
        <DataTable
          rows={rows}
          rowKey={(r) => r.id}
          cols={[
            { head: t('Product'), cell: (r) => r.productName, main: true },
            { head: t('Still expected'), cell: (r) => r.left, num: true },
            batches && { head: t('Batch number'), cell: (r) => <input value={r.batch} maxLength={60} onChange={(e) => edit(r.id, { batch: e.target.value })} aria-label={t('Batch number')} style={{ width: 120 }} /> },
            batches && { head: t('Expiry date'), cell: (r) => <input type="date" value={r.expiry} onChange={(e) => edit(r.id, { expiry: e.target.value })} aria-label={t('Expiry date')} /> },
            { head: t('Arrived'), num: true, side: true, cell: (r) => <input className="qty-input" type="number" min={0} max={r.left} step={1} required value={r.quantity} onChange={(e) => edit(r.id, { quantity: e.target.value })} aria-label={t('Quantity of {name}', { name: r.productName })} /> },
          ]}
        />
        <Switch label={t('Enter batch numbers and expiry dates')} checked={batches} onChange={setBatches} />
        <Switch label={t('Update cost prices')} text={t('Use the costs on this order as the new cost of each product.')} checked={updateCostPrices} onChange={setUpdateCosts} />
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn btn-primary" disabled={save.busy || !rows.some((r) => Number(r.quantity) > 0)}>
            {save.busy ? t('Saving…') : t('Add to stock')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

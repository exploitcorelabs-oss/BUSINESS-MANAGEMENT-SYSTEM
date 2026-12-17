import { useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api/client';
import type { Page, Product, PurchaseOrder, PurchaseOrderStatus, ReorderSuggestion, Supplier } from '../api/types';
import { useBusiness } from '../auth/AuthContext';
import { DataState, ErrorBanner, Field, Modal, Pagination, StatusPill } from '../components/ui';
import { formatDateTime, money } from '../lib/format';
import { useAsync, useDebounced } from '../lib/useAsync';
import { useT } from '../i18n/I18nProvider';

// Labels are English; shown through t().
const statusLabels: Record<PurchaseOrderStatus, string> = {
  ORDERED: 'Ordered',
  PARTIALLY_RECEIVED: 'Partly received',
  RECEIVED: 'Received',
  CANCELLED: 'Cancelled',
};
const statusTone: Record<PurchaseOrderStatus, 'ok' | 'warn' | 'bad' | 'muted'> = {
  ORDERED: 'warn',
  PARTIALLY_RECEIVED: 'warn',
  RECEIVED: 'ok',
  CANCELLED: 'muted',
};

interface DraftLine {
  productId: number;
  name: string;
  stock: number;
  quantity: string;
  unitCost: string;
}

type Tab = 'orders' | 'reorder' | 'suppliers';

export default function PurchasingPage() {
  const t = useT();
  const [tab, setTab] = useState<Tab>('orders');
  const [draft, setDraft] = useState<DraftLine[] | null>(null);
  const [ordersKey, setOrdersKey] = useState(0);
  return (
    <div>
      <div className="page-head">
        <h1>{t('Purchasing')}</h1>
        <div className="tabs">
          {(
            [
              ['orders', 'Purchase orders'],
              ['reorder', 'What to reorder'],
              ['suppliers', 'Suppliers'],
            ] as [Tab, string][]
          ).map(([key, label]) => (
            <button key={key} className={'tab' + (tab === key ? ' active' : '')} onClick={() => setTab(key)}>
              {t(label)}
            </button>
          ))}
        </div>
      </div>
      {tab === 'orders' && <Orders key={ordersKey} onNew={() => setDraft([])} />}
      {tab === 'reorder' && <Reorder onOrder={(lines) => setDraft(lines)} />}
      {tab === 'suppliers' && <Suppliers />}
      {draft && (
        <NewOrderModal
          initial={draft}
          onClose={() => setDraft(null)}
          onCreated={() => {
            setDraft(null);
            setTab('orders');
            setOrdersKey((k) => k + 1);
          }}
        />
      )}
    </div>
  );
}

function Orders({ onNew }: { onNew: () => void }) {
  const t = useT();
  const business = useBusiness();
  const fmt = money(business);
  const [status, setStatus] = useState<PurchaseOrderStatus | ''>('');
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const list = useAsync(() => api.get<Page<PurchaseOrder>>('/api/purchase-orders', { status, page, size: 25 }), [status, page]);
  return (
    <>
      <div className="toolbar">
        <select value={status} onChange={(e) => (setStatus(e.target.value as PurchaseOrderStatus | ''), setPage(0))} aria-label={t('Status')}>
          <option value="">{t('All orders')}</option>
          {(Object.keys(statusLabels) as PurchaseOrderStatus[]).map((s) => (
            <option key={s} value={s}>
              {t(statusLabels[s])}
            </option>
          ))}
        </select>
        <span className="grow" />
        <button className="btn btn-primary" onClick={onNew}>
          {t('New purchase order')}
        </button>
      </div>
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.content.length === 0} empty={t('No purchase orders yet.')}>
        {(data) => (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('Order')}</th>
                    <th>{t('Supplier')}</th>
                    <th>{t('Created')}</th>
                    <th>{t('Expected')}</th>
                    <th>{t('Status')}</th>
                    <th className="num">{t('Received')}</th>
                    <th className="num">{t('Total')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.content.map((o) => (
                    <tr key={o.id}>
                      <td className="mono">{o.poNumber}</td>
                      <td>{o.supplierName}</td>
                      <td>{formatDateTime(o.createdAt, business.timezone)}</td>
                      <td>{o.expectedDate ?? ''}</td>
                      <td>
                        <StatusPill tone={statusTone[o.status]}>{t(statusLabels[o.status])}</StatusPill>
                      </td>
                      <td className="num">{fmt(o.receivedCost)}</td>
                      <td className="num strong">{fmt(o.totalCost)}</td>
                      <td className="row-actions">
                        <button className="btn btn-small" onClick={() => setOpen(o.id)}>
                          {o.status === 'ORDERED' || o.status === 'PARTIALLY_RECEIVED' ? t('Receive') : t('View')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={data} onPage={setPage} />
          </>
        )}
      </DataState>
      {open !== null && <OrderModal id={open} onClose={() => setOpen(null)} onChanged={list.reload} />}
    </>
  );
}

function OrderModal({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const t = useT();
  const business = useBusiness();
  const fmt = money(business);
  const order = useAsync(() => api.get<PurchaseOrder>(`/api/purchase-orders/${id}`), [id]);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [updateCost, setUpdateCost] = useState(true);
  const [cancelReason, setCancelReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = async (fn: () => Promise<PurchaseOrder>) => {
    setBusy(true);
    setError(null);
    try {
      order.setData(await fn());
      setQty({});
      setCancelReason(null);
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={order.data ? `${order.data.poNumber} · ${order.data.supplierName}` : t('Purchase order')} onClose={onClose} wide>
      <DataState {...order} onRetry={order.reload}>
        {(o) => {
          const openOrder = o.status === 'ORDERED' || o.status === 'PARTIALLY_RECEIVED';
          const receiveAll = () =>
            setQty(Object.fromEntries(o.items.map((i) => [i.id, String(i.quantityOrdered - i.quantityReceived)])));
          const lines = o.items
            .map((i) => ({ itemId: i.id, quantity: Math.floor(Number(qty[i.id] || 0)) }))
            .filter((l) => l.quantity > 0);
          return (
            <div className="form">
              <p className="muted small">
                <StatusPill tone={statusTone[o.status]}>{t(statusLabels[o.status])}</StatusPill> ·{' '}
                {t('created by {name} {when}', { name: o.createdByName, when: formatDateTime(o.createdAt, business.timezone) })}
                {o.expectedDate && <> · {t('expected {date}', { date: o.expectedDate })}</>}
                {o.supplierPhone && <> · {t('supplier phone {phone}', { phone: o.supplierPhone })}</>}
              </p>
              {o.note && <p className="pre-line">{o.note}</p>}
              <ErrorBanner message={error} />
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('Product')}</th>
                    <th className="num">{t('In stock')}</th>
                    <th className="num">{t('Ordered')}</th>
                    <th className="num">{t('Received')}</th>
                    <th className="num">{t('Unit cost')}</th>
                    <th className="num">{t('Line total')}</th>
                    {openOrder && <th className="num">{t('Receive now')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {o.items.map((i) => {
                    const left = i.quantityOrdered - i.quantityReceived;
                    return (
                      <tr key={i.id}>
                        <td>
                          {i.productName}
                          {i.barcode && <div className="muted small">{i.barcode}</div>}
                        </td>
                        <td className="num">{i.currentStock}</td>
                        <td className="num">{i.quantityOrdered}</td>
                        <td className="num">{i.quantityReceived}</td>
                        <td className="num">{fmt(i.unitCost)}</td>
                        <td className="num">{fmt(i.lineTotal)}</td>
                        {openOrder && (
                          <td className="num">
                            {left > 0 ? (
                              <input
                                className="qty-input"
                                type="number"
                                min={0}
                                max={left}
                                value={qty[i.id] ?? ''}
                                placeholder="0"
                                onChange={(e) => setQty({ ...qty, [i.id]: e.target.value })}
                                aria-label={t('Receive quantity for {name}', { name: i.productName })}
                              />
                            ) : (
                              <span className="muted">{t('done')}</span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="due">
                {t('Order total')} <strong>{fmt(o.totalCost)}</strong> · {t('received so far {amount}', { amount: fmt(o.receivedCost) })}
              </div>
              {openOrder && cancelReason === null && (
                <>
                  <label className="check">
                    <input type="checkbox" checked={updateCost} onChange={(e) => setUpdateCost(e.target.checked)} />{' '}
                    {t("Update each product's cost price to the cost on this order")}
                  </label>
                  <div className="actions">
                    <button type="button" className="btn btn-ghost" onClick={() => setCancelReason('')}>
                      {t('Cancel order')}
                    </button>
                    <button type="button" className="btn" onClick={receiveAll}>
                      {t('Fill in everything')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy || lines.length === 0}
                      onClick={() => act(() => api.post(`/api/purchase-orders/${o.id}/receive`, { items: lines, updateCostPrices: updateCost }))}
                    >
                      {busy ? t('Saving…') : t('Receive into stock')}
                    </button>
                  </div>
                </>
              )}
              {openOrder && cancelReason !== null && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    act(() => api.post(`/api/purchase-orders/${o.id}/cancel`, { reason: cancelReason }));
                  }}
                >
                  <Field label={t('Why cancel? Items already received stay in stock.')}>
                    <input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} required maxLength={500} autoFocus />
                  </Field>
                  <div className="actions">
                    <button type="button" className="btn" onClick={() => setCancelReason(null)}>
                      {t('Keep order')}
                    </button>
                    <button className="btn btn-danger" disabled={busy || !cancelReason.trim()}>
                      {t('Cancel order')}
                    </button>
                  </div>
                </form>
              )}
            </div>
          );
        }}
      </DataState>
    </Modal>
  );
}

function NewOrderModal({ initial, onClose, onCreated }: { initial: DraftLine[]; onClose: () => void; onCreated: () => void }) {
  const t = useT();
  const business = useBusiness();
  const fmt = money(business);
  const suppliers = useAsync(() => api.get<Supplier[]>('/api/suppliers'), []);
  const [supplierId, setSupplierId] = useState('');
  const [expectedDate, setExpectedDate] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<DraftLine[]>(initial);
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 250);
  const [results, setResults] = useState<Product[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!dq.trim()) {
      setResults([]);
      return;
    }
    api.get<Page<Product>>('/api/products', { q: dq, size: 8 }).then((p) => setResults(p.content), () => setResults([]));
  }, [dq]);

  const add = (p: Product) => {
    if (!lines.some((l) => l.productId === p.id)) {
      setLines([...lines, { productId: p.id, name: p.name, stock: p.stockQuantity, quantity: '1', unitCost: p.costPrice != null ? String(p.costPrice) : '' }]);
    }
    setQ('');
    setResults([]);
  };
  const setLine = (id: number, patch: Partial<DraftLine>) => setLines(lines.map((l) => (l.productId === id ? { ...l, ...patch } : l)));
  const totalCents = lines.reduce((s, l) => s + Math.round(Number(l.unitCost || 0) * 100) * Math.floor(Number(l.quantity || 0)), 0);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/purchase-orders', {
        supplierId: Number(supplierId),
        expectedDate: expectedDate || null,
        note: note || null,
        items: lines.map((l) => ({ productId: l.productId, quantity: Math.floor(Number(l.quantity)), unitCost: l.unitCost || '0' })),
      });
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={t('New purchase order')} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <ErrorBanner message={error ?? suppliers.error} />
        <div className="grid-2">
          <Field label={t('Supplier')} hint={suppliers.data?.length === 0 ? t('Add a supplier on the Suppliers tab first') : undefined}>
            <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} required>
              <option value="">{t('Choose a supplier')}</option>
              {(suppliers.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('Expected delivery (optional)')}>
            <input type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />
          </Field>
        </div>
        <div className="customer-picker">
          <input placeholder={t('Search products to add by name or barcode')} value={q} onChange={(e) => setQ(e.target.value)} />
          {results.length > 0 && (
            <div className="dropdown">
              {results.map((p) => (
                <button type="button" key={p.id} className="dropdown-item" onClick={() => add(p)}>
                  {p.name} <span className="muted">{t('{n} in stock', { n: p.stockQuantity })}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        {lines.length === 0 ? (
          <div className="state empty">{t('Add the products you are ordering.')}</div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>{t('Product')}</th>
                <th className="num">{t('In stock')}</th>
                <th className="num">{t('Quantity')}</th>
                <th className="num">{t('Unit cost')}</th>
                <th className="num">{t('Line total')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.productId}>
                  <td>{l.name}</td>
                  <td className="num">{l.stock}</td>
                  <td className="num">
                    <input className="qty-input" type="number" min={1} value={l.quantity} onChange={(e) => setLine(l.productId, { quantity: e.target.value })} required aria-label={t('Quantity of {name}', { name: l.name })} />
                  </td>
                  <td className="num">
                    <input className="disc-input" type="number" min={0} step="0.01" value={l.unitCost} onChange={(e) => setLine(l.productId, { unitCost: e.target.value })} required aria-label={t('Unit cost of {name}', { name: l.name })} />
                  </td>
                  <td className="num">{fmt(Number(l.unitCost || 0) * Math.floor(Number(l.quantity || 0)))}</td>
                  <td>
                    <button type="button" className="btn btn-small btn-ghost" onClick={() => setLines(lines.filter((x) => x.productId !== l.productId))}>
                      {t('Remove')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Field label={t('Note (optional)')}>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </Field>
        <div className="due">
          {t('Order total')} <strong>{fmt(totalCents / 100)}</strong>
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn btn-primary" disabled={busy || lines.length === 0 || !supplierId}>
            {busy ? t('Saving…') : t('Create order')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Reorder({ onOrder }: { onOrder: (lines: DraftLine[]) => void }) {
  const t = useT();
  const business = useBusiness();
  const fmt = money(business);
  const [cover, setCover] = useState(14);
  const list = useAsync(() => api.get<ReorderSuggestion[]>('/api/purchase-orders/suggestions', { coverDays: cover }), [cover]);
  const [picked, setPicked] = useState<Record<number, boolean>>({});
  const chosen = (list.data ?? []).filter((s) => picked[s.productId]);
  return (
    <>
      <div className="toolbar wrap">
        <label className="inline">
          {t('Order enough for')}
          <select value={cover} onChange={(e) => setCover(Number(e.target.value))}>
            {[7, 14, 30, 60].map((d) => (
              <option key={d} value={d}>
                {t('{n} days', { n: d })}
              </option>
            ))}
          </select>
        </label>
        <span className="muted small grow">{t('Based on the last 30 days of sales, low-stock levels and stock already on order.')}</span>
        <button
          className="btn btn-primary"
          disabled={chosen.length === 0}
          onClick={() =>
            onOrder(
              chosen.map((s) => ({
                productId: s.productId,
                name: s.name,
                stock: s.stock,
                quantity: String(s.suggestedQuantity),
                unitCost: s.lastUnitCost != null ? String(s.lastUnitCost) : '',
              })),
            )
          }
        >
          {t('Order selected ({n})', { n: chosen.length })}
        </button>
      </div>
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.length === 0} empty={t('Nothing needs reordering right now.')}>
        {(rows) => (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label={t('Select all')}
                      checked={rows.length > 0 && rows.every((r) => picked[r.productId])}
                      onChange={(e) => setPicked(Object.fromEntries(rows.map((r) => [r.productId, e.target.checked])))}
                    />
                  </th>
                  <th>{t('Product')}</th>
                  <th className="num">{t('In stock')}</th>
                  <th className="num">{t('Low at')}</th>
                  <th className="num">{t('On order')}</th>
                  <th className="num">{t('Sells per day')}</th>
                  <th className="num">{t('Runs out in')}</th>
                  <th className="num">{t('Suggested')}</th>
                  <th className="num">{t('Last cost')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.productId}>
                    <td>
                      <input type="checkbox" checked={!!picked[r.productId]} onChange={(e) => setPicked({ ...picked, [r.productId]: e.target.checked })} aria-label={t('Select {name}', { name: r.name })} />
                    </td>
                    <td>
                      {r.name}
                      {r.category && <div className="muted small">{r.category}</div>}
                    </td>
                    <td className={'num ' + (r.stock <= r.lowStockThreshold ? 'text-bad' : '')}>{r.stock}</td>
                    <td className="num">{r.lowStockThreshold}</td>
                    <td className="num">{r.onOrder || ''}</td>
                    <td className="num">{r.averageDailySales > 0 ? r.averageDailySales : '–'}</td>
                    <td className="num">{r.daysOfStockLeft != null ? t('{n} days', { n: r.daysOfStockLeft }) : r.stock <= 0 ? t('out now') : '–'}</td>
                    <td className="num strong">{r.suggestedQuantity}</td>
                    <td className="num">{r.lastUnitCost != null ? fmt(r.lastUnitCost) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DataState>
    </>
  );
}

function Suppliers() {
  const t = useT();
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const dq = useDebounced(q);
  const list = useAsync(() => api.get<Supplier[]>('/api/suppliers', { q: dq, includeInactive: all }), [dq, all]);
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null);
  return (
    <>
      <div className="toolbar">
        <input className="grow" placeholder={t('Search suppliers')} value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="check">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> {t('Show inactive')}
        </label>
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          {t('Add supplier')}
        </button>
      </div>
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.length === 0} empty={t('No suppliers yet.')}>
        {(rows) => (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('Name')}</th>
                  <th>{t('Contact')}</th>
                  <th>{t('Phone')}</th>
                  <th>{t('Email')}</th>
                  <th className="num">{t('Open orders')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id}>
                    <td>
                      {s.name} {!s.active && <StatusPill tone="muted">{t('Inactive')}</StatusPill>}
                      {s.notes && <div className="muted small">{s.notes}</div>}
                    </td>
                    <td>{s.contactPerson ?? ''}</td>
                    <td>{s.phone ?? ''}</td>
                    <td>{s.email ?? ''}</td>
                    <td className="num">{s.openOrders || ''}</td>
                    <td className="row-actions">
                      <button className="btn btn-small" onClick={() => setEditing(s)}>
                        {t('Edit')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DataState>
      {editing && (
        <SupplierModal
          supplier={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            list.reload();
          }}
        />
      )}
    </>
  );
}

function SupplierModal({ supplier, onClose, onSaved }: { supplier?: Supplier; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const [form, setForm] = useState({
    name: supplier?.name ?? '',
    contactPerson: supplier?.contactPerson ?? '',
    phone: supplier?.phone ?? '',
    email: supplier?.email ?? '',
    address: supplier?.address ?? '',
    notes: supplier?.notes ?? '',
    active: supplier?.active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: 'name' | 'contactPerson' | 'phone' | 'email' | 'address' | 'notes') => (e: { target: { value: string } }) =>
    setForm({ ...form, [k]: e.target.value });
  return (
    <Modal title={supplier ? t('Edit supplier') : t('New supplier')} onClose={onClose}>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            if (supplier) await api.put(`/api/suppliers/${supplier.id}`, form);
            else await api.post('/api/suppliers', form);
            onSaved();
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <ErrorBanner message={error} />
        <Field label={t('Name')}>
          <input value={form.name} onChange={set('name')} required maxLength={150} autoFocus />
        </Field>
        <div className="grid-2">
          <Field label={t('Contact person (optional)')}>
            <input value={form.contactPerson} onChange={set('contactPerson')} maxLength={150} />
          </Field>
          <Field label={t('Phone (optional)')}>
            <input value={form.phone} onChange={set('phone')} maxLength={50} />
          </Field>
          <Field label={t('Email (optional)')}>
            <input type="email" value={form.email} onChange={set('email')} maxLength={254} />
          </Field>
          <Field label={t('Address (optional)')}>
            <input value={form.address} onChange={set('address')} maxLength={300} />
          </Field>
        </div>
        <Field label={t('Notes (optional)')} hint={t('For example delivery days or payment terms')}>
          <input value={form.notes} onChange={set('notes')} maxLength={500} />
        </Field>
        {supplier && (
          <label className="check">
            <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> {t('Active')}
          </label>
        )}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? t('Saving…') : t('Save supplier')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

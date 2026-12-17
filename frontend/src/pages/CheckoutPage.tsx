import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage } from '../api/client';
import type { Customer, Page, PaymentMethod, Product, SaleDetail } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import CameraScanner, { CameraButton } from '../components/CameraScanner';
import CustomerPicker from '../components/CustomerPicker';
import ProductForm from '../components/ProductForm';
import Receipt from '../components/Receipt';
import { useT } from '../i18n/I18nProvider';
import { ErrorBanner, Field, Modal } from '../components/ui';
import { formatDateTime, immediateMethods, money, paymentLabels, uuid } from '../lib/format';
import { cartTotals, fromCents, lineTotals, paymentStatus, toCents } from '../lib/money';

interface CartLine {
  product: Product;
  quantity: number;
  discount: string; // currency units for the whole line, as typed
}

interface Notice {
  tone: 'ok' | 'error' | 'info';
  text: string;
  unknownBarcode?: string;
}

const CART_KEY = 'bms.cart';
const PARKED_KEY = 'bms.parkedSales';
const MAX_PARKED = 20;

/** A sale put on hold so the next customer can be served. Kept on this device until resumed. */
interface ParkedSale {
  id: string;
  label: string;
  lines: CartLine[];
  customer: Customer | null;
  requestId: string;
  parkedAt: string;
}

function loadParked(): ParkedSale[] {
  try {
    const saved = JSON.parse(localStorage.getItem(PARKED_KEY) ?? '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function loadCart(): { lines: CartLine[]; requestId: string } {
  try {
    const saved = JSON.parse(sessionStorage.getItem(CART_KEY) ?? 'null');
    if (saved && Array.isArray(saved.lines)) return saved;
  } catch {
    /* ignore */
  }
  return { lines: [], requestId: uuid() };
}

export default function CheckoutPage() {
  const business = useBusiness();
  const { can } = useAuth();
  const t = useT();
  const fmt = money(business);
  const initial = useMemo(loadCart, []);
  const [lines, setLines] = useState<CartLine[]>(initial.lines);
  // One idempotency key per cart: retries after a timeout cannot create a second sale.
  const [requestId, setRequestId] = useState(initial.requestId);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [choices, setChoices] = useState<Product[] | null>(null);
  const [quickAdd, setQuickAdd] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [completed, setCompleted] = useState<SaleDetail | null>(null);
  const [parked, setParked] = useState<ParkedSale[]>(loadParked);
  const [showParked, setShowParked] = useState(false);
  const [parking, setParking] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);
  const modalOpen = paying || !!completed || quickAdd !== null || choices !== null || showParked || parking || cameraOpen;

  useEffect(() => {
    localStorage.setItem(PARKED_KEY, JSON.stringify(parked));
  }, [parked]);

  useEffect(() => {
    sessionStorage.setItem(CART_KEY, JSON.stringify({ lines, requestId }));
  }, [lines, requestId]);

  const focusScan = useCallback(() => {
    setTimeout(() => scanRef.current?.focus(), 0);
  }, []);

  useEffect(() => {
    if (!modalOpen) focusScan();
  }, [modalOpen, focusScan]);

  const addProduct = useCallback(
    (p: Product, qty = 1) => {
      if (!p.active) {
        setNotice({ tone: 'error', text: t('{name} is archived and cannot be sold.', { name: p.name }) });
        return;
      }
      setLines((prev) => {
        const i = prev.findIndex((l) => l.product.id === p.id);
        if (i >= 0) {
          const next = [...prev];
          next[i] = { ...next[i], product: p, quantity: next[i].quantity + qty };
          // Move the last scanned line to the top so the cashier sees it.
          const [line] = next.splice(i, 1);
          return [line, ...next];
        }
        return [{ product: p, quantity: qty, discount: '' }, ...prev];
      });
      setNotice({ tone: 'ok', text: t('Added {name}', { name: p.name }) });
    },
    [t],
  );

  /** Looks a code up and adds it to the cart. Returns true if a product was added. */
  const lookupValue = async (value: string): Promise<boolean> => {
    setLookupBusy(true);
    try {
      const p = await api.get<Product>(`/api/products/barcode/${encodeURIComponent(value)}`);
      addProduct(p);
      return p.active;
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        // Not a barcode: try it as a name search.
        try {
          const res = await api.get<Page<Product>>('/api/products', { q: value, size: 10 });
          if (res.content.length === 1) {
            addProduct(res.content[0]);
            return res.content[0].active;
          }
          if (res.content.length > 1) setChoices(res.content);
          else setNotice({ tone: 'error', text: t('No product found for “{code}”.', { code: value }), unknownBarcode: value });
        } catch (err2) {
          setNotice({ tone: 'error', text: errorMessage(err2) });
        }
      } else {
        setNotice({ tone: 'error', text: errorMessage(err) });
      }
      return false;
    } finally {
      setLookupBusy(false);
    }
  };

  const lookup = async (e?: FormEvent) => {
    e?.preventDefault();
    const value = code.trim();
    if (!value || lookupBusy) return;
    setCode('');
    await lookupValue(value);
    focusScan();
  };

  const cameraScan = async (value: string) => {
    const added = await lookupValue(value);
    // Unknown codes, several matches and errors need the cashier: close the camera so they can see and act.
    if (!added) setCameraOpen(false);
  };

  const updateLine = (id: number, patch: Partial<CartLine>) =>
    setLines((prev) => prev.map((l) => (l.product.id === id ? { ...l, ...patch } : l)));
  const removeLine = (id: number) => setLines((prev) => prev.filter((l) => l.product.id !== id));

  const calcLines = lines.map((l) => ({
    unitPrice: l.product.sellingPrice,
    quantity: l.quantity,
    discount: Number(l.discount || 0),
    taxRate: l.product.taxRate,
  }));
  const totals = cartTotals(calcLines, business.pricesIncludeTax);
  const itemCount = lines.reduce((s, l) => s + (l.quantity || 0), 0);
  const invalidLine = lines.some((l) => !(l.quantity >= 1) || (l.discount !== '' && Number.isNaN(toCents(l.discount))));

  const refreshPrices = async () => {
    const fresh = await Promise.all(lines.map((l) => api.get<Product>(`/api/products/${l.product.id}`)));
    setLines((prev) => prev.map((l) => ({ ...l, product: fresh.find((f) => f.id === l.product.id) ?? l.product })));
  };

  const newSale = () => {
    setLines([]);
    setCustomer(null);
    setRequestId(uuid());
    setCompleted(null);
    setNotice(null);
  };

  const parkEntry = (label: string): ParkedSale => ({
    id: uuid(),
    label: label.trim() || customer?.name || t('Sale {time}', { time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }),
    lines,
    customer,
    requestId,
    parkedAt: new Date().toISOString(),
  });

  const park = (label: string) => {
    setParked([parkEntry(label), ...parked].slice(0, MAX_PARKED));
    setParking(false);
    newSale();
    setNotice({ tone: 'info', text: t('Sale parked. Resume it from “Parked sales”.') });
  };

  const resume = async (p: ParkedSale) => {
    // The sale on screen is parked in its place, so nothing is lost.
    const rest = parked.filter((x) => x.id !== p.id);
    setParked(lines.length > 0 ? [parkEntry(''), ...rest].slice(0, MAX_PARKED) : rest);
    setShowParked(false);
    setLines(p.lines);
    setCustomer(p.customer);
    setRequestId(p.requestId);
    setNotice({ tone: 'info', text: t('Resumed {name}', { name: p.label }) });
    // Prices may have changed while the sale was parked.
    try {
      const fresh = await Promise.all(p.lines.map((l) => api.get<Product>(`/api/products/${l.product.id}`)));
      setLines((prev) => prev.map((l) => ({ ...l, product: fresh.find((f) => f.id === l.product.id) ?? l.product })));
    } catch {
      /* the server checks prices again when the sale is paid */
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F8' && !modalOpen && lines.length > 0 && !invalidLine) {
        e.preventDefault();
        setPaying(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, lines.length, invalidLine]);

  return (
    <div className="checkout">
      <div className="checkout-main">
        <form className="scan-bar" onSubmit={lookup}>
          <input
            ref={scanRef}
            className="scan-input"
            placeholder={t('Scan a barcode or type a product name, then press Enter')}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onBlur={(e) => {
              // Keep the scanner input ready unless the user moved to another control.
              if (!modalOpen && !e.relatedTarget) focusScan();
            }}
            autoComplete="off"
            autoFocus
            aria-label={t('Barcode')}
          />
          <button className="btn" disabled={lookupBusy}>
            {t('Add')}
          </button>
          <CameraButton onClick={() => (setNotice(null), setCameraOpen(true))} />
        </form>
        {notice && (
          <div className={`notice notice-${notice.tone}`} role="status">
            <span>{notice.text}</span>
            {notice.unknownBarcode &&
              (can('OWNER', 'MANAGER') ? (
                <button className="btn btn-small" onClick={() => setQuickAdd(notice.unknownBarcode!)}>
                  {t('Add as new product')}
                </button>
              ) : (
                <span className="muted"> {t('Ask a manager to add it.')}</span>
              ))}
          </div>
        )}
        <div className="table-wrap cart">
          {lines.length === 0 ? (
            <div className="state empty">{t('Scan an item to start a sale.')}</div>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>{t('Item')}</th>
                  <th className="num">{t('Price')}</th>
                  <th className="center">{t('Qty')}</th>
                  {business.discountsEnabled && <th className="num">{t('Discount')}</th>}
                  <th className="num">{t(business.taxLabel)}</th>
                  <th className="num">{t('Total')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((l, idx) => {
                  const lt = lineTotals(calcLines[idx], business.pricesIncludeTax);
                  const short = !business.allowNegativeStock && l.quantity > l.product.stockQuantity;
                  return (
                    <tr key={l.product.id} className={short ? 'row-warn' : ''}>
                      <td>
                        {l.product.name}
                        <div className="muted small">
                          {l.product.barcode ?? t('no barcode')} · {t('{n} in stock', { n: l.product.stockQuantity })}
                          {short && <strong className="text-bad"> · {t('not enough stock')}</strong>}
                        </div>
                      </td>
                      <td className="num">{fmt(l.product.sellingPrice)}</td>
                      <td className="center qty-cell">
                        <button className="btn btn-small" aria-label={t('Decrease')} onClick={() => updateLine(l.product.id, { quantity: Math.max(1, l.quantity - 1) })}>
                          −
                        </button>
                        <input
                          className="qty-input"
                          type="number"
                          min={1}
                          step={1}
                          inputMode="numeric"
                          value={Number.isNaN(l.quantity) ? '' : l.quantity}
                          onChange={(e) => updateLine(l.product.id, { quantity: Math.floor(Number(e.target.value)) })}
                          onKeyDown={(e) => e.key === 'Enter' && focusScan()}
                          aria-label={t('Quantity')}
                        />
                        <button className="btn btn-small" aria-label={t('Increase')} onClick={() => updateLine(l.product.id, { quantity: l.quantity + 1 })}>
                          +
                        </button>
                      </td>
                      {business.discountsEnabled && (
                        <td className="num">
                          <input
                            className="disc-input"
                            type="number"
                            min={0}
                            step="0.01"
                            inputMode="decimal"
                            placeholder="0.00"
                            value={l.discount}
                            onChange={(e) => updateLine(l.product.id, { discount: e.target.value })}
                            onKeyDown={(e) => e.key === 'Enter' && focusScan()}
                            aria-label={t('Discount')}
                          />
                        </td>
                      )}
                      <td className="num">{fmt(fromCents(lt.taxCents))}</td>
                      <td className="num strong">{fmt(fromCents(lt.totalCents))}</td>
                      <td>
                        <button className="btn btn-small btn-ghost" onClick={() => (removeLine(l.product.id), focusScan())} aria-label={t('Remove {name}', { name: l.product.name })}>
                          {t('Remove')}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
      <aside className="checkout-side card">
        <CustomerPicker value={customer} onChange={(c) => (setCustomer(c), focusScan())} />
        <dl className="totals">
          <dt>{t('Subtotal')}</dt>
          <dd>{fmt(fromCents(totals.subtotalCents))}</dd>
          {totals.discountCents > 0 && (
            <>
              <dt>{t('Discounts')}</dt>
              <dd>−{fmt(fromCents(totals.discountCents))}</dd>
            </>
          )}
          <dt>
            {t(business.taxLabel)}
            {business.pricesIncludeTax ? ` (${t('included')})` : ''}
          </dt>
          <dd>{fmt(fromCents(totals.taxCents))}</dd>
          <dt className="grand">{t('Total')}</dt>
          <dd className="grand">{fmt(fromCents(totals.totalCents))}</dd>
        </dl>
        <div className="muted small">{t('{n} items', { n: lines.reduce((s, l) => s + (l.quantity || 0), 0) })}</div>
        <button className="btn btn-primary btn-xl btn-block" disabled={lines.length === 0 || invalidLine} onClick={() => setPaying(true)}>
          {t('Pay')} <span className="kbd">F8</span>
        </button>
        <div className="btn-row">
          <button className="btn grow" disabled={lines.length === 0} onClick={() => setParking(true)}>
            {t('Park sale')}
          </button>
          <button className="btn grow" disabled={parked.length === 0} onClick={() => setShowParked(true)}>
            {t('Parked ({n})', { n: parked.length })}
          </button>
        </div>
        <button className="btn btn-block" disabled={lines.length === 0} onClick={() => newSale()}>
          {t('Clear sale')}
        </button>
      </aside>

      {cameraOpen && (
        <CameraScanner
          title={t('Scan items with camera')}
          continuous
          onDetected={cameraScan}
          onClose={() => setCameraOpen(false)}
          status={
            notice && (
              <div className={`notice notice-${notice.tone}`} role="status">
                {notice.text}
                {notice.tone === 'ok' && ` · ${t('{n} items', { n: itemCount })} · ${fmt(fromCents(totals.totalCents))}`}
              </div>
            )
          }
        />
      )}

      {choices && (
        <Modal title={t('Choose a product')} onClose={() => setChoices(null)}>
          <div className="choice-list">
            {choices.map((p) => (
              <button
                key={p.id}
                className="choice"
                onClick={() => {
                  addProduct(p);
                  setChoices(null);
                }}
              >
                <span>{p.name}</span>
                <span className="muted">
                  {fmt(p.sellingPrice)} · {t('{n} in stock', { n: p.stockQuantity })}
                </span>
              </button>
            ))}
          </div>
        </Modal>
      )}

      {quickAdd !== null && (
        <Modal title={t('Add new product')} onClose={() => setQuickAdd(null)}>
          <ProductForm
            presetBarcode={quickAdd}
            onCancel={() => setQuickAdd(null)}
            onSaved={(p) => {
              setQuickAdd(null);
              addProduct(p);
            }}
            onOpenExisting={(p) => {
              setQuickAdd(null);
              addProduct(p);
            }}
          />
        </Modal>
      )}

      {parking && <ParkModal onClose={() => setParking(false)} onPark={park} suggested={customer?.name ?? ''} />}

      {showParked && (
        <Modal title={t('Parked sales')} onClose={() => setShowParked(false)}>
          {parked.length === 0 ? (
            <div className="state empty">{t('No parked sales.')}</div>
          ) : (
            <div className="choice-list">
              {parked.map((p) => {
                const pt = cartTotals(
                  p.lines.map((l) => ({ unitPrice: l.product.sellingPrice, quantity: l.quantity, discount: Number(l.discount || 0), taxRate: l.product.taxRate })),
                  business.pricesIncludeTax,
                );
                return (
                  <div key={p.id} className="choice parked">
                    <span>
                      <strong>{p.label}</strong>
                      <span className="muted small">
                        {' '}
                        · {t('{n} items', { n: p.lines.reduce((n, l) => n + l.quantity, 0) })} · {fmt(fromCents(pt.totalCents))} ·{' '}
                        {t('parked {when}', { when: formatDateTime(p.parkedAt, business.timezone) })}
                      </span>
                    </span>
                    <span className="row-actions">
                      <button className="btn btn-small btn-primary" onClick={() => resume(p)}>
                        {t('Resume')}
                      </button>
                      <button className="btn btn-small btn-ghost" onClick={() => setParked(parked.filter((x) => x.id !== p.id))}>
                        {t('Discard')}
                      </button>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <p className="muted small">
            {t('Parked sales are kept on this device only.')} {lines.length > 0 && t('Resuming parks the sale on screen.')}
          </p>
        </Modal>
      )}

      {paying && (
        <PaymentModal
          customer={customer}
          totalCents={totals.totalCents}
          onClose={() => setPaying(false)}
          onSubmit={async (payments) => {
            const body = {
              clientRequestId: requestId,
              customerId: customer?.id ?? null,
              items: lines.map((l) => ({ productId: l.product.id, quantity: l.quantity, discount: l.discount || null })),
              payments,
              expectedTotal: fromCents(totals.totalCents).toFixed(2),
            };
            try {
              const sale = await api.post<SaleDetail>('/api/sales', body);
              setPaying(false);
              setCompleted(sale);
              setLines([]);
              setCustomer(null);
              setRequestId(uuid());
              setNotice(null);
            } catch (err) {
              if (err instanceof ApiError && err.code === 'PRICE_CHANGED') {
                await refreshPrices().catch(() => {});
                setPaying(false);
                setNotice({ tone: 'error', text: err.message });
              }
              throw err;
            }
          }}
        />
      )}

      {completed && (
        <Modal title={t('Sale complete')} onClose={newSale}>
          <div className="sale-done">
            <div className="change-due">
              {t('Change due')} <strong>{fmt(completed.changeDue)}</strong>
            </div>
            <Receipt sale={completed} />
            <div className="actions no-print">
              <button className="btn" onClick={() => window.print()}>
                {t('Print receipt')}
              </button>
              <button className="btn btn-primary" onClick={newSale} autoFocus>
                {t('New sale')}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function ParkModal({ onClose, onPark, suggested }: { onClose: () => void; onPark: (label: string) => void; suggested: string }) {
  const t = useT();
  const [label, setLabel] = useState(suggested);
  return (
    <Modal title={t('Park this sale')} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          onPark(label);
        }}
      >
        <Field label={t('Name to find it by (optional)')} hint={t('For example the customer\'s name or “table 4”')}>
          <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} autoFocus />
        </Field>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn btn-primary">{t('Park sale')}</button>
        </div>
      </form>
    </Modal>
  );
}

interface PaymentRow {
  method: PaymentMethod;
  amount: string;
  reference: string;
}

function PaymentModal({
  customer,
  totalCents,
  onClose,
  onSubmit,
}: {
  customer: Customer | null;
  totalCents: number;
  onClose: () => void;
  onSubmit: (payments: { method: PaymentMethod; amount: string; reference: string | null }[]) => Promise<void>;
}) {
  const business = useBusiness();
  const t = useT();
  const fmt = money(business);
  const [rows, setRows] = useState<PaymentRow[]>([{ method: 'CASH', amount: fromCents(totalCents).toFixed(2), reference: '' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitting = useRef(false);

  const parsed = rows.map((r) => ({ method: r.method, amountCents: toCents(r.amount || '0') }));
  const status = paymentStatus(totalCents, parsed);
  // Credit is offered only for a customer an owner or manager has given a credit limit.
  const creditAvailableCents =
    customer && customer.creditLimit !== undefined && customer.creditLimit !== null
      ? Math.max(toCents(customer.creditLimit) - toCents(customer.balance ?? 0), 0)
      : null;
  const methods: PaymentMethod[] = creditAvailableCents !== null ? [...immediateMethods, 'CREDIT'] : immediateMethods;
  const creditCents = parsed.filter((p) => p.method === 'CREDIT').reduce((n, p) => n + Math.max(p.amountCents, 0), 0);
  const creditError =
    creditCents > 0 && creditAvailableCents !== null && creditCents > creditAvailableCents
      ? t('{name} can take at most {amount} more on credit', { name: customer?.name ?? '', amount: fmt(fromCents(creditAvailableCents)) })
      : null;

  const setRow = (i: number, patch: Partial<PaymentRow>) => setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const addRow = (method: PaymentMethod) =>
    setRows((prev) => [...prev, { method, amount: status.remaining > 0 ? fromCents(status.remaining).toFixed(2) : '', reference: '' }]);
  const payAll = (method: PaymentMethod) => setRows([{ method, amount: fromCents(totalCents).toFixed(2), reference: '' }]);

  const complete = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!status.ok || submitting.current) return; // guard double clicks and double Enter
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(rows.map((r) => ({ method: r.method, amount: r.amount, reference: r.reference.trim() || null })));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal title={t('Take payment')} onClose={() => !busy && onClose()}>
      <form className="form" onSubmit={complete}>
        <div className="due">
          {t('Amount due')} <strong>{fmt(fromCents(totalCents))}</strong>
        </div>
        <div className="quick-pay">
          {methods.map((m) => (
            <button type="button" key={m} className="btn" onClick={() => payAll(m)}>
              {t('All by {method}', { method: t(paymentLabels[m]).toLowerCase() })}
            </button>
          ))}
        </div>
        {rows.map((r, i) => (
          <div className="pay-row" key={i}>
            <select value={r.method} onChange={(e) => setRow(i, { method: e.target.value as PaymentMethod })} aria-label={t('Method')}>
              {methods.map((m) => (
                <option key={m} value={m}>
                  {t(paymentLabels[m])}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="0.01"
              step="0.01"
              inputMode="decimal"
              value={r.amount}
              onChange={(e) => setRow(i, { amount: e.target.value })}
              aria-label={r.method === 'CASH' ? t('Cash received') : t('Amount')}
              placeholder={r.method === 'CASH' ? t('Cash received') : t('Amount')}
              autoFocus={i === rows.length - 1}
              onFocus={(e) => e.target.select()}
            />
            {r.method !== 'CASH' && r.method !== 'CREDIT' && (
              <input value={r.reference} onChange={(e) => setRow(i, { reference: e.target.value })} placeholder={t('Reference (optional)')} maxLength={100} />
            )}
            {rows.length > 1 && (
              <button type="button" className="btn btn-small btn-ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                {t('Remove')}
              </button>
            )}
          </div>
        ))}
        <div className="split-add">
          {t('Split payment:')}
          {methods.map((m) => (
            <button type="button" key={m} className="btn btn-small" onClick={() => addRow(m)}>
              + {t(paymentLabels[m])}
            </button>
          ))}
        </div>
        <dl className="totals">
          <dt>{t('Received')}</dt>
          <dd>{fmt(fromCents(status.tendered))}</dd>
          <dt>{t('Still due')}</dt>
          <dd className={status.remaining > 0 ? 'text-bad' : ''}>{fmt(fromCents(status.remaining))}</dd>
          <dt className="grand">{t('Change')}</dt>
          <dd className="grand">{fmt(fromCents(status.change))}</dd>
        </dl>
        {creditAvailableCents !== null && (
          <div className="muted small">
            {t('{name} owes {owed} · credit available {available}', {
              name: customer?.name ?? '',
              owed: fmt(customer?.balance ?? 0),
              available: fmt(fromCents(creditAvailableCents)),
            })}
          </div>
        )}
        {status.error && <div className="alert alert-warn">{t(status.error)}</div>}
        {creditError && <div className="alert alert-warn">{creditError}</div>}
        <ErrorBanner message={error} />
        <button className="btn btn-primary btn-xl btn-block" disabled={!status.ok || !!creditError || busy}>
          {busy ? t('Completing…') : t('Complete sale')}
        </button>
      </form>
    </Modal>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage } from '../api/client';
import type { Customer, Page, PaymentMethod, Product, SaleDetail } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import CameraScanner, { CameraButton } from '../components/CameraScanner';
import CustomerPicker from '../components/CustomerPicker';
import ProductForm from '../components/ProductForm';
import Receipt from '../components/Receipt';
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
        setNotice({ tone: 'error', text: `${p.name} is archived and cannot be sold.` });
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
      setNotice({ tone: 'ok', text: `Added ${p.name}` });
    },
    [],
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
          else setNotice({ tone: 'error', text: `No product found for “${value}”.`, unknownBarcode: value });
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
    label: label.trim() || customer?.name || `Sale ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
    lines,
    customer,
    requestId,
    parkedAt: new Date().toISOString(),
  });

  const park = (label: string) => {
    setParked([parkEntry(label), ...parked].slice(0, MAX_PARKED));
    setParking(false);
    newSale();
    setNotice({ tone: 'info', text: 'Sale parked. Resume it from “Parked sales”.' });
  };

  const resume = async (p: ParkedSale) => {
    // The sale on screen is parked in its place, so nothing is lost.
    const rest = parked.filter((x) => x.id !== p.id);
    setParked(lines.length > 0 ? [parkEntry(''), ...rest].slice(0, MAX_PARKED) : rest);
    setShowParked(false);
    setLines(p.lines);
    setCustomer(p.customer);
    setRequestId(p.requestId);
    setNotice({ tone: 'info', text: `Resumed ${p.label}` });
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
            placeholder="Scan a barcode or type a product name, then press Enter"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onBlur={(e) => {
              // Keep the scanner input ready unless the user moved to another control.
              if (!modalOpen && !e.relatedTarget) focusScan();
            }}
            autoComplete="off"
            autoFocus
            aria-label="Barcode"
          />
          <button className="btn" disabled={lookupBusy}>
            Add
          </button>
          <CameraButton onClick={() => (setNotice(null), setCameraOpen(true))} />
        </form>
        {notice && (
          <div className={`notice notice-${notice.tone}`} role="status">
            <span>{notice.text}</span>
            {notice.unknownBarcode &&
              (can('OWNER', 'MANAGER') ? (
                <button className="btn btn-small" onClick={() => setQuickAdd(notice.unknownBarcode!)}>
                  Add as new product
                </button>
              ) : (
                <span className="muted"> Ask a manager to add it.</span>
              ))}
          </div>
        )}
        <div className="table-wrap cart">
          {lines.length === 0 ? (
            <div className="state empty">Scan an item to start a sale.</div>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">Price</th>
                  <th className="center">Qty</th>
                  {business.discountsEnabled && <th className="num">Discount</th>}
                  <th className="num">{business.taxLabel}</th>
                  <th className="num">Total</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((l, idx) => {
                  const t = lineTotals(calcLines[idx], business.pricesIncludeTax);
                  const short = !business.allowNegativeStock && l.quantity > l.product.stockQuantity;
                  return (
                    <tr key={l.product.id} className={short ? 'row-warn' : ''}>
                      <td>
                        {l.product.name}
                        <div className="muted small">
                          {l.product.barcode ?? 'no barcode'} · {l.product.stockQuantity} in stock
                          {short && <strong className="text-bad"> · not enough stock</strong>}
                        </div>
                      </td>
                      <td className="num">{fmt(l.product.sellingPrice)}</td>
                      <td className="center qty-cell">
                        <button className="btn btn-small" aria-label="Decrease" onClick={() => updateLine(l.product.id, { quantity: Math.max(1, l.quantity - 1) })}>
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
                          aria-label="Quantity"
                        />
                        <button className="btn btn-small" aria-label="Increase" onClick={() => updateLine(l.product.id, { quantity: l.quantity + 1 })}>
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
                            aria-label="Discount"
                          />
                        </td>
                      )}
                      <td className="num">{fmt(fromCents(t.taxCents))}</td>
                      <td className="num strong">{fmt(fromCents(t.totalCents))}</td>
                      <td>
                        <button className="btn btn-small btn-ghost" onClick={() => (removeLine(l.product.id), focusScan())} aria-label={`Remove ${l.product.name}`}>
                          Remove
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
          <dt>Subtotal</dt>
          <dd>{fmt(fromCents(totals.subtotalCents))}</dd>
          {totals.discountCents > 0 && (
            <>
              <dt>Discounts</dt>
              <dd>−{fmt(fromCents(totals.discountCents))}</dd>
            </>
          )}
          <dt>
            {business.taxLabel}
            {business.pricesIncludeTax ? ' (included)' : ''}
          </dt>
          <dd>{fmt(fromCents(totals.taxCents))}</dd>
          <dt className="grand">Total</dt>
          <dd className="grand">{fmt(fromCents(totals.totalCents))}</dd>
        </dl>
        <div className="muted small">{lines.reduce((s, l) => s + (l.quantity || 0), 0)} items</div>
        <button className="btn btn-primary btn-xl btn-block" disabled={lines.length === 0 || invalidLine} onClick={() => setPaying(true)}>
          Pay <span className="kbd">F8</span>
        </button>
        <div className="btn-row">
          <button className="btn grow" disabled={lines.length === 0} onClick={() => setParking(true)}>
            Park sale
          </button>
          <button className="btn grow" disabled={parked.length === 0} onClick={() => setShowParked(true)}>
            Parked ({parked.length})
          </button>
        </div>
        <button className="btn btn-block" disabled={lines.length === 0} onClick={() => newSale()}>
          Clear sale
        </button>
      </aside>

      {cameraOpen && (
        <CameraScanner
          title="Scan items with camera"
          continuous
          onDetected={cameraScan}
          onClose={() => setCameraOpen(false)}
          status={
            notice && (
              <div className={`notice notice-${notice.tone}`} role="status">
                {notice.text}
                {notice.tone === 'ok' && ` · ${itemCount} item${itemCount === 1 ? '' : 's'} · ${fmt(fromCents(totals.totalCents))}`}
              </div>
            )
          }
        />
      )}

      {choices && (
        <Modal title="Choose a product" onClose={() => setChoices(null)}>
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
                  {fmt(p.sellingPrice)} · {p.stockQuantity} in stock
                </span>
              </button>
            ))}
          </div>
        </Modal>
      )}

      {quickAdd !== null && (
        <Modal title="Add new product" onClose={() => setQuickAdd(null)}>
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
        <Modal title="Parked sales" onClose={() => setShowParked(false)}>
          {parked.length === 0 ? (
            <div className="state empty">No parked sales.</div>
          ) : (
            <div className="choice-list">
              {parked.map((p) => {
                const t = cartTotals(
                  p.lines.map((l) => ({ unitPrice: l.product.sellingPrice, quantity: l.quantity, discount: Number(l.discount || 0), taxRate: l.product.taxRate })),
                  business.pricesIncludeTax,
                );
                return (
                  <div key={p.id} className="choice parked">
                    <span>
                      <strong>{p.label}</strong>
                      <span className="muted small">
                        {' '}
                        · {p.lines.reduce((n, l) => n + l.quantity, 0)} items · {fmt(fromCents(t.totalCents))} · parked{' '}
                        {formatDateTime(p.parkedAt, business.timezone)}
                      </span>
                    </span>
                    <span className="row-actions">
                      <button className="btn btn-small btn-primary" onClick={() => resume(p)}>
                        Resume
                      </button>
                      <button className="btn btn-small btn-ghost" onClick={() => setParked(parked.filter((x) => x.id !== p.id))}>
                        Discard
                      </button>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <p className="muted small">Parked sales are kept on this device only. {lines.length > 0 && 'Resuming parks the sale on screen.'}</p>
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
        <Modal title="Sale complete" onClose={newSale}>
          <div className="sale-done">
            <div className="change-due">
              Change due <strong>{fmt(completed.changeDue)}</strong>
            </div>
            <Receipt sale={completed} />
            <div className="actions no-print">
              <button className="btn" onClick={() => window.print()}>
                Print receipt
              </button>
              <button className="btn btn-primary" onClick={newSale} autoFocus>
                New sale
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function ParkModal({ onClose, onPark, suggested }: { onClose: () => void; onPark: (label: string) => void; suggested: string }) {
  const [label, setLabel] = useState(suggested);
  return (
    <Modal title="Park this sale" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          onPark(label);
        }}
      >
        <Field label="Name to find it by (optional)" hint="For example the customer's name or “table 4”">
          <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} autoFocus />
        </Field>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary">Park sale</button>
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
      ? `${customer?.name} can take at most ${fmt(fromCents(creditAvailableCents))} more on credit`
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
    <Modal title="Take payment" onClose={() => !busy && onClose()}>
      <form className="form" onSubmit={complete}>
        <div className="due">
          Amount due <strong>{fmt(fromCents(totalCents))}</strong>
        </div>
        <div className="quick-pay">
          {methods.map((m) => (
            <button type="button" key={m} className="btn" onClick={() => payAll(m)}>
              All by {paymentLabels[m].toLowerCase()}
            </button>
          ))}
        </div>
        {rows.map((r, i) => (
          <div className="pay-row" key={i}>
            <select value={r.method} onChange={(e) => setRow(i, { method: e.target.value as PaymentMethod })} aria-label="Method">
              {methods.map((m) => (
                <option key={m} value={m}>
                  {paymentLabels[m]}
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
              aria-label={r.method === 'CASH' ? 'Cash received' : 'Amount'}
              placeholder={r.method === 'CASH' ? 'Cash received' : 'Amount'}
              autoFocus={i === rows.length - 1}
              onFocus={(e) => e.target.select()}
            />
            {r.method !== 'CASH' && r.method !== 'CREDIT' && (
              <input value={r.reference} onChange={(e) => setRow(i, { reference: e.target.value })} placeholder="Reference (optional)" maxLength={100} />
            )}
            {rows.length > 1 && (
              <button type="button" className="btn btn-small btn-ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                Remove
              </button>
            )}
          </div>
        ))}
        <div className="split-add">
          Split payment:
          {methods.map((m) => (
            <button type="button" key={m} className="btn btn-small" onClick={() => addRow(m)}>
              + {paymentLabels[m]}
            </button>
          ))}
        </div>
        <dl className="totals">
          <dt>Received</dt>
          <dd>{fmt(fromCents(status.tendered))}</dd>
          <dt>Still due</dt>
          <dd className={status.remaining > 0 ? 'text-bad' : ''}>{fmt(fromCents(status.remaining))}</dd>
          <dt className="grand">Change</dt>
          <dd className="grand">{fmt(fromCents(status.change))}</dd>
        </dl>
        {creditAvailableCents !== null && (
          <div className="muted small">
            {customer?.name} owes {fmt(customer?.balance ?? 0)} · credit available {fmt(fromCents(creditAvailableCents))}
          </div>
        )}
        {status.error && <div className="alert alert-warn">{status.error}</div>}
        {creditError && <div className="alert alert-warn">{creditError}</div>}
        <ErrorBanner message={error} />
        <button className="btn btn-primary btn-xl btn-block" disabled={!status.ok || !!creditError || busy}>
          {busy ? 'Completing…' : 'Complete sale'}
        </button>
      </form>
    </Modal>
  );
}

import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import type { Movement, MovementType, Page, Product } from '../api/types';
import { useBusiness } from '../auth/AuthContext';
import CameraScanner, { CameraButton } from '../components/CameraScanner';
import { DataState, ErrorBanner, Field, Modal, Pagination, StatusPill } from '../components/ui';
import { useT } from '../i18n/I18nProvider';
import { formatDateTime, movementLabels } from '../lib/format';
import { useAsync, useDebounced } from '../lib/useAsync';

export default function InventoryPage() {
  const business = useBusiness();
  const t = useT();
  const [tab, setTab] = useState<'stock' | 'movements'>('stock');
  const [q, setQ] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [page, setPage] = useState(0);
  const [action, setAction] = useState<{ kind: 'receive' | 'adjust'; product: Product } | null>(null);
  const [mType, setMType] = useState<MovementType | ''>('');
  const [mProduct, setMProduct] = useState<Product | null>(null);
  const [mPage, setMPage] = useState(0);
  const [cameraOpen, setCameraOpen] = useState(false);
  const dq = useDebounced(q);

  // Scanning a known product opens "Receive stock" for it; anything else becomes the search text.
  const cameraScan = async (code: string) => {
    try {
      const p = await api.get<Product>(`/api/products/barcode/${encodeURIComponent(code)}`);
      setAction({ kind: 'receive', product: p });
    } catch {
      setQ(code);
      setPage(0);
    }
  };

  const stock = useAsync(
    () => api.get<Page<Product>>('/api/products', { q: dq, lowStock: lowOnly, page, size: 25, sort: 'stock' }),
    [dq, lowOnly, page],
  );
  const movements = useAsync(
    () =>
      tab === 'movements'
        ? api.get<Page<Movement>>('/api/inventory/movements', { type: mType, productId: mProduct?.id, page: mPage, size: 50 })
        : Promise.resolve(null as unknown as Page<Movement>),
    [tab, mType, mProduct, mPage],
  );

  return (
    <div>
      <div className="page-head">
        <h1>{t('Inventory')}</h1>
        <div className="tabs">
          <button className={tab === 'stock' ? 'tab active' : 'tab'} onClick={() => setTab('stock')}>
            {t('Stock levels')}
          </button>
          <button className={tab === 'movements' ? 'tab active' : 'tab'} onClick={() => setTab('movements')}>
            {t('Movement history')}
          </button>
        </div>
      </div>
      {tab === 'stock' && (
        <>
          <div className="toolbar">
            <input className="grow" placeholder={t('Search or scan a product')} value={q} onChange={(e) => (setQ(e.target.value), setPage(0))} />
            <CameraButton label={t('Scan to receive')} onClick={() => setCameraOpen(true)} />
            <label className="check">
              <input type="checkbox" checked={lowOnly} onChange={(e) => (setLowOnly(e.target.checked), setPage(0))} /> {t('Low stock only')}
            </label>
          </div>
          {cameraOpen && <CameraScanner title={t('Scan a product to receive stock')} onClose={() => setCameraOpen(false)} onDetected={cameraScan} />}
          <DataState {...stock} onRetry={stock.reload} isEmpty={(d) => d.content.length === 0} empty={t('No products match.')}>
            {(data) => (
              <>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{t('Product')}</th>
                        <th>{t('Barcode')}</th>
                        <th className="num">{t('In stock')}</th>
                        <th className="num">{t('Alert at')}</th>
                        <th />
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {data.content.map((p) => (
                        <tr key={p.id} className={p.lowStock ? 'row-warn' : ''}>
                          <td>{p.name}</td>
                          <td className="mono">{p.barcode ?? ''}</td>
                          <td className="num strong">{p.stockQuantity}</td>
                          <td className="num">{p.lowStockThreshold}</td>
                          <td>{p.lowStock && <StatusPill tone={p.stockQuantity <= 0 ? 'bad' : 'warn'}>{p.stockQuantity <= 0 ? t('Out of stock') : t('Low stock')}</StatusPill>}</td>
                          <td className="row-actions">
                            <button className="btn btn-small" onClick={() => setAction({ kind: 'receive', product: p })}>
                              {t('Receive')}
                            </button>
                            <button className="btn btn-small" onClick={() => setAction({ kind: 'adjust', product: p })}>
                              {t('Adjust')}
                            </button>
                            <button className="btn btn-small btn-ghost" onClick={() => (setMProduct(p), setMPage(0), setTab('movements'))}>
                              {t('History')}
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
        </>
      )}
      {tab === 'movements' && (
        <>
          <div className="toolbar">
            {mProduct && (
              <span className="customer-chip">
                {mProduct.name}
                <button className="btn btn-small" onClick={() => (setMProduct(null), setMPage(0))}>
                  {t('All products')}
                </button>
              </span>
            )}
            <select value={mType} onChange={(e) => (setMType(e.target.value as MovementType | ''), setMPage(0))}>
              <option value="">{t('All movement types')}</option>
              {(Object.keys(movementLabels) as MovementType[]).map((mt) => (
                <option key={mt} value={mt}>
                  {t(movementLabels[mt])}
                </option>
              ))}
            </select>
          </div>
          <DataState {...movements} onRetry={movements.reload} isEmpty={(d) => d.content.length === 0} empty={t('No stock movements yet.')}>
            {(data) => (
              <>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{t('When')}</th>
                        <th>{t('Product')}</th>
                        <th>{t('Type')}</th>
                        <th className="num">{t('Change')}</th>
                        <th className="num">{t('After')}</th>
                        <th>{t('Reason / sale')}</th>
                        <th>{t('By')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.content.map((m) => (
                        <tr key={m.id}>
                          <td>{formatDateTime(m.createdAt, business.timezone)}</td>
                          <td>{m.productName}</td>
                          <td>{t(movementLabels[m.type])}</td>
                          <td className={'num strong ' + (m.quantityChange < 0 ? 'text-bad' : 'text-ok')}>
                            {m.quantityChange > 0 ? '+' : ''}
                            {m.quantityChange}
                          </td>
                          <td className="num">{m.quantityAfter}</td>
                          <td>
                            {m.saleId ? (
                              <Link to={`/sales/${m.saleId}`} className="mono">
                                {m.receiptNumber}
                              </Link>
                            ) : null}{' '}
                            {m.reason}
                          </td>
                          <td>{m.userName}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination page={data} onPage={setMPage} />
              </>
            )}
          </DataState>
        </>
      )}
      {action && (
        <StockModal
          kind={action.kind}
          product={action.product}
          onClose={() => setAction(null)}
          onDone={() => {
            setAction(null);
            stock.reload();
          }}
        />
      )}
    </div>
  );
}

function StockModal({ kind, product, onClose, onDone }: { kind: 'receive' | 'adjust'; product: Product; onClose: () => void; onDone: () => void }) {
  const t = useT();
  const [quantity, setQuantity] = useState('');
  const [direction, setDirection] = useState<'add' | 'remove'>('remove');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = Math.floor(Number(quantity));
  const change = kind === 'receive' ? n : direction === 'add' ? n : -n;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (kind === 'receive') await api.post('/api/inventory/receive', { productId: product.id, quantity: n, reason });
      else await api.post('/api/inventory/adjust', { productId: product.id, quantityChange: change, reason });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`${kind === 'receive' ? t('Receive stock') : t('Adjust stock')}: ${product.name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <ErrorBanner message={error} />
        <p>
          {t('Current stock:')} <strong>{product.stockQuantity}</strong>
          {n > 0 && (
            <>
              {' '}
              → {t('after:')} <strong>{product.stockQuantity + change}</strong>
            </>
          )}
        </p>
        {kind === 'adjust' && (
          <div className="segmented">
            <label>
              <input type="radio" checked={direction === 'remove'} onChange={() => setDirection('remove')} /> {t('Remove (damaged, lost, count correction)')}
            </label>
            <label>
              <input type="radio" checked={direction === 'add'} onChange={() => setDirection('add')} /> {t('Add (found, count correction)')}
            </label>
          </div>
        )}
        <Field label={t('Quantity')}>
          <input type="number" min={1} step={1} inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} required autoFocus />
        </Field>
        <Field label={t('Reason (required)')} hint={kind === 'receive' ? t('e.g. supplier and invoice number') : t('e.g. damaged in storage')}>
          <input value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={500} />
        </Field>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn btn-primary" disabled={busy || !(n > 0) || !reason.trim()}>
            {busy ? t('Saving…') : t('Save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

import { useState } from 'react';
import { api, errorMessage } from '../api/client';
import type { Page, Product } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import CameraScanner, { CameraButton } from '../components/CameraScanner';
import ProductForm from '../components/ProductForm';
import { DataState, ErrorBanner, Modal, Pagination, StatusPill } from '../components/ui';
import { useT } from '../i18n/I18nProvider';
import { money } from '../lib/format';
import { useAsync, useDebounced } from '../lib/useAsync';

export default function ProductsPage() {
  const business = useBusiness();
  const { can } = useAuth();
  const manage = can('OWNER', 'MANAGER');
  const t = useT();
  const fmt = money(business);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('active');
  const [lowStock, setLowStock] = useState(false);
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const dq = useDebounced(q);

  const list = useAsync(
    () => api.get<Page<Product>>('/api/products', { q: dq, status, lowStock, page, size: 25 }),
    [dq, status, lowStock, page],
  );

  const toggleArchive = async (p: Product) => {
    setActionError(null);
    try {
      await api.post(`/api/products/${p.id}/${p.active ? 'archive' : 'restore'}`);
      list.reload();
    } catch (e) {
      setActionError(errorMessage(e));
    }
  };

  return (
    <div>
      <div className="page-head">
        <h1>{t('Products')}</h1>
        {manage && (
          <button className="btn btn-primary" onClick={() => setEditing('new')}>
            {t('Add product')}
          </button>
        )}
      </div>
      <div className="toolbar">
        <input
          className="grow"
          placeholder={t('Search by name, category or scan a barcode')}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(0);
          }}
        />
        <CameraButton onClick={() => setCameraOpen(true)} />
        <select value={status} onChange={(e) => (setStatus(e.target.value), setPage(0))}>
          <option value="active">{t('Active')}</option>
          <option value="archived">{t('Archived')}</option>
          <option value="all">{t('All')}</option>
        </select>
        <label className="check">
          <input type="checkbox" checked={lowStock} onChange={(e) => (setLowStock(e.target.checked), setPage(0))} /> {t('Low stock only')}
        </label>
      </div>
      {cameraOpen && (
        <CameraScanner
          title={t('Find a product by barcode')}
          onClose={() => setCameraOpen(false)}
          onDetected={(code) => (setQ(code), setPage(0))}
        />
      )}
      <ErrorBanner message={actionError} />
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.content.length === 0} empty={t('No products match.')}>
        {(data) => (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('Name')}</th>
                    <th>{t('Barcode')}</th>
                    <th>{t('Category')}</th>
                    <th className="num">{t('Price')}</th>
                    {manage && <th className="num">{t('Cost')}</th>}
                    <th className="num">{t('Stock')}</th>
                    <th>{t('Status')}</th>
                    {manage && <th />}
                  </tr>
                </thead>
                <tbody>
                  {data.content.map((p) => (
                    <tr key={p.id}>
                      <td>{p.name}</td>
                      <td className="mono">{p.barcode ?? <span className="muted">{t('none')}</span>}</td>
                      <td>{p.category ?? ''}</td>
                      <td className="num">{fmt(p.sellingPrice)}</td>
                      {manage && <td className="num">{p.costPrice != null ? fmt(p.costPrice) : ''}</td>}
                      <td className="num">
                        {p.stockQuantity} {p.lowStock && p.active && <StatusPill tone="warn">{t('Low')}</StatusPill>}
                      </td>
                      <td>{p.active ? <StatusPill tone="ok">{t('Active')}</StatusPill> : <StatusPill tone="muted">{t('Archived')}</StatusPill>}</td>
                      {manage && (
                        <td className="row-actions">
                          <button className="btn btn-small" onClick={() => setEditing(p)}>
                            {t('Edit')}
                          </button>
                          <button className="btn btn-small" onClick={() => toggleArchive(p)}>
                            {p.active ? t('Archive') : t('Restore')}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={data} onPage={setPage} />
          </>
        )}
      </DataState>
      {editing && (
        <Modal title={editing === 'new' ? t('Add product') : t('Edit product')} onClose={() => setEditing(null)}>
          <ProductForm
            key={editing === 'new' ? 'new' : editing.id}
            product={editing === 'new' ? null : editing}
            onCancel={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              list.reload();
            }}
            onOpenExisting={(p) => setEditing(p)}
          />
        </Modal>
      )}
    </div>
  );
}

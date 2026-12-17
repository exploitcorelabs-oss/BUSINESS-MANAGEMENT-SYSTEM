import { useState } from 'react';
import { api, errorMessage } from '../api/client';
import type { Page, Product } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import CameraScanner, { CameraButton } from '../components/CameraScanner';
import ProductForm from '../components/ProductForm';
import { DataState, ErrorBanner, Modal, Pagination, StatusPill } from '../components/ui';
import { money } from '../lib/format';
import { useAsync, useDebounced } from '../lib/useAsync';

export default function ProductsPage() {
  const business = useBusiness();
  const { can } = useAuth();
  const manage = can('OWNER', 'MANAGER');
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
        <h1>Products</h1>
        {manage && (
          <button className="btn btn-primary" onClick={() => setEditing('new')}>
            Add product
          </button>
        )}
      </div>
      <div className="toolbar">
        <input
          className="grow"
          placeholder="Search by name, category or scan a barcode"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(0);
          }}
        />
        <CameraButton onClick={() => setCameraOpen(true)} />
        <select value={status} onChange={(e) => (setStatus(e.target.value), setPage(0))}>
          <option value="active">Active</option>
          <option value="archived">Archived</option>
          <option value="all">All</option>
        </select>
        <label className="check">
          <input type="checkbox" checked={lowStock} onChange={(e) => (setLowStock(e.target.checked), setPage(0))} /> Low stock only
        </label>
      </div>
      {cameraOpen && (
        <CameraScanner
          title="Find a product by barcode"
          onClose={() => setCameraOpen(false)}
          onDetected={(code) => (setQ(code), setPage(0))}
        />
      )}
      <ErrorBanner message={actionError} />
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.content.length === 0} empty="No products match.">
        {(data) => (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Barcode</th>
                    <th>Category</th>
                    <th className="num">Price</th>
                    {manage && <th className="num">Cost</th>}
                    <th className="num">Stock</th>
                    <th>Status</th>
                    {manage && <th />}
                  </tr>
                </thead>
                <tbody>
                  {data.content.map((p) => (
                    <tr key={p.id}>
                      <td>{p.name}</td>
                      <td className="mono">{p.barcode ?? <span className="muted">none</span>}</td>
                      <td>{p.category ?? ''}</td>
                      <td className="num">{fmt(p.sellingPrice)}</td>
                      {manage && <td className="num">{p.costPrice != null ? fmt(p.costPrice) : ''}</td>}
                      <td className="num">
                        {p.stockQuantity} {p.lowStock && p.active && <StatusPill tone="warn">Low</StatusPill>}
                      </td>
                      <td>{p.active ? <StatusPill tone="ok">Active</StatusPill> : <StatusPill tone="muted">Archived</StatusPill>}</td>
                      {manage && (
                        <td className="row-actions">
                          <button className="btn btn-small" onClick={() => setEditing(p)}>
                            Edit
                          </button>
                          <button className="btn btn-small" onClick={() => toggleArchive(p)}>
                            {p.active ? 'Archive' : 'Restore'}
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
        <Modal title={editing === 'new' ? 'Add product' : 'Edit product'} onClose={() => setEditing(null)}>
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

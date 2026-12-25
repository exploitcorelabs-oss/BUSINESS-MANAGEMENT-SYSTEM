import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import type { Page, Product } from '../../api/types';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import CameraScanner, { CameraButton } from '../../components/CameraScanner';
import Icon from '../../components/Icon';
import ProductForm from '../../components/ProductForm';
import { DataState, DataTable, Empty, Modal, PageHead, Pagination, SearchBox, StatusPill } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { money } from '../../lib/format';
import { useAsync, useDebounced } from '../../lib/useAsync';
import VariantsForm from './VariantsForm';

export default function ProductsPage() {
  const business = useBusiness();
  const { has } = useAuth();
  const navigate = useNavigate();
  const manage = has('PRODUCTS_MANAGE');
  const t = useT();
  const fmt = money(business);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('active');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState<'one' | 'variants' | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const dq = useDebounced(q);
  const categories = useAsync(() => api.get<string[]>('/api/products/categories'), []);
  const list = useAsync(() => api.get<Page<Product>>('/api/products', { q: dq, status, category, page, size: 25 }), [dq, status, category, page]);

  return (
    <div>
      <PageHead title={t('Products')}>
        {manage && (
          <>
            <Link className="btn" to="/products/import">
              <Icon name="upload" size={16} /> {t('Import')}
            </Link>
            <button className="btn" onClick={() => setAdding('variants')}>
              {t('Add with variants')}
            </button>
            <button className="btn btn-primary" onClick={() => setAdding('one')}>
              <Icon name="plus" size={16} /> {t('Add product')}
            </button>
          </>
        )}
      </PageHead>
      <div className="toolbar">
        <SearchBox value={q} onChange={(v) => (setQ(v), setPage(0))} placeholder={t('Search by name, category or scan a barcode')} />
        <CameraButton onClick={() => setCameraOpen(true)} />
        <select value={category} aria-label={t('Category')} onChange={(e) => (setCategory(e.target.value), setPage(0))}>
          <option value="">{t('Every category')}</option>
          {(categories.data ?? []).map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select value={status} aria-label={t('Status')} onChange={(e) => (setStatus(e.target.value), setPage(0))}>
          <option value="active">{t('Active')}</option>
          <option value="archived">{t('Archived')}</option>
          <option value="all">{t('All')}</option>
        </select>
      </div>
      {cameraOpen && <CameraScanner title={t('Find a product by barcode')} onClose={() => setCameraOpen(false)} onDetected={(code) => (setQ(code), setPage(0))} />}
      <DataState
        {...list}
        onRetry={list.reload}
        isEmpty={(d) => d.content.length === 0}
        empty={
          <Empty
            icon="box"
            title={t('No products here')}
            action={
              manage && (
                <button className="btn btn-primary" onClick={() => setAdding('one')}>
                  {t('Add product')}
                </button>
              )
            }
          >
            {t('Change the search, or add what you sell. Services count as products too.')}
          </Empty>
        }
      >
        {(data) => (
          <>
            <DataTable
              rows={data.content}
              rowKey={(p) => p.id}
              to={(p) => `/products/${p.id}`}
              cols={[
                {
                  head: t('Name'),
                  main: true,
                  cell: (p) => (
                    <>
                      {p.name}
                      {(p.barcode || p.sku) && <span className="sub mono">{p.barcode ?? p.sku}</span>}
                    </>
                  ),
                },
                { head: t('Category'), cell: (p) => p.category ?? '', bare: true },
                {
                  head: t('Stock'),
                  num: true,
                  cell: (p) =>
                    !p.trackStock ? (
                      <span className="muted">{t('not counted')}</span>
                    ) : (
                      <>
                        {p.lowStock && p.active && <StatusPill tone={p.stockQuantity <= 0 ? 'bad' : 'warn'}>{p.stockQuantity <= 0 ? t('Out') : t('Low')}</StatusPill>} {p.branchStock ?? p.stockQuantity} {p.unit}
                      </>
                    ),
                },
                has('COSTS_VIEW') && { head: t('Cost'), cell: (p) => (p.costPrice != null ? fmt(p.costPrice) : ''), num: true },
                status !== 'active' && { head: t('Status'), cell: (p) => <StatusPill tone={p.active ? 'ok' : 'muted'}>{p.active ? t('Active') : t('Archived')}</StatusPill>, bare: true },
                { head: t('Price'), cell: (p) => fmt(p.sellingPrice), num: true, side: true },
              ]}
            />
            <Pagination page={data} onPage={setPage} />
          </>
        )}
      </DataState>
      {adding === 'one' && (
        <Modal title={t('Add product')} onClose={() => setAdding(null)}>
          <ProductForm onCancel={() => setAdding(null)} onSaved={(p) => navigate(`/products/${p.id}`)} onOpenExisting={(p) => navigate(`/products/${p.id}`)} />
        </Modal>
      )}
      {adding === 'variants' && (
        <VariantsForm
          categories={categories.data ?? []}
          onClose={() => setAdding(null)}
          onSaved={() => {
            setAdding(null);
            list.reload();
            categories.reload();
          }}
        />
      )}
    </div>
  );
}

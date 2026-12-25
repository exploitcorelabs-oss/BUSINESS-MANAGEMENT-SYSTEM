import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { Movement, Page, Product } from '../../api/types';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import MovementTable from '../../components/MovementTable';
import ProductForm from '../../components/ProductForm';
import StockModal from '../../components/StockModal';
import { DataState, DataTable, Empty, ErrorBanner, Figure, Figures, Modal, PageHead, Pagination, StatusPill, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { money } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';

export default function ProductPage() {
  const id = Number(useParams().id);
  const business = useBusiness();
  const { has, uses } = useAuth();
  const t = useT();
  const fmt = money(business);
  const toast = useToast();
  const save = useSave();
  const [version, setVersion] = useState(0);
  const [dialog, setDialog] = useState<'edit' | 'receive' | 'adjust' | null>(null);
  const [page, setPage] = useState(0);
  const stockWork = has('INVENTORY_MANAGE') && uses('INVENTORY');
  const product = useAsync(() => api.get<Product>(`/api/products/${id}`), [id, version]);
  const stock = useAsync(() => api.get<{ branchId: number; branchName: string; quantity: number }[]>(`/api/products/${id}/stock`), [id, version]);
  const family = product.data?.familyId;
  const variants = useAsync(() => (family ? api.get<Page<Product>>('/api/products', { familyId: family, status: 'all', size: 100 }) : Promise.resolve(null)), [family, version]);
  const history = useAsync(() => (stockWork ? api.get<Page<Movement>>('/api/inventory/movements', { productId: id, page, size: 15 }) : Promise.resolve(null)), [id, stockWork, page, version]);
  const refresh = () => (setDialog(null), setVersion((v) => v + 1));

  return (
    <DataState {...product} onRetry={product.reload}>
      {(p) => {
        const margin = p.costPrice != null && p.sellingPrice > 0 ? Math.round(((p.sellingPrice - p.costPrice) / p.sellingPrice) * 100) : null;
        return (
          <div>
            <PageHead crumbs={[['/products', t('Products')]]} title={p.name} pill={!p.active && <StatusPill tone="muted">{t('Archived')}</StatusPill>} text={[p.category, p.description].filter(Boolean).join(' · ')}>
              {has('PRODUCTS_MANAGE') && (
                <button
                  className="btn btn-ghost"
                  disabled={save.busy}
                  onClick={() =>
                    save.run(async () => {
                      await api.post(`/api/products/${p.id}/${p.active ? 'archive' : 'restore'}`);
                      toast(p.active ? t('Archived. It can no longer be sold.') : t('Restored'));
                      refresh();
                    })
                  }
                >
                  {p.active ? t('Archive') : t('Restore')}
                </button>
              )}
              {stockWork && p.trackStock && p.active && (
                <>
                  <button className="btn" onClick={() => setDialog('adjust')}>
                    {t('Adjust stock')}
                  </button>
                  <button className="btn" onClick={() => setDialog('receive')}>
                    {t('Receive stock')}
                  </button>
                </>
              )}
              {has('PRODUCTS_MANAGE') && (
                <button className="btn btn-primary" onClick={() => setDialog('edit')}>
                  <Icon name="edit" size={16} /> {t('Edit')}
                </button>
              )}
            </PageHead>
            <ErrorBanner message={save.message} />
            <Figures>
              <Figure label={t('Price')} value={fmt(p.sellingPrice)} note={p.unit && t('per {unit}', { unit: p.unit })} />
              {p.costPrice != null && <Figure label={t('Cost')} value={fmt(p.costPrice)} note={margin !== null && t('{n}% margin', { n: margin })} />}
              {p.trackStock && <Figure label={t('In stock')} value={p.stockQuantity} tone={p.stockQuantity <= 0 ? 'bad' : p.lowStock ? 'warn' : undefined} note={t('alert at {n}', { n: p.lowStockThreshold })} />}
              {p.trackStock && p.costPrice != null && <Figure label={t('Stock value')} value={fmt(Math.max(p.stockQuantity, 0) * p.costPrice)} />}
            </Figures>
            <div className="split">
              <div className="stack">
                {variants.data && (
                  <section className="card">
                    <h2>{t('Variants')}</h2>
                    <DataTable
                      rows={variants.data.content}
                      rowKey={(v) => v.id}
                      to={(v) => `/products/${v.id}`}
                      cols={[
                        { head: t('Variant'), cell: (v) => <span className={v.id === p.id ? 'strong' : ''}>{v.variantLabel ?? v.name}</span>, main: true },
                        { head: t('Barcode'), cell: (v) => <span className="mono">{v.barcode}</span>, bare: true },
                        { head: t('In stock'), cell: (v) => v.stockQuantity, num: true },
                        { head: t('Price'), cell: (v) => fmt(v.sellingPrice), num: true, side: true },
                      ]}
                    />
                  </section>
                )}
                {stockWork && p.trackStock && (
                  <section className="card">
                    <h2>{t('Movement history')}</h2>
                    <DataState {...history} onRetry={history.reload} isEmpty={(d) => d!.content.length === 0} empty={<Empty compact>{t('No stock movements yet.')}</Empty>}>
                      {(h) => (
                        <>
                          <MovementTable rows={h!.content} product={false} />
                          <Pagination page={h!} onPage={setPage} />
                        </>
                      )}
                    </DataState>
                  </section>
                )}
                {!p.trackStock && <Empty icon="day" title={t('Stock is not counted for this')}>{t('It can always be sold. Edit it to start counting.')}</Empty>}
              </div>
              <aside className="stack">
                <section className="card">
                  <h2>{t('Details')}</h2>
                  <dl className="kv">
                    <dt>{t('Barcode')}</dt>
                    <dd className="mono">{p.barcode ?? '–'}</dd>
                    <dt>{t('Item code')}</dt>
                    <dd className="mono">{p.sku ?? '–'}</dd>
                    <dt>{t(business.taxLabel)}</dt>
                    <dd>{p.taxRate}%</dd>
                    <dt>{t('Batches')}</dt>
                    <dd>{p.trackBatches ? <Link to="/inventory/batches">{t('Tracked')}</Link> : t('Not tracked')}</dd>
                  </dl>
                </section>
                {p.trackStock && (stock.data ?? []).length > 1 && (
                  <section className="card">
                    <h2>{t('Where it is')}</h2>
                    <ul className="plain-list">
                      {stock.data!.map((b) => (
                        <li key={b.branchId}>
                          <span>{b.branchName}</span>
                          <span className={'strong' + (b.quantity < 0 ? ' text-bad' : '')}>{b.quantity}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </aside>
            </div>
            {dialog === 'edit' && (
              <Modal title={t('Edit product')} onClose={() => setDialog(null)}>
                <ProductForm product={p} onCancel={() => setDialog(null)} onSaved={() => (toast(t('Saved')), refresh())} />
              </Modal>
            )}
            {(dialog === 'receive' || dialog === 'adjust') && <StockModal kind={dialog} product={p} onClose={() => setDialog(null)} onDone={refresh} />}
          </div>
        );
      }}
    </DataState>
  );
}

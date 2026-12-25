import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { Page, Product } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import CameraScanner, { CameraButton } from '../../components/CameraScanner';
import StockModal from '../../components/StockModal';
import { DataState, DataTable, Empty, PageHead, Pagination, SearchBox, StatusPill } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { useAsync, useDebounced } from '../../lib/useAsync';

export default function StockLevelsPage() {
  const t = useT();
  const { branches, branchId } = useAuth();
  const [params, setParams] = useSearchParams();
  const lowOnly = params.get('low') === '1';
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const [action, setAction] = useState<{ kind: 'receive' | 'adjust'; product: Product } | null>(null);
  const [camera, setCamera] = useState(false);
  const dq = useDebounced(q);
  const list = useAsync(() => api.get<Page<Product>>('/api/products', { q: dq, lowStock: lowOnly, page, size: 25, sort: 'stock' }), [dq, lowOnly, page]);
  const here = branchId !== null && branches.length > 1;

  // Scanning a known product opens "Receive stock" for it; anything else becomes the search text.
  const scanned = async (code: string) => {
    try {
      setAction({ kind: 'receive', product: await api.get<Product>(`/api/products/barcode/${encodeURIComponent(code)}`) });
    } catch {
      setQ(code);
      setPage(0);
    }
  };

  return (
    <div>
      <PageHead title={t('Stock levels')} text={here ? t('Quantities at {branch}. Choose “All branches” at the top for the total.', { branch: branches.find((b) => b.id === branchId)?.name ?? '' }) : undefined}>
        <Link className="btn" to="/inventory/count">
          {t('Count stock')}
        </Link>
        {branches.length > 1 && (
          <Link className="btn btn-primary" to="/transfers?new=1">
            {t('Move stock')}
          </Link>
        )}
      </PageHead>
      <div className="toolbar">
        <SearchBox value={q} onChange={(v) => (setQ(v), setPage(0))} placeholder={t('Search or scan a product')} />
        <CameraButton label={t('Scan to receive')} onClick={() => setCamera(true)} />
        <label className="check">
          <input type="checkbox" checked={lowOnly} onChange={(e) => (setParams(e.target.checked ? { low: '1' } : {}), setPage(0))} /> {t('Low stock only')}
        </label>
      </div>
      {camera && <CameraScanner title={t('Scan a product to receive stock')} onClose={() => setCamera(false)} onDetected={scanned} />}
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.content.length === 0} empty={<Empty icon={lowOnly ? 'check' : 'box'} title={lowOnly ? t('Nothing is running low') : t('No products match.')} />}>
        {(d) => (
          <>
            <DataTable
              rows={d.content.filter((p) => p.trackStock)}
              rowKey={(p) => p.id}
              to={(p) => `/products/${p.id}`}
              cols={[
                {
                  head: t('Product'),
                  main: true,
                  cell: (p) => (
                    <>
                      {p.name}
                      {p.barcode && <span className="sub mono">{p.barcode}</span>}
                    </>
                  ),
                },
                { head: t('Category'), cell: (p) => p.category, bare: true },
                { head: t('Status'), cell: (p) => p.lowStock && <StatusPill tone={p.stockQuantity <= 0 ? 'bad' : 'warn'}>{p.stockQuantity <= 0 ? t('Out of stock') : t('Low stock')}</StatusPill>, bare: true },
                { head: t('Alert at'), cell: (p) => p.lowStockThreshold, num: true },
                here && { head: t('All branches'), cell: (p) => p.stockQuantity, num: true },
                { head: here ? t('Here') : t('In stock'), cell: (p) => <span className="strong">{p.branchStock ?? p.stockQuantity}</span>, num: true, side: true },
                {
                  head: '',
                  actions: true,
                  cell: (p) => (
                    <>
                      <button className="btn btn-small" onClick={() => setAction({ kind: 'receive', product: p })}>
                        {t('Receive')}
                      </button>
                      <button className="btn btn-small" onClick={() => setAction({ kind: 'adjust', product: p })}>
                        {t('Adjust')}
                      </button>
                    </>
                  ),
                },
              ]}
            />
            <Pagination page={d} onPage={setPage} />
          </>
        )}
      </DataState>
      {action && (
        <StockModal
          {...action}
          onClose={() => setAction(null)}
          onDone={() => {
            setAction(null);
            list.reload();
          }}
        />
      )}
    </div>
  );
}

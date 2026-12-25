import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import type { ReorderSuggestion } from '../../api/types';
import { useBusiness } from '../../auth/AuthContext';
import { DataState, DataTable, Empty, PageHead } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { money } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';

export default function ReorderPage() {
  const t = useT();
  const navigate = useNavigate();
  const fmt = money(useBusiness());
  const [cover, setCover] = useState(14);
  const [skip, setSkip] = useState<number[]>([]);
  const list = useAsync(() => api.get<ReorderSuggestion[]>('/api/purchase-orders/suggestions', { coverDays: cover }), [cover]);
  const chosen = (list.data ?? []).filter((r) => !skip.includes(r.productId));
  return (
    <div>
      <PageHead crumbs={[['/purchasing', t('Purchase orders')]]} title={t('What to reorder')} text={t('Based on what you sold in the last 30 days, what is in stock and what is already on order.')}>
        <button
          className="btn btn-primary"
          disabled={chosen.length === 0}
          onClick={() => navigate('/purchasing/new', { state: { lines: chosen.map((r) => ({ productId: r.productId, name: r.name, quantity: String(r.suggestedQuantity), unitCost: r.lastUnitCost?.toFixed(2) ?? '' })) } })}
        >
          {t('Order {n} products', { n: chosen.length })}
        </button>
      </PageHead>
      <div className="toolbar">
        <label className="inline">
          {t('Enough stock for')}
          <select value={cover} onChange={(e) => setCover(Number(e.target.value))}>
            {[7, 14, 30, 60].map((n) => (
              <option key={n} value={n}>
                {t('{n} days', { n })}
              </option>
            ))}
          </select>
        </label>
      </div>
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.length === 0} empty={<Empty icon="check" title={t('Nothing needs ordering')}>{t('Stock covers this period at the current selling rate.')}</Empty>}>
        {(d) => (
          <DataTable
            rows={d}
            rowKey={(r) => r.productId}
            cols={[
              {
                head: t('Product'),
                main: true,
                cell: (r) => (
                  <label className="check">
                    <input type="checkbox" checked={!skip.includes(r.productId)} onChange={(e) => setSkip(e.target.checked ? skip.filter((x) => x !== r.productId) : [...skip, r.productId])} /> {r.name}
                  </label>
                ),
              },
              { head: t('Category'), cell: (r) => r.category },
              { head: t('In stock'), cell: (r) => <span className={r.stock <= 0 ? 'text-bad' : ''}>{r.stock}</span>, num: true },
              { head: t('On order'), cell: (r) => r.onOrder || '', num: true },
              { head: t('Sold per day'), cell: (r) => r.averageDailySales, num: true },
              { head: t('Days left'), cell: (r) => r.daysOfStockLeft ?? '–', num: true },
              { head: t('Last cost'), cell: (r) => r.lastUnitCost != null && fmt(r.lastUnitCost), num: true },
              { head: t('Order'), cell: (r) => <span className="strong">{r.suggestedQuantity}</span>, num: true, side: true },
            ]}
          />
        )}
      </DataState>
    </div>
  );
}

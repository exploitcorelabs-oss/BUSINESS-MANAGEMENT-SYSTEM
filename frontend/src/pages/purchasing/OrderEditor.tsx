import { useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { Product, PurchaseOrder, Supplier } from '../../api/types';
import { useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import ProductSearch from '../../components/ProductSearch';
import SupplierForm from '../../components/SupplierForm';
import { DataTable, Empty, ErrorBanner, Field, PageHead, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { money } from '../../lib/format';
import { fromCents, inputAmount, toCents } from '../../lib/money';
import { useAsync } from '../../lib/useAsync';

interface Line {
  productId: number;
  name: string;
  quantity: string;
  unitCost: string;
}

export default function OrderEditor() {
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const fmt = money(useBusiness());
  const [params] = useSearchParams();
  const preset = useLocation().state as { lines?: Line[] } | null;
  const [supplierId, setSupplierId] = useState(params.get('supplier') ?? '');
  const [expectedDate, setExpectedDate] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Line[]>(preset?.lines ?? []);
  const [adding, setAdding] = useState(false);
  const save = useSave();
  const suppliers = useAsync(() => api.get<Supplier[]>('/api/suppliers'), []);
  const edit = (id: number, patch: Partial<Line>) => setLines(lines.map((l) => (l.productId === id ? { ...l, ...patch } : l)));
  const add = (p: Product) =>
    setLines((all) =>
      all.some((l) => l.productId === p.id)
        ? all.map((l) => (l.productId === p.id ? { ...l, quantity: String(Number(l.quantity || 0) + 1) } : l))
        : [...all, { productId: p.id, name: p.name, quantity: '1', unitCost: p.costPrice != null ? inputAmount(p.costPrice) : '' }],
    );
  const lineTotal = (l: Line) => fromCents(toCents(l.unitCost || 0) * Math.floor(Number(l.quantity || 0)));
  const total = lines.reduce((sum, l) => sum + lineTotal(l), 0);

  return (
    <div>
      <PageHead crumbs={[['/purchasing', t('Purchase orders')]]} title={t('New purchase order')} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save.run(async () => {
            const o = await api.post<PurchaseOrder>('/api/purchase-orders', {
              supplierId: Number(supplierId),
              expectedDate: expectedDate || null,
              note: note.trim() || null,
              items: lines.map((l) => ({ productId: l.productId, quantity: Number(l.quantity), unitCost: l.unitCost })),
            });
            toast(t('Order {number} saved', { number: o.poNumber }));
            navigate(`/purchasing/${o.id}`);
          });
        }}
      >
        <ErrorBanner message={save.message} />
        <section className="card">
          <div className="grid-2">
            <Field label={t('Supplier')} error={save.field('supplierId')}>
              <div className="input-with-button">
                <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} required>
                  <option value="">{t('Choose a supplier')}</option>
                  {(suppliers.data ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn" onClick={() => setAdding(true)}>
                  {t('New')}
                </button>
              </div>
            </Field>
            <Field label={t('Expected on')} optional>
              <input type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />
            </Field>
          </div>
        </section>
        <section className="card" style={{ marginTop: '1rem' }}>
          <ProductSearch onPick={add} stockOnly />
          <div style={{ margin: '0.9rem 0' }}>
            {lines.length === 0 ? (
              <Empty compact>{t('Search for a product above to add it.')}</Empty>
            ) : (
              <DataTable
                rows={lines}
                rowKey={(l) => l.productId}
                cols={[
                  { head: t('Product'), cell: (l) => l.name, main: true },
                  { head: t('Quantity'), num: true, cell: (l) => <input className="qty-input" type="number" min={1} step={1} required value={l.quantity} onChange={(e) => edit(l.productId, { quantity: e.target.value })} aria-label={t('Quantity of {name}', { name: l.name })} /> },
                  { head: t('Cost each'), num: true, cell: (l) => <input className="disc-input" type="number" min={0} step="0.01" required value={l.unitCost} onChange={(e) => edit(l.productId, { unitCost: e.target.value })} aria-label={t('Cost of {name}', { name: l.name })} /> },
                  { head: t('Total'), cell: (l) => fmt(lineTotal(l)), num: true, side: true },
                  {
                    head: '',
                    actions: true,
                    cell: (l) => (
                      <button type="button" className="icon-btn" aria-label={t('Remove {name}', { name: l.name })} onClick={() => setLines(lines.filter((x) => x !== l))}>
                        <Icon name="trash" size={16} />
                      </button>
                    ),
                  },
                ]}
              />
            )}
          </div>
          <div className="grid-2">
            <Field label={t('Note for the supplier')} optional>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
            </Field>
            <dl className="totals">
              <div className="grand">
                <dt>{t('Order total')}</dt>
                <dd>{fmt(total)}</dd>
              </div>
            </dl>
          </div>
          <div className="actions">
            <button type="button" className="btn" onClick={() => navigate(-1)}>
              {t('Cancel')}
            </button>
            <button className="btn btn-primary" disabled={save.busy || lines.length === 0}>
              {save.busy ? t('Saving…') : t('Save order')}
            </button>
          </div>
        </section>
      </form>
      {adding && (
        <SupplierForm
          onClose={() => setAdding(false)}
          onSaved={(s) => {
            setAdding(false);
            suppliers.reload();
            setSupplierId(String(s.id));
          }}
        />
      )}
    </div>
  );
}

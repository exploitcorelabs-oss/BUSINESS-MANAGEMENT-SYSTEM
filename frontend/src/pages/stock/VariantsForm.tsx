import { useState } from 'react';
import { api } from '../../api/client';
import { useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import { ErrorBanner, Field, Modal, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';

const blank = { label: '', barcode: '', sellingPrice: '', costPrice: '', initialStock: '' };

/** One product in several sizes or colours. Each variant gets its own price, barcode and stock. */
export default function VariantsForm({ categories, onClose, onSaved }: { categories: string[]; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const toast = useToast();
  const business = useBusiness();
  const [form, setForm] = useState({ name: '', category: '', lowStockThreshold: '5', taxRate: String(business.defaultTaxRate) });
  const [rows, setRows] = useState([blank, blank]);
  const save = useSave();
  const edit = (i: number, patch: Partial<typeof blank>) => setRows(rows.map((r, j) => (i === j ? { ...r, ...patch } : r)));
  const cell = (i: number, key: keyof typeof blank, label: string, money?: boolean) => (
    <input
      className={key === 'label' || key === 'barcode' ? undefined : 'disc-input'}
      style={key === 'label' || key === 'barcode' ? { width: 130 } : undefined}
      type={key === 'label' || key === 'barcode' ? 'text' : 'number'}
      min={0}
      step={money ? '0.01' : 1}
      value={rows[i][key]}
      required={key === 'label' || key === 'sellingPrice'}
      onChange={(e) => edit(i, { [key]: e.target.value })}
      aria-label={label}
    />
  );
  return (
    <Modal title={t('Add product with variants')} onClose={onClose} wide>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save.run(async () => {
            await api.post('/api/products/variants', {
              ...form,
              category: form.category || null,
              taxRate: form.taxRate || null,
              lowStockThreshold: Number(form.lowStockThreshold || 0),
              variants: rows.map((r) => ({ ...r, barcode: r.barcode.trim() || null, costPrice: r.costPrice || null, initialStock: Number(r.initialStock || 0) })),
            });
            toast(t('{n} variants added', { n: rows.length }));
            onSaved();
          });
        }}
      >
        <ErrorBanner message={save.message} />
        <div className="grid-2">
          <Field label={t('Product name')} error={save.field('name')}>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={90} placeholder={t('e.g. School shirt')} />
          </Field>
          <Field label={t('Category')} optional>
            <input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} list="variant-categories" maxLength={100} />
            <datalist id="variant-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label={t('Low-stock alert at')}>
            <input type="number" min={0} step={1} value={form.lowStockThreshold} onChange={(e) => setForm({ ...form, lowStockThreshold: e.target.value })} required />
          </Field>
          <Field label={t('{tax} rate %', { tax: t(business.taxLabel) })}>
            <input type="number" min={0} max={100} step="0.001" value={form.taxRate} onChange={(e) => setForm({ ...form, taxRate: e.target.value })} />
          </Field>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('Size, colour…')}</th>
                <th>{t('Barcode')}</th>
                <th>{t('Price')}</th>
                <th>{t('Cost')}</th>
                <th>{t('Opening stock')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((_, i) => (
                <tr key={i}>
                  <td>{cell(i, 'label', t('Size, colour…'))}</td>
                  <td>{cell(i, 'barcode', t('Barcode'))}</td>
                  <td>{cell(i, 'sellingPrice', t('Price'), true)}</td>
                  <td>{cell(i, 'costPrice', t('Cost'), true)}</td>
                  <td>{cell(i, 'initialStock', t('Opening stock'))}</td>
                  <td>
                    <button type="button" className="icon-btn" disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={t('Remove')}>
                      <Icon name="trash" size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <button type="button" className="btn btn-small" onClick={() => setRows([...rows, { ...blank, sellingPrice: rows[rows.length - 1].sellingPrice, costPrice: rows[rows.length - 1].costPrice }])}>
            <Icon name="plus" size={15} /> {t('Add a variant')}
          </button>
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn btn-primary" disabled={save.busy}>
            {save.busy ? t('Saving…') : t('Add {n} variants', { n: rows.length })}
          </button>
        </div>
      </form>
    </Modal>
  );
}

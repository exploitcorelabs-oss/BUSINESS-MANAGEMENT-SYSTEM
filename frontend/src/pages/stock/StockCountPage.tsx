import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import type { Page, Product } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import ProductSearch from '../../components/ProductSearch';
import { Alert, DataTable, Empty, ErrorBanner, Field, PageHead, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { useAsync } from '../../lib/useAsync';

interface Line {
  id: number;
  name: string;
  expected: number;
  counted: string;
}
const KEY = 'bms.count';

/** A counting sheet: scan or search each product, type what is on the shelf, then save all differences together. */
export default function StockCountPage() {
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const { branches, branchId } = useAuth();
  const where = branches.find((b) => b.id === branchId) ?? branches.find((b) => b.isDefault) ?? branches[0];
  const key = `${KEY}.${where?.id ?? 0}`;
  const [lines, setLines] = useState<Line[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? '[]') as Line[];
    } catch {
      return [];
    }
  });
  const [reason, setReason] = useState('');
  const save = useSave();
  const categories = useAsync(() => api.get<string[]>('/api/products/categories'), []);
  useEffect(() => localStorage.setItem(key, JSON.stringify(lines)), [key, lines]);

  const stock = (p: Product) => p.branchStock ?? p.stockQuantity;
  const add = (p: Product) => setLines((all) => (all.some((l) => l.id === p.id) ? all : [{ id: p.id, name: p.name, expected: stock(p), counted: '' }, ...all]));
  const addCategory = (category: string) =>
    save.run(async () => {
      const page = await api.get<Page<Product>>('/api/products', { category, size: 100 });
      setLines((all) => [...all, ...page.content.filter((p) => p.trackStock && !all.some((l) => l.id === p.id)).map((p) => ({ id: p.id, name: p.name, expected: stock(p), counted: '' }))]);
    });
  const counted = lines.filter((l) => l.counted !== '');
  const different = counted.filter((l) => Number(l.counted) !== l.expected);

  if (branches.length > 1 && branchId === null) {
    return (
      <div>
        <PageHead title={t('Stock count')} />
        <Empty icon="store" title={t('Which place are you counting?')}>
          {t('Choose one branch at the top of the page, then start.')}
        </Empty>
      </div>
    );
  }
  return (
    <div>
      <PageHead title={t('Stock count')} text={where && branches.length > 1 ? t('Counting at {branch}. The sheet stays on this device until you save it.', { branch: where.name }) : t('The sheet stays on this device until you save it.')} />
      <section className="card" style={{ marginBottom: '1rem' }}>
        <div className="grid-2">
          <div className="field">
            <span className="field-label">{t('Scan or search')}</span>
            <ProductSearch onPick={add} stockOnly placeholder={t('Product on the shelf')} />
          </div>
          <Field label={t('Or add a whole category')}>
            <select value="" onChange={(e) => e.target.value && void addCategory(e.target.value)}>
              <option value="">{t('Choose a category')}</option>
              {(categories.data ?? []).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
        </div>
      </section>
      <ErrorBanner message={save.message} />
      {lines.length === 0 ? (
        <Empty icon="task" title={t('Your counting sheet is empty')}>
          {t('Scan the first product on the shelf. Products you do not add are left as they are.')}
        </Empty>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save.run(async () => {
              const r = await api.post<{ changed: number }>('/api/inventory/count', { items: counted.map((l) => ({ productId: l.id, counted: Number(l.counted) })), reason });
              setLines([]);
              localStorage.removeItem(key);
              toast(t('Count saved, {n} products corrected', { n: r.changed }));
              navigate('/inventory/movements');
            });
          }}
        >
          <DataTable
            rows={lines}
            rowKey={(l) => l.id}
            cols={[
              { head: t('Product'), cell: (l) => l.name, main: true },
              { head: t('System says'), cell: (l) => l.expected, num: true },
              {
                head: t('Counted'),
                num: true,
                side: true,
                cell: (l) => (
                  <input className="qty-input" type="number" min={0} step={1} inputMode="numeric" value={l.counted} onChange={(e) => setLines(lines.map((x) => (x.id === l.id ? { ...x, counted: e.target.value } : x)))} aria-label={t('Counted {name}', { name: l.name })} />
                ),
              },
              {
                head: t('Difference'),
                num: true,
                cell: (l) => {
                  const d = Number(l.counted) - l.expected;
                  return l.counted === '' ? '' : <span className={d < 0 ? 'text-bad strong' : d > 0 ? 'text-ok strong' : 'muted'}>{d > 0 ? `+${d}` : d}</span>;
                },
              },
              { head: '', actions: true, cell: (l) => <button type="button" className="icon-btn" onClick={() => setLines(lines.filter((x) => x.id !== l.id))} aria-label={t('Remove {name}', { name: l.name })}><Icon name="trash" size={16} /></button> },
            ]}
          />
          <section className="card" style={{ marginTop: '1rem' }}>
            {counted.length > 0 && (
              <Alert tone={different.length > 0 ? 'warn' : 'ok'}>
                {different.length > 0 ? t('{n} of {all} products differ from the system.', { n: different.length, all: counted.length }) : t('Everything counted so far matches.')}
              </Alert>
            )}
            <Field label={t('What is this count?')}>
              <input value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={500} placeholder={t('e.g. Monthly count')} />
            </Field>
            <div className="actions">
              <button type="button" className="btn btn-ghost" onClick={() => setLines([])}>
                {t('Empty the sheet')}
              </button>
              <button className="btn btn-primary" disabled={save.busy || counted.length === 0}>
                {save.busy ? t('Saving…') : t('Save count')}
              </button>
            </div>
          </section>
        </form>
      )}
    </div>
  );
}

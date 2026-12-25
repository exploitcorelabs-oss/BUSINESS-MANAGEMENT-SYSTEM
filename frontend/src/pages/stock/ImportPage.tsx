import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, saveFile } from '../../api/client';
import { useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import { Alert, DataTable, ErrorBanner, Field, PageHead, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { parseCsv, readProducts, toCsv } from '../../lib/csv';
import { money } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';

/** Brings in a product list from a spreadsheet: choose a CSV file or paste the cells, check them, then save. */
export default function ImportPage() {
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const fmt = money(useBusiness());
  const [text, setText] = useState('');
  const save = useSave();
  const existing = useAsync(() => api.get<string[]>('/api/products/categories'), []);
  const read = useMemo(() => readProducts(parseCsv(text)), [text]);
  const problems = { name: t('no name'), price: t('the price is not a number'), cost: t('the cost is not a number'), stock: t('stock must be a whole number') };
  const newCategories = [...new Set(read.products.map((p) => p.category).filter((c): c is string => !!c && !(existing.data ?? []).includes(c)))];

  return (
    <div>
      <PageHead crumbs={[['/products', t('Products')]]} title={t('Import products')} text={t('The first row must hold the column names. Name and price are needed; the rest is optional.')}>
        <button
          className="btn"
          onClick={() =>
            saveFile(
              new Blob([toCsv([['Name', 'Price', 'Cost', 'Stock', 'Low stock', 'Barcode', 'SKU', 'Category', 'Unit']])], { type: 'text/csv' }),
              'products.csv',
            )
          }
        >
          <Icon name="download" size={16} /> {t('Get an empty file')}
        </button>
      </PageHead>
      <section className="card">
        <Field label={t('CSV file')}>
          <input type="file" accept=".csv,.txt,text/csv" onChange={(e) => e.target.files?.[0]?.text().then(setText)} />
        </Field>
        <Field label={t('Or paste cells from a spreadsheet')}>
          <textarea className="mono" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Name\tPrice\tCost\tStock'} />
        </Field>
        <ErrorBanner message={save.message} />
        {text.trim() && read.missing.length > 0 && (
          <Alert tone="warn">
            {read.missing.includes('name') && <div>{t('There is no column called “Name”.')}</div>}
            {read.missing.includes('price') && <div>{t('There is no column called “Price”.')}</div>}
          </Alert>
        )}
        {read.problems.length > 0 && (
          <Alert tone="warn">
            {t('{n} rows cannot be used and will be left out:', { n: read.problems.length })}
            {read.problems.slice(0, 8).map((p) => (
              <div key={p.row}>{t('Row {row}: {problem}', { row: p.row, problem: problems[p.problem] })}</div>
            ))}
          </Alert>
        )}
        {newCategories.length > 0 && <p className="muted">{t('New categories: {names}', { names: newCategories.slice(0, 12).join(', ') })}</p>}
        <div className="actions">
          <button
            className="btn btn-primary"
            disabled={save.busy || read.products.length === 0}
            onClick={() =>
              save.run(async () => {
                const r = await api.post<{ created: number }>('/api/products/import', { products: read.products });
                toast(t('{n} products added', { n: r.created }));
                navigate('/products');
              })
            }
          >
            {save.busy ? t('Saving…') : t('Add {n} products', { n: read.products.length })}
          </button>
        </div>
      </section>
      {read.products.length > 0 && (
        <section style={{ marginTop: '1rem' }}>
          <h2 style={{ marginBottom: '0.6rem' }}>{t('What will be added')}</h2>
          <DataTable
            rows={read.products.slice(0, 100).map((p, i) => ({ ...p, i }))}
            rowKey={(p) => p.i}
            cols={[
              { head: t('Name'), cell: (p) => p.name, main: true },
              { head: t('Barcode'), cell: (p) => p.barcode },
              { head: t('Category'), cell: (p) => p.category },
              { head: t('Stock'), cell: (p) => p.initialStock, num: true },
              { head: t('Cost'), cell: (p) => p.costPrice && fmt(Number(p.costPrice)), num: true },
              { head: t('Price'), cell: (p) => fmt(Number(p.sellingPrice)), num: true, side: true },
            ]}
          />
          {read.products.length > 100 && <p className="muted">{t('and {n} more', { n: read.products.length - 100 })}</p>}
        </section>
      )}
    </div>
  );
}

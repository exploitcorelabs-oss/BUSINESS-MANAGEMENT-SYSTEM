import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { Customer, Product, SaleDetail } from '../../api/types';
import { useBusiness } from '../../auth/AuthContext';
import CustomerPicker from '../../components/CustomerPicker';
import Icon from '../../components/Icon';
import ProductSearch from '../../components/ProductSearch';
import { DataTable, Empty, ErrorBanner, Field, PageHead, Spinner, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { addDays, money, todayIn, uuid } from '../../lib/format';
import { cartTotals, fromCents, inputAmount, lineTotals } from '../../lib/money';
import type { DocDetail } from './DocumentPage';

interface Line {
  productId: number;
  name: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  taxRate: number;
}

/** Writes a quotation, an order or an invoice; they differ only in what happens when they are saved. */
export default function DocumentEditor({ kind }: { kind: 'QUOTE' | 'ORDER' | 'INVOICE' }) {
  const { id } = useParams();
  const [params] = useSearchParams();
  const t = useT();
  const business = useBusiness();
  const fmt = money(business);
  const navigate = useNavigate();
  const toast = useToast();
  const today = todayIn(business.timezone);
  const [requestId] = useState(uuid);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [dueDate, setDueDate] = useState(kind === 'INVOICE' ? addDays(today, business.invoiceTermsDays) : kind === 'QUOTE' ? addDays(today, 14) : '');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [ready, setReady] = useState(!id);
  const save = useSave();
  const customerId = params.get('customer');

  useEffect(() => {
    if (id) {
      void save.run(async () => {
        const d = await api.get<DocDetail>(`/api/sales-documents/${id}`);
        setCustomer(await api.get<Customer>(`/api/customers/${d.customerId}`));
        setDueDate(d.dueDate ?? '');
        setNote(d.note ?? '');
        setLines(d.items.map((i) => ({ productId: i.productId, name: i.productName, quantity: String(i.quantity), unitPrice: inputAmount(i.unitPrice), discount: i.discountAmount ? inputAmount(i.discountAmount) : '', taxRate: i.taxRate })));
        setReady(true);
      });
    } else if (customerId) {
      api.get<Customer>(`/api/customers/${customerId}`).then(setCustomer, () => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, customerId]);

  const add = (p: Product) =>
    setLines((all) =>
      all.some((l) => l.productId === p.id)
        ? all.map((l) => (l.productId === p.id ? { ...l, quantity: String(Number(l.quantity || 0) + 1) } : l))
        : [...all, { productId: p.id, name: p.name, quantity: '1', unitPrice: inputAmount(p.sellingPrice), discount: '', taxRate: p.taxRate }],
    );
  const edit = (productId: number, patch: Partial<Line>) => setLines(lines.map((l) => (l.productId === productId ? { ...l, ...patch } : l)));
  const calc = lines.map((l) => ({ unitPrice: Number(l.unitPrice || 0), quantity: Math.floor(Number(l.quantity || 0)), discount: Number(l.discount || 0), taxRate: l.taxRate }));
  const totals = cartTotals(calc, business.pricesIncludeTax);

  const names = { QUOTE: [t('New quotation'), t('Quotations'), '/quotes'], ORDER: [t('New order'), t('Customer orders'), '/orders'], INVOICE: [t('New invoice'), t('Invoices'), '/invoices'] } as const;
  const [title, list, base] = names[kind];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!customer) return save.setError(t('Choose a customer first'));
    if (lines.length === 0) return save.setError(t('Add at least one product'));
    const items = lines.map((l) => ({ productId: l.productId, quantity: Math.floor(Number(l.quantity)), unitPrice: l.unitPrice, discount: l.discount || null }));
    void save.run(async () => {
      if (kind === 'INVOICE') {
        const sale = await api.post<SaleDetail>('/api/invoices', { clientRequestId: requestId, customerId: customer.id, dueDate: dueDate || null, note: note.trim() || null, items });
        toast(t('Invoice {number} made', { number: sale.receiptNumber }));
        navigate(`/sales/${sale.id}`, { replace: true });
      } else {
        const body = { type: kind, customerId: customer.id, dueDate: dueDate || null, note: note.trim() || null, items };
        const d = id ? await api.put<DocDetail>(`/api/sales-documents/${id}`, body) : await api.post<DocDetail>('/api/sales-documents', body);
        toast(t('Saved'));
        navigate(`${base}/${d.id}`, { replace: true });
      }
    });
  };

  if (!ready) return save.message ? <ErrorBanner message={save.message} /> : <Spinner />;
  return (
    <form onSubmit={submit}>
      <PageHead title={id ? t('Edit') : title} crumbs={[[base, list]]} text={kind === 'INVOICE' ? t('The goods leave stock now and the customer owes the total until they pay.') : undefined} />
      <ErrorBanner message={save.message} />
      <div className="split">
        <div className="stack">
          <section className="card">
            <div className="grid-2">
              <div className="field">
                <span className="field-label">{t('Customer')}</span>
                <CustomerPicker value={customer} onChange={setCustomer} required />
              </div>
              <Field label={kind === 'QUOTE' ? t('Valid until') : kind === 'ORDER' ? t('Wanted by') : t('Payment due')} optional={kind !== 'INVOICE'}>
                <input type="date" value={dueDate} min={id ? undefined : today} required={kind === 'INVOICE'} onChange={(e) => setDueDate(e.target.value)} />
              </Field>
            </div>
          </section>
          <section className="card">
            <h2>{t('Items')}</h2>
            <ProductSearch onPick={add} showPrice />
            <div style={{ marginTop: '0.8rem' }}>
              {lines.length === 0 ? (
                <Empty compact>{t('Search for a product above to add it.')}</Empty>
              ) : (
                <DataTable
                  rows={lines.map((l, i) => ({ ...l, i }))}
                  rowKey={(l) => l.productId}
                  cols={[
                    { head: t('Item'), cell: (l) => l.name, main: true },
                    { head: t('Qty'), num: true, cell: (l) => <input className="qty-input" type="number" min={1} step={1} inputMode="numeric" required value={l.quantity} onChange={(e) => edit(l.productId, { quantity: e.target.value })} aria-label={t('Quantity of {name}', { name: l.name })} /> },
                    { head: t('Price'), num: true, cell: (l) => <input className="disc-input" type="number" min={0} step="0.01" inputMode="decimal" required value={l.unitPrice} onChange={(e) => edit(l.productId, { unitPrice: e.target.value })} aria-label={t('Price of {name}', { name: l.name })} /> },
                    { head: t('Discount'), num: true, cell: (l) => <input className="disc-input" type="number" min={0} step="0.01" inputMode="decimal" placeholder="0.00" value={l.discount} onChange={(e) => edit(l.productId, { discount: e.target.value })} aria-label={t('Discount on {name}', { name: l.name })} /> },
                    { head: t('Total'), num: true, side: true, cell: (l) => fmt(fromCents(lineTotals(calc[l.i], business.pricesIncludeTax).totalCents)) },
                    { head: '', actions: true, cell: (l) => <button type="button" className="icon-btn" aria-label={t('Remove {name}', { name: l.name })} onClick={() => setLines(lines.filter((x) => x.productId !== l.productId))}><Icon name="trash" size={17} /></button> },
                  ]}
                />
              )}
            </div>
          </section>
          <section className="card">
            <Field label={t('Message to the customer')} optional hint={t('Printed under the total.')}>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
            </Field>
          </section>
        </div>
        <aside className="card" style={{ position: 'sticky', top: 76 }}>
          <dl className="totals">
            <dt>{t('Subtotal')}</dt>
            <dd>{fmt(fromCents(totals.subtotalCents))}</dd>
            {totals.discountCents > 0 && (
              <>
                <dt>{t('Discounts')}</dt>
                <dd>−{fmt(fromCents(totals.discountCents))}</dd>
              </>
            )}
            <dt>
              {t(business.taxLabel)}
              {business.pricesIncludeTax ? ` (${t('included')})` : ''}
            </dt>
            <dd>{fmt(fromCents(totals.taxCents))}</dd>
            <dt className="grand">{t('Total')}</dt>
            <dd className="grand">{fmt(fromCents(totals.totalCents))}</dd>
          </dl>
          <button className="btn btn-primary btn-block" style={{ marginTop: '1rem' }} disabled={save.busy}>
            {save.busy ? t('Saving…') : kind === 'INVOICE' ? t('Make invoice') : t('Save')}
          </button>
        </aside>
      </div>
    </form>
  );
}

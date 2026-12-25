import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { SaleDetail } from '../../api/types';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import Paper from '../../components/Paper';
import { DataState, ErrorBanner, FormModal, PageHead, StatusPill, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { addDays, todayIn, uuid } from '../../lib/format';
import { documentStatuses, toneOf } from '../../lib/labels';
import { useAsync } from '../../lib/useAsync';
import type { DocRow } from './DocumentsPage';

export interface DocDetail extends DocRow {
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  note?: string;
  userName: string;
  branchName: string;
  saleId?: number;
  invoiceNumber?: string;
  orderId?: number;
  orderNumber?: string;
  customerCompany?: string;
  customerAddress?: string;
  customerPhone?: string;
  customerEmail?: string;
  customerTaxNumber?: string;
  items: { productId: number; productName: string; quantity: number; unitPrice: number; discountAmount: number; taxRate: number; lineTotal: number }[];
}

export default function DocumentPage() {
  const { id } = useParams();
  const t = useT();
  const business = useBusiness();
  const { has } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const doc = useAsync(() => api.get<DocDetail>(`/api/sales-documents/${id}`), [id]);
  const [invoicing, setInvoicing] = useState<string | null>(null);
  const save = useSave();
  const setStatus = (status: string) =>
    save.run(async () => {
      doc.setData(await api.post<DocDetail>(`/api/sales-documents/${id}/status`, { status }));
      toast(t('Status changed'));
    });

  return (
    <DataState {...doc} onRetry={doc.reload}>
      {(d) => {
        const quote = d.type === 'QUOTE';
        const base = quote ? '/quotes' : '/orders';
        const open = ['DRAFT', 'SENT', 'ACCEPTED', 'CONFIRMED'].includes(d.status) && has('SALES_DOCUMENTS');
        const expired = open && !!d.dueDate && d.dueDate < todayIn(business.timezone);
        return (
          <div>
            <PageHead
              crumbs={[[base, quote ? t('Quotations') : t('Customer orders')]]}
              title={d.number}
              pill={<StatusPill tone={toneOf(d.status)}>{t(documentStatuses[d.status])}</StatusPill>}
              text={t('Made by {name} at {branch}', { name: d.userName, branch: d.branchName })}
            >
              <button className="btn" onClick={() => window.print()}>
                <Icon name="print" size={16} /> {t('Print')}
              </button>
              {open && (
                <Link className="btn" to={`${base}/${d.id}/edit`}>
                  {t('Edit')}
                </Link>
              )}
              {open && quote && (
                <button className="btn" disabled={save.busy} onClick={() => save.run(async () => {
                  const o = await api.post<DocDetail>(`/api/sales-documents/${id}/order`);
                  toast(t('Order {number} made', { number: o.number }));
                  navigate(`/orders/${o.id}`);
                })}>
                  {t('Turn into an order')}
                </button>
              )}
              {open && (
                <button className="btn btn-primary" onClick={() => setInvoicing(uuid())}>
                  {t('Make invoice')}
                </button>
              )}
            </PageHead>
            <ErrorBanner message={save.message} />
            {expired && <div className="alert alert-warn no-print">{quote ? t('This quotation is past its date.') : t('This order is past the day the customer wanted it.')}</div>}
            {(d.invoiceNumber || d.orderNumber) && (
              <div className="alert alert-ok no-print">
                <span>
                  {d.invoiceNumber ? t('Invoiced as') : t('Ordered as')}{' '}
                  <Link to={d.invoiceNumber ? `/sales/${d.saleId}` : `/orders/${d.orderId}`}>{d.invoiceNumber ?? d.orderNumber}</Link>
                </span>
              </div>
            )}
            {open && (
              <div className="toolbar no-print">
                {quote && d.status === 'DRAFT' && (
                  <button className="btn btn-small" disabled={save.busy} onClick={() => setStatus('SENT')}>
                    {t('Mark as sent')}
                  </button>
                )}
                {quote && d.status !== 'ACCEPTED' && (
                  <button className="btn btn-small" disabled={save.busy} onClick={() => setStatus('ACCEPTED')}>
                    {t('Customer accepted')}
                  </button>
                )}
                {quote && (
                  <button className="btn btn-small" disabled={save.busy} onClick={() => setStatus('DECLINED')}>
                    {t('Customer declined')}
                  </button>
                )}
                <button className="btn btn-small btn-ghost" disabled={save.busy} onClick={() => setStatus('CANCELLED')}>
                  {quote ? t('Cancel quotation') : t('Cancel order')}
                </button>
              </div>
            )}
            <Paper
              business={business}
              title={quote ? t('Quotation') : t('Order confirmation')}
              number={d.number}
              date={d.issueDate}
              due={d.dueDate}
              dueLabel={quote ? t('Valid until') : t('Wanted by')}
              customer={{ name: d.customerName, company: d.customerCompany, address: d.customerAddress, phone: d.customerPhone, email: d.customerEmail, taxNumber: d.customerTaxNumber }}
              lines={d.items.map((i) => ({ name: i.productName, quantity: i.quantity, unitPrice: i.unitPrice, discount: i.discountAmount, total: i.lineTotal }))}
              totals={{ subtotal: d.subtotal, discount: d.discountTotal, tax: d.taxTotal, total: d.total, pricesIncludeTax: business.pricesIncludeTax }}
              note={d.note}
            />
            {invoicing && (
              <FormModal
                title={t('Make an invoice from {number}', { number: d.number })}
                intro={t('The goods leave stock now and the customer owes the total until they pay.')}
                submitLabel={t('Make invoice')}
                initial={{ dueDate: addDays(todayIn(business.timezone), business.invoiceTermsDays) }}
                fields={[{ name: 'dueDate', label: t('Payment due'), type: 'date', required: true, min: todayIn(business.timezone) }]}
                onClose={() => setInvoicing(null)}
                onSubmit={async (v) => {
                  const sale = await api.post<SaleDetail>(`/api/sales-documents/${id}/invoice`, { ...v, clientRequestId: invoicing });
                  toast(t('Invoice {number} made', { number: sale.receiptNumber }));
                  navigate(`/sales/${sale.id}`);
                }}
              />
            )}
          </div>
        );
      }}
    </DataState>
  );
}

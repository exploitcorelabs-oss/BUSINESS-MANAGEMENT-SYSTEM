import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { Page, PurchaseOrder, Supplier } from '../../api/types';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import BillForm from '../../components/BillForm';
import BillTable, { type Bill } from '../../components/BillTable';
import Icon from '../../components/Icon';
import PaySupplierModal from '../../components/PaySupplierModal';
import SupplierForm from '../../components/SupplierForm';
import { DataState, DataTable, Empty, ErrorBanner, Figure, Figures, PageHead, Pagination, StatusPill, Tabs, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDateTime, formatDay, money } from '../../lib/format';
import { purchaseStatuses, toneOf } from '../../lib/labels';
import { useAsync } from '../../lib/useAsync';
import { VoidBill } from './BillsPage';

interface Statement {
  balance: number;
  receivedTotal: number;
  receiptCount: number;
  lastReceiptAt?: string;
  entries: { id: number; type: string; amount: number; balanceAfter: number; reference?: string; note?: string; createdAt: string; accountName?: string; userName: string }[];
}
export const supplierEntryLabels: Record<string, string> = {
  BILL: 'Invoice',
  BILL_VOID: 'Invoice voided',
  PAYMENT: 'Payment sent',
  RETURN: 'Goods returned',
};

export default function SupplierPage() {
  const id = Number(useParams().id);
  const t = useT();
  const toast = useToast();
  const { has } = useAuth();
  const business = useBusiness();
  const fmt = money(business);
  const pays = has('SUPPLIER_PAYMENTS');
  const orders = has('PURCHASING');
  const [version, setVersion] = useState(0);
  const [tab, setTab] = useState<'statement' | 'bills' | 'orders'>(orders ? 'orders' : 'bills');
  const [dialog, setDialog] = useState<'edit' | 'pay' | 'bill' | null>(null);
  const [voiding, setVoiding] = useState<Bill | null>(null);
  const [page, setPage] = useState(0);
  const save = useSave();
  const supplier = useAsync(() => api.get<Supplier>(`/api/suppliers/${id}`), [id, version]);
  const statement = useAsync(() => api.get<Statement>(`/api/suppliers/${id}/statement`), [id, version]);
  const bills = useAsync(() => api.get<Page<Bill>>('/api/bills', { supplierId: id, size: 100 }), [id, version]);
  const orderList = useAsync(() => (orders ? api.get<Page<PurchaseOrder>>('/api/purchase-orders', { supplierId: id, page, size: 15 }) : Promise.resolve(null)), [id, orders, page]);
  const done = (message?: string) => {
    setDialog(null);
    setVoiding(null);
    setVersion((v) => v + 1);
    if (message) toast(message);
  };
  return (
    <DataState {...supplier} onRetry={supplier.reload}>
      {(s) => (
        <div>
          <PageHead crumbs={[['/suppliers', t('Suppliers')]]} title={s.name} pill={!s.active && <StatusPill tone="muted">{t('Inactive')}</StatusPill>} text={[s.contactPerson, s.phone, s.email, s.address].filter(Boolean).join(' · ')}>
            {orders && (
              <>
                <button
                  className="btn btn-ghost"
                  disabled={save.busy}
                  onClick={() =>
                    save.run(async () => {
                      await api.put(`/api/suppliers/${id}`, { ...s, active: !s.active });
                      done(s.active ? t('Supplier switched off') : t('Supplier switched on'));
                    })
                  }
                >
                  {s.active ? t('Deactivate') : t('Activate')}
                </button>
                <button className="btn" onClick={() => setDialog('edit')}>
                  <Icon name="edit" size={16} /> {t('Edit')}
                </button>
                <Link className="btn" to={`/purchasing/new?supplier=${id}`}>
                  {t('New order')}
                </Link>
              </>
            )}
            {pays && (
              <button className="btn" onClick={() => setDialog('bill')}>
                {t('Record supplier invoice')}
              </button>
            )}
            {pays && s.balance > 0 && (
              <button className="btn btn-primary" onClick={() => setDialog('pay')}>
                {t('Pay')}
              </button>
            )}
          </PageHead>
          <ErrorBanner message={save.message} />
          <Figures>
            <Figure label={s.balance < 0 ? t('In credit with them') : t('You owe')} value={fmt(Math.abs(s.balance))} note={t('pay within {n} days', { n: s.paymentDays })} />
            {statement.data && (
              <>
                <Figure label={t('Goods received')} value={fmt(statement.data.receivedTotal)} note={t('{n} deliveries', { n: statement.data.receiptCount })} />
                <Figure label={t('Last delivery')} value={statement.data.lastReceiptAt ? formatDay(statement.data.lastReceiptAt, business.timezone) : '–'} />
              </>
            )}
            <Figure label={t('Open orders')} value={s.openOrders} />
          </Figures>
          <Tabs
            value={tab}
            onChange={setTab}
            items={[...(orders ? [{ key: 'orders' as const, label: t('Orders') }] : []), { key: 'bills', label: t('Invoices') }, { key: 'statement', label: t('Account statement') }]}
          />
          {tab === 'orders' && (
            <DataState {...orderList} onRetry={orderList.reload} isEmpty={(d) => d!.content.length === 0} empty={<Empty icon="truck">{t('No orders yet.')}</Empty>}>
              {(d) => (
                <>
                  <DataTable
                    rows={d!.content}
                    rowKey={(o) => o.id}
                    to={(o) => `/purchasing/${o.id}`}
                    cols={[
                      { head: t('Number'), cell: (o) => <span className="mono">{o.poNumber}</span>, main: true },
                      { head: t('Ordered'), cell: (o) => formatDay(o.createdAt, business.timezone), bare: true },
                      { head: t('Status'), cell: (o) => <StatusPill tone={toneOf(o.status)}>{t(purchaseStatuses[o.status])}</StatusPill>, bare: true },
                      { head: t('Total'), cell: (o) => fmt(o.totalCost), num: true, side: true },
                    ]}
                  />
                  <Pagination page={d!} onPage={setPage} />
                </>
              )}
            </DataState>
          )}
          {tab === 'bills' && (
            <DataState {...bills} onRetry={bills.reload} isEmpty={(d) => d.content.length === 0} empty={<Empty icon="invoice">{t('No invoices yet.')}</Empty>}>
              {(d) => <BillTable rows={d.content} supplier={false} onVoid={pays ? setVoiding : undefined} />}
            </DataState>
          )}
          {tab === 'statement' && (
            <DataState {...statement} onRetry={statement.reload} isEmpty={(d) => d.entries.length === 0} empty={<Empty icon="book">{t('No invoices or payments yet.')}</Empty>}>
              {(d) => (
                <DataTable
                  rows={d.entries}
                  rowKey={(e) => e.id}
                  cols={[
                    {
                      head: t('What'),
                      main: true,
                      cell: (e) => (
                        <>
                          {t(supplierEntryLabels[e.type])} <span className="mono">{e.reference}</span>
                          {(e.accountName || e.note) && <span className="sub">{[e.accountName && t(e.accountName), e.note].filter(Boolean).join(' · ')}</span>}
                        </>
                      ),
                    },
                    { head: t('Date'), cell: (e) => formatDateTime(e.createdAt, business.timezone), bare: true },
                    { head: t('By'), cell: (e) => e.userName },
                    { head: t('Amount'), cell: (e) => <span className={e.amount < 0 ? 'text-ok' : ''}>{fmt(e.amount)}</span>, num: true, side: true },
                    { head: t('Balance'), cell: (e) => fmt(e.balanceAfter), num: true },
                  ]}
                />
              )}
            </DataState>
          )}
          {dialog === 'edit' && <SupplierForm supplier={s} onClose={() => setDialog(null)} onSaved={() => done(t('Saved'))} />}
          {dialog === 'pay' && <PaySupplierModal supplierId={id} name={s.name} owed={s.balance} onClose={() => setDialog(null)} onDone={() => done()} />}
          {dialog === 'bill' && <BillForm supplierId={id} onClose={() => setDialog(null)} onSaved={() => done(t('Supplier invoice recorded'))} />}
          {voiding && <VoidBill bill={voiding} onClose={() => setVoiding(null)} onDone={() => done()} />}
        </div>
      )}
    </DataState>
  );
}

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import type { Page, Supplier } from '../../api/types';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import ProductSearch from '../../components/ProductSearch';
import { DataState, DataTable, Empty, ErrorBanner, Field, Modal, PageHead, Pagination, Tabs, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDateTime, money } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';

interface Receipt {
  id: number;
  receiptNumber: string;
  purchaseOrderId?: number;
  poNumber?: string;
  supplierId: number;
  supplierName: string;
  branchName: string;
  totalCost: number;
  items: Item[];
  userName: string;
  createdAt: string;
}
interface Item {
  product: string;
  quantity: number;
  unitCost: number;
}
interface Return {
  id: number;
  returnNumber: string;
  supplierId: number;
  supplierName: string;
  reason: string;
  total: number;
  items: Item[];
  branchName: string;
  userName: string;
  createdAt: string;
}
const itemText = (items: Item[]) => items.map((i) => `${i.quantity} × ${i.product}`).join(', ');

export default function GoodsPage() {
  const t = useT();
  const toast = useToast();
  const business = useBusiness();
  const fmt = money(business);
  const { has, branches } = useAuth();
  const [tab, setTab] = useState<'in' | 'back'>('in');
  const [page, setPage] = useState(0);
  const [returning, setReturning] = useState(false);
  const receipts = useAsync(() => (tab === 'in' ? api.get<Page<Receipt>>('/api/goods-receipts', { page, size: 25 }) : Promise.resolve(null)), [tab, page]);
  const returns = useAsync(() => (tab === 'back' ? api.get<Page<Return>>('/api/purchase-returns', { page, size: 25 }) : Promise.resolve(null)), [tab, page]);
  return (
    <div>
      <PageHead title={t('Goods in and returns')} text={t('Everything suppliers delivered, and what you sent back to them.')}>
        {has('PURCHASING') && (
          <button className="btn" onClick={() => setReturning(true)}>
            {t('Return goods to a supplier')}
          </button>
        )}
      </PageHead>
      <Tabs
        value={tab}
        onChange={(k) => (setTab(k), setPage(0))}
        items={[
          { key: 'in', label: t('Goods received') },
          { key: 'back', label: t('Returned to suppliers') },
        ]}
      />
      {tab === 'in' ? (
        <DataState {...receipts} onRetry={receipts.reload} isEmpty={(d) => !d || d.content.length === 0} empty={<Empty icon="truck" title={t('No deliveries yet')}>{t('Open a purchase order and choose “Receive goods” when it arrives.')}</Empty>}>
          {(d) => (
            <>
              <DataTable
                rows={d!.content}
                rowKey={(r) => r.id}
                cols={[
                  {
                    head: t('Number'),
                    main: true,
                    cell: (r) => (
                      <>
                        <span className="mono">{r.receiptNumber}</span>
                        <span className="sub">{itemText(r.items)}</span>
                      </>
                    ),
                  },
                  { head: t('Supplier'), cell: (r) => <Link to={`/suppliers/${r.supplierId}`}>{r.supplierName}</Link>, bare: true },
                  { head: t('Order'), cell: (r) => (has('PURCHASING') && r.purchaseOrderId ? <Link to={`/purchasing/${r.purchaseOrderId}`}>{r.poNumber}</Link> : r.poNumber) },
                  branches.length > 1 && { head: t('Branch'), cell: (r) => r.branchName, bare: true },
                  { head: t('When'), cell: (r) => formatDateTime(r.createdAt, business.timezone), bare: true },
                  { head: t('By'), cell: (r) => r.userName },
                  { head: t('Cost'), cell: (r) => fmt(r.totalCost), num: true, side: true },
                ]}
              />
              <Pagination page={d!} onPage={setPage} />
            </>
          )}
        </DataState>
      ) : (
        <DataState {...returns} onRetry={returns.reload} isEmpty={(d) => !d || d.content.length === 0} empty={<Empty icon="swap" title={t('Nothing was sent back')} />}>
          {(d) => (
            <>
              <DataTable
                rows={d!.content}
                rowKey={(r) => r.id}
                cols={[
                  {
                    head: t('Number'),
                    main: true,
                    cell: (r) => (
                      <>
                        <span className="mono">{r.returnNumber}</span>
                        <span className="sub">{itemText(r.items)}</span>
                      </>
                    ),
                  },
                  { head: t('Supplier'), cell: (r) => <Link to={`/suppliers/${r.supplierId}`}>{r.supplierName}</Link>, bare: true },
                  { head: t('Reason'), cell: (r) => r.reason, bare: true },
                  branches.length > 1 && { head: t('Branch'), cell: (r) => r.branchName, bare: true },
                  { head: t('When'), cell: (r) => formatDateTime(r.createdAt, business.timezone), bare: true },
                  { head: t('By'), cell: (r) => r.userName },
                  { head: t('Credit'), cell: (r) => fmt(r.total), num: true, side: true },
                ]}
              />
              <Pagination page={d!} onPage={setPage} />
            </>
          )}
        </DataState>
      )}
      {returning && (
        <ReturnGoods
          onClose={() => setReturning(false)}
          onDone={() => {
            setReturning(false);
            setTab('back');
            returns.reload();
            toast(t('Return recorded'));
          }}
        />
      )}
    </div>
  );
}

function ReturnGoods({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const t = useT();
  const suppliers = useAsync(() => api.get<Supplier[]>('/api/suppliers'), []);
  const [supplierId, setSupplierId] = useState('');
  const [reason, setReason] = useState('');
  const [lines, setLines] = useState<{ id: number; name: string; quantity: string; unitCost: string }[]>([]);
  const save = useSave();
  const edit = (id: number, patch: object) => setLines(lines.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  return (
    <Modal title={t('Return goods to a supplier')} onClose={onClose} wide>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save.run(async () => {
            await api.post('/api/purchase-returns', { supplierId: Number(supplierId), reason, items: lines.map((l) => ({ productId: l.id, quantity: Number(l.quantity), unitCost: l.unitCost })) });
            onDone();
          });
        }}
      >
        <ErrorBanner message={save.message} />
        <p className="muted">{t('Takes the goods out of stock and lowers what you owe this supplier.')}</p>
        <div className="grid-2">
          <Field label={t('Supplier')}>
            <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} required>
              <option value="">{t('Choose a supplier')}</option>
              {(suppliers.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('Reason')}>
            <input value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={500} placeholder={t('e.g. damaged on arrival')} />
          </Field>
        </div>
        <ProductSearch stockOnly onPick={(p) => setLines((all) => (all.some((l) => l.id === p.id) ? all : [...all, { id: p.id, name: p.name, quantity: '1', unitCost: p.costPrice?.toFixed(2) ?? '' }]))} />
        {lines.length > 0 && (
          <div style={{ marginTop: '0.8rem' }}>
            <DataTable
              rows={lines}
              rowKey={(l) => l.id}
              cols={[
                { head: t('Product'), cell: (l) => l.name, main: true },
                { head: t('Quantity'), num: true, cell: (l) => <input className="qty-input" type="number" min={1} step={1} required value={l.quantity} onChange={(e) => edit(l.id, { quantity: e.target.value })} aria-label={t('Quantity of {name}', { name: l.name })} /> },
                { head: t('Credit each'), num: true, cell: (l) => <input className="disc-input" type="number" min={0} step="0.01" required value={l.unitCost} onChange={(e) => edit(l.id, { unitCost: e.target.value })} aria-label={t('Cost of {name}', { name: l.name })} /> },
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
          </div>
        )}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn btn-primary" disabled={save.busy || lines.length === 0}>
            {save.busy ? t('Saving…') : t('Record return')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

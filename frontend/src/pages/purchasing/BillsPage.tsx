import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { Page } from '../../api/types';
import { useBusiness } from '../../auth/AuthContext';
import BillForm from '../../components/BillForm';
import BillTable, { type Bill } from '../../components/BillTable';
import Icon from '../../components/Icon';
import PaySupplierModal from '../../components/PaySupplierModal';
import { DataState, Empty, Figure, Figures, FormModal, PageHead, Pagination, SearchBox, Segment, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { money } from '../../lib/format';
import { useAsync, useDebounced } from '../../lib/useAsync';

interface Summary {
  openAmount: number;
  openCount: number;
  overdueAmount: number;
  overdueCount: number;
  dueSoonAmount: number;
}
type State = '' | 'OPEN' | 'OVERDUE' | 'PAID';

export default function BillsPage() {
  const t = useT();
  const toast = useToast();
  const fmt = money(useBusiness());
  const [params, setParams] = useSearchParams();
  const state = (params.get('state') ?? '') as State;
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [page, setPage] = useState(0);
  const [version, setVersion] = useState(0);
  const [adding, setAdding] = useState(false);
  const [paying, setPaying] = useState<Bill | null>(null);
  const [voiding, setVoiding] = useState<Bill | null>(null);
  const summary = useAsync(() => api.get<Summary>('/api/bills/summary'), [version]);
  const list = useAsync(() => api.get<Page<Bill>>('/api/bills', { q: dq, state, page, size: 25 }), [dq, state, page, version]);
  const done = () => {
    setAdding(false);
    setPaying(null);
    setVoiding(null);
    setVersion((v) => v + 1);
  };
  return (
    <div>
      <PageHead title={t('Supplier invoices')}>
        <button className="btn btn-primary" onClick={() => setAdding(true)}>
          <Icon name="plus" size={16} /> {t('Record supplier invoice')}
        </button>
      </PageHead>
      {summary.data && (
        <Figures>
          <Figure label={t('You owe')} value={fmt(summary.data.openAmount)} note={t('{n} invoices', { n: summary.data.openCount })} />
          <Figure label={t('Overdue')} value={fmt(summary.data.overdueAmount)} tone={summary.data.overdueCount > 0 ? 'bad' : undefined} note={t('{n} invoices', { n: summary.data.overdueCount })} />
          <Figure label={t('Due in the next 7 days')} value={fmt(summary.data.dueSoonAmount)} />
        </Figures>
      )}
      <div className="toolbar">
        <SearchBox value={q} onChange={(v) => (setQ(v), setPage(0))} placeholder={t('Search by supplier or number')} />
        <Segment
          label={t('Status')}
          value={state}
          onChange={(s) => (setParams(s ? { state: s } : {}), setPage(0))}
          items={[
            ['', t('All')],
            ['OPEN', t('Unpaid')],
            ['OVERDUE', t('Overdue')],
            ['PAID', t('Paid')],
          ]}
        />
      </div>
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.content.length === 0} empty={<Empty icon="invoice" title={t('No supplier invoices here')} />}>
        {(d) => (
          <>
            <BillTable rows={d.content} onPay={setPaying} onVoid={setVoiding} />
            <Pagination page={d} onPage={setPage} />
          </>
        )}
      </DataState>
      {adding && <BillForm onClose={() => setAdding(false)} onSaved={() => (toast(t('Supplier invoice recorded')), done())} />}
      {paying && <PaySupplierModal supplierId={paying.supplierId} name={paying.supplierName} owed={paying.openAmount} onClose={() => setPaying(null)} onDone={done} />}
      {voiding && <VoidBill bill={voiding} onClose={() => setVoiding(null)} onDone={done} />}
    </div>
  );
}

export function VoidBill({ bill, onClose, onDone }: { bill: Bill; onClose: () => void; onDone: () => void }) {
  const t = useT();
  return (
    <FormModal
      title={t('Void invoice {number}?', { number: bill.billNumber })}
      intro={t('It stays in the list for the record, and you no longer owe it.')}
      danger
      submitLabel={t('Void invoice')}
      fields={[{ name: 'reason', label: t('Reason'), required: true, maxLength: 500 }]}
      onClose={onClose}
      onSubmit={async (v) => {
        await api.post(`/api/bills/${bill.id}/void`, v);
        onDone();
      }}
    />
  );
}

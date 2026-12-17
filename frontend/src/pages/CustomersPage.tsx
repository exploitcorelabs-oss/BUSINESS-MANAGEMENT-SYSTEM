import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { Customer, Page, SaleSummary } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import { NewCustomerModal } from '../components/CustomerPicker';
import { DataState, Modal, Pagination } from '../components/ui';
import { useT } from '../i18n/I18nProvider';
import { formatDateTime, money } from '../lib/format';
import { useAsync, useDebounced } from '../lib/useAsync';

export default function CustomersPage() {
  const { can } = useAuth();
  const t = useT();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<Customer | 'new' | null>(null);
  const [history, setHistory] = useState<Customer | null>(null);
  const dq = useDebounced(q);
  const list = useAsync(() => api.get<Page<Customer>>('/api/customers', { q: dq, page, size: 25 }), [dq, page]);

  return (
    <div>
      <div className="page-head">
        <h1>{t('Customers')}</h1>
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          {t('Add customer')}
        </button>
      </div>
      <div className="toolbar">
        <input className="grow" placeholder={t('Search by name, phone or email')} value={q} onChange={(e) => (setQ(e.target.value), setPage(0))} />
      </div>
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.content.length === 0} empty={t('No customers yet. Sales can be made without one.')}>
        {(data) => (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('Name')}</th>
                    <th>{t('Phone')}</th>
                    <th>{t('Email')}</th>
                    <th>{t('Notes')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.content.map((c) => (
                    <tr key={c.id}>
                      <td>{c.name}</td>
                      <td>{c.phone ?? ''}</td>
                      <td>{c.email ?? ''}</td>
                      <td>{c.notes ?? ''}</td>
                      <td className="row-actions">
                        <button className="btn btn-small" onClick={() => setHistory(c)}>
                          {t('Purchases')}
                        </button>
                        {can('OWNER', 'MANAGER') && (
                          <button className="btn btn-small" onClick={() => setEditing(c)}>
                            {t('Edit')}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={data} onPage={setPage} />
          </>
        )}
      </DataState>
      {editing && (
        <NewCustomerModal
          customer={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onCreated={() => {
            setEditing(null);
            list.reload();
          }}
        />
      )}
      {history && <PurchaseHistory customer={history} onClose={() => setHistory(null)} />}
    </div>
  );
}

function PurchaseHistory({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const business = useBusiness();
  const t = useT();
  const fmt = money(business);
  const [page, setPage] = useState(0);
  const sales = useAsync(() => api.get<Page<SaleSummary>>('/api/sales', { customerId: customer.id, page, size: 10 }), [customer.id, page]);
  return (
    <Modal title={t('Purchases by {name}', { name: customer.name })} onClose={onClose} wide>
      <DataState {...sales} onRetry={sales.reload} isEmpty={(d) => d.content.length === 0} empty={t('No purchases you can see.')}>
        {(data) => (
          <>
            <table className="table">
              <thead>
                <tr>
                  <th>{t('Receipt')}</th>
                  <th>{t('Date')}</th>
                  <th className="num">{t('Total')}</th>
                  <th className="num">{t('Refunded')}</th>
                </tr>
              </thead>
              <tbody>
                {data.content.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <Link to={`/sales/${s.id}`} className="mono">
                        {s.receiptNumber}
                      </Link>
                    </td>
                    <td>{formatDateTime(s.createdAt, business.timezone)}</td>
                    <td className="num">{fmt(s.total)}</td>
                    <td className="num">{s.refundedTotal > 0 ? fmt(s.refundedTotal) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination page={data} onPage={setPage} />
          </>
        )}
      </DataState>
    </Modal>
  );
}

import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import type { Customer, CustomerStatement, DebtorsReport, LedgerType, Page, PaymentMethod, SaleSummary } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import { NewCustomerModal } from '../components/CustomerPicker';
import { DataState, ErrorBanner, Field, Modal, Pagination, StatusPill } from '../components/ui';
import { formatDateTime, immediateMethods, money, paymentLabels } from '../lib/format';
import { useAsync, useDebounced } from '../lib/useAsync';

const ledgerLabels: Record<LedgerType, string> = {
  CREDIT_SALE: 'Credit sale',
  PAYMENT: 'Payment received',
  REFUND: 'Refund to account',
};

export default function CustomersPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'all' | 'debtors'>('all');
  return (
    <div>
      <div className="page-head">
        <h1>Customers</h1>
        {can('OWNER', 'MANAGER') && (
          <div className="tabs">
            <button className={'tab' + (tab === 'all' ? ' active' : '')} onClick={() => setTab('all')}>
              All customers
            </button>
            <button className={'tab' + (tab === 'debtors' ? ' active' : '')} onClick={() => setTab('debtors')}>
              Who owes money
            </button>
          </div>
        )}
      </div>
      {tab === 'all' ? <CustomerList /> : <Debtors />}
    </div>
  );
}

function CustomerList() {
  const { can } = useAuth();
  const business = useBusiness();
  const fmt = money(business);
  const [paying, setPaying] = useState<Customer | null>(null);
  const [statement, setStatement] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<Customer | 'new' | null>(null);
  const [history, setHistory] = useState<Customer | null>(null);
  const dq = useDebounced(q);
  const list = useAsync(() => api.get<Page<Customer>>('/api/customers', { q: dq, page, size: 25 }), [dq, page]);

  return (
    <div>
      <div className="toolbar">
        <input className="grow" placeholder="Search by name, phone or email" value={q} onChange={(e) => (setQ(e.target.value), setPage(0))} />
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          Add customer
        </button>
      </div>
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.content.length === 0} empty="No customers yet. Sales can be made without one.">
        {(data) => (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Phone</th>
                    <th>Email</th>
                    <th>Notes</th>
                    <th className="num">Owes</th>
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
                      <td className="num">
                        {c.balance > 0 ? <strong className="text-bad">{fmt(c.balance)}</strong> : c.balance < 0 ? <span className="muted">{fmt(c.balance)} (in credit)</span> : ''}
                        {c.creditLimit != null && <div className="muted small">limit {fmt(c.creditLimit)}</div>}
                      </td>
                      <td className="row-actions">
                        {c.balance > 0 && (
                          <button className="btn btn-small btn-primary" onClick={() => setPaying(c)}>
                            Take payment
                          </button>
                        )}
                        {(c.balance !== 0 || c.creditLimit != null) && (
                          <button className="btn btn-small" onClick={() => setStatement(c.id)}>
                            Statement
                          </button>
                        )}
                        <button className="btn btn-small" onClick={() => setHistory(c)}>
                          Purchases
                        </button>
                        {can('OWNER', 'MANAGER') && (
                          <button className="btn btn-small" onClick={() => setEditing(c)}>
                            Edit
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
      {paying && (
        <ReceivePaymentModal
          customerId={paying.id}
          name={paying.name}
          owed={paying.balance}
          onClose={() => setPaying(null)}
          onDone={() => {
            setPaying(null);
            list.reload();
          }}
        />
      )}
      {statement !== null && <StatementModal customerId={statement} onClose={() => setStatement(null)} />}
    </div>
  );
}

export function ReceivePaymentModal({
  customerId,
  name,
  owed,
  onClose,
  onDone,
}: {
  customerId: number;
  name: string;
  owed: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const business = useBusiness();
  const fmt = money(business);
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [amount, setAmount] = useState(owed.toFixed(2));
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/customers/${customerId}/payments`, { method, amount, reference: reference || null, note: note || null });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={`Payment from ${name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="due">
          Owes <strong>{fmt(owed)}</strong>
        </div>
        <ErrorBanner message={error} />
        <div className="grid-2">
          <Field label="Paid by">
            <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {immediateMethods.map((m) => (
                <option key={m} value={m}>
                  {paymentLabels[m]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Amount">
            <input type="number" min="0.01" max={owed} step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required autoFocus />
          </Field>
        </div>
        {method !== 'CASH' && (
          <Field label="Reference (optional)" hint="For example the M-Pesa confirmation code">
            <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} />
          </Field>
        )}
        <Field label="Note (optional)">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </Field>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Record payment'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function StatementModal({ customerId, onClose }: { customerId: number; onClose: () => void }) {
  const business = useBusiness();
  const fmt = money(business);
  const st = useAsync(() => api.get<CustomerStatement>(`/api/customers/${customerId}/statement`), [customerId]);
  return (
    <Modal title="Account statement" onClose={onClose} wide>
      <DataState {...st} onRetry={st.reload}>
        {(d) => (
          <div className="statement">
            <div className="card-head">
              <div>
                <h2>{d.customerName}</h2>
                <div className="muted small">
                  {d.phone ?? ''} {d.creditLimit != null ? `· credit limit ${fmt(d.creditLimit)}` : '· not allowed credit'}
                </div>
              </div>
              <div className="due">
                Balance <strong className={d.balance > 0 ? 'text-bad' : ''}>{fmt(d.balance)}</strong>
              </div>
            </div>
            {d.entries.length === 0 ? (
              <div className="state empty">No credit activity yet.</div>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>What</th>
                    <th>Details</th>
                    <th className="num">Amount</th>
                    <th className="num">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {d.entries.map((e) => (
                    <tr key={e.id}>
                      <td>{formatDateTime(e.createdAt, business.timezone)}</td>
                      <td>{ledgerLabels[e.type]}</td>
                      <td>
                        {e.saleId && e.receiptNumber ? (
                          <Link to={`/sales/${e.saleId}`} className="mono">
                            {e.receiptNumber}
                          </Link>
                        ) : (
                          e.reference
                        )}
                        {e.method && <span className="muted"> · {paymentLabels[e.method]}</span>}
                        {e.reference && e.saleId && <span className="muted"> · {e.reference}</span>}
                        {e.note && <div className="muted small">{e.note}</div>}
                        <div className="muted small">by {e.userName}</div>
                      </td>
                      <td className={'num ' + (e.amount > 0 ? 'text-bad' : 'text-ok')}>{fmt(e.amount)}</td>
                      <td className="num strong">{fmt(e.balanceAfter)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="actions no-print">
              <button className="btn" onClick={() => window.print()}>
                Print statement
              </button>
            </div>
          </div>
        )}
      </DataState>
    </Modal>
  );
}

function Debtors() {
  const business = useBusiness();
  const fmt = money(business);
  const report = useAsync(() => api.get<DebtorsReport>('/api/customers/debtors'), []);
  const [paying, setPaying] = useState<{ id: number; name: string; owed: number } | null>(null);
  const [statement, setStatement] = useState<number | null>(null);
  return (
    <DataState {...report} onRetry={report.reload}>
      {(r) => (
        <>
          <div className="stat-grid">
            <div className="card stat">
              <div className="stat-label">Owed to you</div>
              <div className="stat-value">{fmt(r.totalOwed)}</div>
              <div className="muted small">{r.debtors.length} customers</div>
            </div>
            <div className="card stat">
              <div className="stat-label">0 to 30 days</div>
              <div className="stat-value">{fmt(r.current)}</div>
            </div>
            <div className="card stat">
              <div className="stat-label">31 to 60 days</div>
              <div className="stat-value">{fmt(r.days31to60)}</div>
            </div>
            <div className="card stat">
              <div className="stat-label">Over 60 days</div>
              <div className={'stat-value' + (r.days61to90 + r.over90 > 0 ? ' text-bad' : '')}>{fmt(r.days61to90 + r.over90)}</div>
              <div className="muted small">Over 90 days: {fmt(r.over90)}</div>
            </div>
          </div>
          {r.debtors.length === 0 ? (
            <div className="state empty">Nobody owes you money.</div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th className="num">Owes</th>
                    <th className="num">0–30 days</th>
                    <th className="num">31–60</th>
                    <th className="num">61–90</th>
                    <th className="num">90+</th>
                    <th>Oldest unpaid</th>
                    <th>Last payment</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {r.debtors.map((d) => (
                    <tr key={d.customerId}>
                      <td>
                        {d.name}
                        <div className="muted small">
                          {d.phone ?? ''}
                          {d.creditLimit != null && d.balance > d.creditLimit && (
                            <>
                              {' '}
                              <StatusPill tone="bad">over limit</StatusPill>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="num strong">{fmt(d.balance)}</td>
                      <td className="num">{d.current > 0 ? fmt(d.current) : ''}</td>
                      <td className="num">{d.days31to60 > 0 ? fmt(d.days31to60) : ''}</td>
                      <td className="num text-bad">{d.days61to90 > 0 ? fmt(d.days61to90) : ''}</td>
                      <td className="num text-bad">{d.over90 > 0 ? fmt(d.over90) : ''}</td>
                      <td>{d.oldestUnpaidDate ?? ''}</td>
                      <td>{d.lastPaymentAt ? formatDateTime(d.lastPaymentAt, business.timezone) : <span className="muted">never</span>}</td>
                      <td className="row-actions">
                        <button className="btn btn-small btn-primary" onClick={() => setPaying({ id: d.customerId, name: d.name, owed: d.balance })}>
                          Take payment
                        </button>
                        <button className="btn btn-small" onClick={() => setStatement(d.customerId)}>
                          Statement
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted small">Payments are counted against the oldest unpaid credit sales first.</p>
          {paying && (
            <ReceivePaymentModal
              customerId={paying.id}
              name={paying.name}
              owed={paying.owed}
              onClose={() => setPaying(null)}
              onDone={() => {
                setPaying(null);
                report.reload();
              }}
            />
          )}
          {statement !== null && <StatementModal customerId={statement} onClose={() => setStatement(null)} />}
        </>
      )}
    </DataState>
  );
}

function PurchaseHistory({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const business = useBusiness();
  const fmt = money(business);
  const [page, setPage] = useState(0);
  const sales = useAsync(() => api.get<Page<SaleSummary>>('/api/sales', { customerId: customer.id, page, size: 10 }), [customer.id, page]);
  return (
    <Modal title={`Purchases by ${customer.name}`} onClose={onClose} wide>
      <DataState {...sales} onRetry={sales.reload} isEmpty={(d) => d.content.length === 0} empty="No purchases you can see.">
        {(data) => (
          <>
            <table className="table">
              <thead>
                <tr>
                  <th>Receipt</th>
                  <th>Date</th>
                  <th className="num">Total</th>
                  <th className="num">Refunded</th>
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

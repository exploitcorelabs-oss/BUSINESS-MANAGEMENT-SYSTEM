import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api/client';
import type { Expense, ExpenseList, ExpenseMethod } from '../api/types';
import { useBusiness } from '../auth/AuthContext';
import { DataState, ErrorBanner, Field, Modal, Pagination, StatusPill } from '../components/ui';
import { firstOfMonthIn, formatDateTime, money, todayIn } from '../lib/format';
import { useAsync } from '../lib/useAsync';

export const expenseMethodLabels: Record<ExpenseMethod, string> = {
  CASH: 'Cash',
  CARD: 'Card',
  MOBILE_MONEY: 'Mobile money',
  BANK: 'Bank transfer',
};

export default function ExpensesPage() {
  const business = useBusiness();
  const fmt = money(business);
  const [from, setFrom] = useState(firstOfMonthIn(business.timezone));
  const [to, setTo] = useState(todayIn(business.timezone));
  const [category, setCategory] = useState('');
  const [showVoided, setShowVoided] = useState(false);
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const [voiding, setVoiding] = useState<Expense | null>(null);
  const categories = useAsync(() => api.get<string[]>('/api/expenses/categories'), []);
  const list = useAsync(
    () => api.get<ExpenseList>('/api/expenses', { from, to, category, includeVoided: showVoided, page, size: 50 }),
    [from, to, category, showVoided, page],
  );

  return (
    <div>
      <div className="page-head">
        <h1>Expenses</h1>
        <button className="btn btn-primary" onClick={() => setAdding(true)}>
          Record expense
        </button>
      </div>
      <div className="toolbar wrap">
        <label className="inline">
          From <input type="date" value={from} max={to} onChange={(e) => (setFrom(e.target.value), setPage(0))} />
        </label>
        <label className="inline">
          To <input type="date" value={to} min={from} onChange={(e) => (setTo(e.target.value), setPage(0))} />
        </label>
        <select value={category} onChange={(e) => (setCategory(e.target.value), setPage(0))} aria-label="Category">
          <option value="">All categories</option>
          {(categories.data ?? []).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <label className="check">
          <input type="checkbox" checked={showVoided} onChange={(e) => setShowVoided(e.target.checked)} /> Show voided
        </label>
      </div>
      <DataState {...list} onRetry={list.reload}>
        {(data) => (
          <>
            <div className="stat-grid">
              <div className="card stat">
                <div className="stat-label">Total spent</div>
                <div className="stat-value">{fmt(data.total)}</div>
                <div className="muted small">Voided expenses are left out</div>
              </div>
              {data.byCategory.slice(0, 3).map((c) => (
                <div className="card stat" key={c.category}>
                  <div className="stat-label">{c.category}</div>
                  <div className="stat-value">{fmt(c.amount)}</div>
                  <div className="muted small">{c.count} entries</div>
                </div>
              ))}
            </div>
            {data.content.length === 0 ? (
              <div className="state empty">No expenses in this period.</div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Category</th>
                      <th>Description</th>
                      <th>Paid to</th>
                      <th>Paid by</th>
                      <th className="num">Amount</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.content.map((e) => (
                      <tr key={e.id} className={e.voided ? 'row-voided' : ''}>
                        <td>{e.expenseDate}</td>
                        <td>{e.category}</td>
                        <td>
                          {e.description ?? ''}
                          <div className="muted small">
                            Recorded by {e.userName}
                            {e.voided && (
                              <>
                                {' '}
                                · <StatusPill tone="muted">Voided</StatusPill> {e.voidReason} ({e.voidedByName},{' '}
                                {formatDateTime(e.voidedAt, business.timezone)})
                              </>
                            )}
                          </div>
                        </td>
                        <td>{e.paidTo ?? ''}</td>
                        <td>
                          {expenseMethodLabels[e.method]}
                          {e.reference && <div className="muted small">{e.reference}</div>}
                        </td>
                        <td className="num strong">{fmt(e.amount)}</td>
                        <td className="row-actions">
                          {!e.voided && (
                            <button className="btn btn-small btn-ghost" onClick={() => setVoiding(e)}>
                              Void
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination page={data} onPage={setPage} />
          </>
        )}
      </DataState>
      {adding && (
        <ExpenseModal
          categories={categories.data ?? []}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            list.reload();
            categories.reload();
          }}
        />
      )}
      {voiding && (
        <VoidModal
          expense={voiding}
          onClose={() => setVoiding(null)}
          onDone={() => {
            setVoiding(null);
            list.reload();
          }}
        />
      )}
    </div>
  );
}

function ExpenseModal({ categories, onClose, onSaved }: { categories: string[]; onClose: () => void; onSaved: () => void }) {
  const business = useBusiness();
  const [form, setForm] = useState({
    expenseDate: todayIn(business.timezone),
    category: '',
    description: '',
    amount: '',
    method: 'CASH' as ExpenseMethod,
    reference: '',
    paidTo: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/expenses', form);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Record expense" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <ErrorBanner message={error} />
        <div className="grid-2">
          <Field label="Date">
            <input type="date" value={form.expenseDate} max={todayIn(business.timezone)} onChange={set('expenseDate')} required />
          </Field>
          <Field label="Category" hint="Pick one or type a new one">
            <input list="expense-categories" value={form.category} onChange={set('category')} required maxLength={60} autoFocus />
            <datalist id="expense-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label="Amount">
            <input type="number" min="0.01" step="0.01" inputMode="decimal" value={form.amount} onChange={set('amount')} required />
          </Field>
          <Field label="Paid by">
            <select value={form.method} onChange={set('method')}>
              {(Object.keys(expenseMethodLabels) as ExpenseMethod[]).map((m) => (
                <option key={m} value={m}>
                  {expenseMethodLabels[m]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Paid to (optional)">
            <input value={form.paidTo} onChange={set('paidTo')} maxLength={150} />
          </Field>
          <Field label="Reference (optional)" hint="Receipt or transaction code">
            <input value={form.reference} onChange={set('reference')} maxLength={100} />
          </Field>
        </div>
        <Field label="Description (optional)">
          <input value={form.description} onChange={set('description')} maxLength={300} />
        </Field>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save expense'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function VoidModal({ expense, onClose, onDone }: { expense: Expense; onClose: () => void; onDone: () => void }) {
  const business = useBusiness();
  const fmt = money(business);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal title="Void expense" onClose={onClose}>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await api.post(`/api/expenses/${expense.id}/void`, { reason });
            onDone();
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <p>
          {expense.category} · {fmt(expense.amount)} on {expense.expenseDate}. A voided expense stays in the list for the record but is
          left out of totals and reports.
        </p>
        <ErrorBanner message={error} />
        <Field label="Reason (required)">
          <input value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={500} autoFocus />
        </Field>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-danger" disabled={busy || !reason.trim()}>
            Void expense
          </button>
        </div>
      </form>
    </Modal>
  );
}

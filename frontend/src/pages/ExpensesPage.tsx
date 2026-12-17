import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api/client';
import type { Expense, ExpenseList, ExpenseMethod } from '../api/types';
import { useBusiness } from '../auth/AuthContext';
import { DataState, ErrorBanner, Field, Modal, Pagination, StatusPill } from '../components/ui';
import { firstOfMonthIn, formatDateTime, money, todayIn } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { useT } from '../i18n/I18nProvider';

// Labels are English; shown through t().
export const expenseMethodLabels: Record<ExpenseMethod, string> = {
  CASH: 'Cash',
  CARD: 'Card',
  MOBILE_MONEY: 'Mobile money',
  BANK: 'Bank transfer',
};

export default function ExpensesPage() {
  const t = useT();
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
        <h1>{t('Expenses')}</h1>
        <button className="btn btn-primary" onClick={() => setAdding(true)}>
          {t('Record expense')}
        </button>
      </div>
      <div className="toolbar wrap">
        <label className="inline">
          {t('From')} <input type="date" value={from} max={to} onChange={(e) => (setFrom(e.target.value), setPage(0))} />
        </label>
        <label className="inline">
          {t('To')} <input type="date" value={to} min={from} onChange={(e) => (setTo(e.target.value), setPage(0))} />
        </label>
        <select value={category} onChange={(e) => (setCategory(e.target.value), setPage(0))} aria-label={t('Category')}>
          <option value="">{t('All categories')}</option>
          {(categories.data ?? []).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <label className="check">
          <input type="checkbox" checked={showVoided} onChange={(e) => setShowVoided(e.target.checked)} /> {t('Show voided')}
        </label>
      </div>
      <DataState {...list} onRetry={list.reload}>
        {(data) => (
          <>
            <div className="stat-grid">
              <div className="card stat">
                <div className="stat-label">{t('Total spent')}</div>
                <div className="stat-value">{fmt(data.total)}</div>
                <div className="muted small">{t('Voided expenses are left out')}</div>
              </div>
              {data.byCategory.slice(0, 3).map((c) => (
                <div className="card stat" key={c.category}>
                  <div className="stat-label">{c.category}</div>
                  <div className="stat-value">{fmt(c.amount)}</div>
                  <div className="muted small">{t('{n} entries', { n: c.count })}</div>
                </div>
              ))}
            </div>
            {data.content.length === 0 ? (
              <div className="state empty">{t('No expenses in this period.')}</div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t('Date')}</th>
                      <th>{t('Category')}</th>
                      <th>{t('Description')}</th>
                      <th>{t('Paid to')}</th>
                      <th>{t('Paid by')}</th>
                      <th className="num">{t('Amount')}</th>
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
                            {t('Recorded by {name}', { name: e.userName })}
                            {e.voided && (
                              <>
                                {' '}
                                · <StatusPill tone="muted">{t('Voided')}</StatusPill> {e.voidReason} ({e.voidedByName},{' '}
                                {formatDateTime(e.voidedAt, business.timezone)})
                              </>
                            )}
                          </div>
                        </td>
                        <td>{e.paidTo ?? ''}</td>
                        <td>
                          {t(expenseMethodLabels[e.method])}
                          {e.reference && <div className="muted small">{e.reference}</div>}
                        </td>
                        <td className="num strong">{fmt(e.amount)}</td>
                        <td className="row-actions">
                          {!e.voided && (
                            <button className="btn btn-small btn-ghost" onClick={() => setVoiding(e)}>
                              {t('Void')}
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
  const t = useT();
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
    <Modal title={t('Record expense')} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <ErrorBanner message={error} />
        <div className="grid-2">
          <Field label={t('Date')}>
            <input type="date" value={form.expenseDate} max={todayIn(business.timezone)} onChange={set('expenseDate')} required />
          </Field>
          <Field label={t('Category')} hint={t('Pick one or type a new one')}>
            <input list="expense-categories" value={form.category} onChange={set('category')} required maxLength={60} autoFocus />
            <datalist id="expense-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label={t('Amount')}>
            <input type="number" min="0.01" step="0.01" inputMode="decimal" value={form.amount} onChange={set('amount')} required />
          </Field>
          <Field label={t('Paid by')}>
            <select value={form.method} onChange={set('method')}>
              {(Object.keys(expenseMethodLabels) as ExpenseMethod[]).map((m) => (
                <option key={m} value={m}>
                  {t(expenseMethodLabels[m])}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('Paid to (optional)')}>
            <input value={form.paidTo} onChange={set('paidTo')} maxLength={150} />
          </Field>
          <Field label={t('Reference (optional)')} hint={t('Receipt or transaction code')}>
            <input value={form.reference} onChange={set('reference')} maxLength={100} />
          </Field>
        </div>
        <Field label={t('Description (optional)')}>
          <input value={form.description} onChange={set('description')} maxLength={300} />
        </Field>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? t('Saving…') : t('Save expense')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function VoidModal({ expense, onClose, onDone }: { expense: Expense; onClose: () => void; onDone: () => void }) {
  const t = useT();
  const business = useBusiness();
  const fmt = money(business);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal title={t('Void expense')} onClose={onClose}>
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
          {t('{category} · {amount} on {date}.', { category: expense.category, amount: fmt(expense.amount), date: expense.expenseDate })}{' '}
          {t('A voided expense stays in the list for the record but is left out of totals and reports.')}
        </p>
        <ErrorBanner message={error} />
        <Field label={t('Reason (required)')}>
          <input value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={500} autoFocus />
        </Field>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn btn-danger" disabled={busy || !reason.trim()}>
            {t('Void expense')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

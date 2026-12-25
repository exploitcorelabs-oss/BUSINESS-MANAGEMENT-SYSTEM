import { useState } from 'react';
import { api } from '../../api/client';
import type { Expense, ExpenseList, ExpenseMethod } from '../../api/types';
import { useBusiness } from '../../auth/AuthContext';
import { BarList } from '../../components/charts';
import Icon from '../../components/Icon';
import { PeriodPicker, usePeriod } from '../../components/Period';
import { DataState, DataTable, Empty, FormModal, PageHead, Pagination, StatusPill, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDate, formatDateTime, money, todayIn } from '../../lib/format';
import { optionsOf } from '../../lib/labels';
import { useAsync } from '../../lib/useAsync';

// Labels are English; shown through t().
export const expenseMethodLabels: Record<ExpenseMethod, string> = {
  CASH: 'Cash',
  CARD: 'Card',
  MOBILE_MONEY: 'Mobile money',
  BANK: 'Bank transfer',
};

export default function ExpensesPage() {
  const t = useT();
  const toast = useToast();
  const business = useBusiness();
  const fmt = money(business);
  const [period, setPeriod] = usePeriod('month');
  const [category, setCategory] = useState('');
  const [showVoided, setShowVoided] = useState(false);
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const [voiding, setVoiding] = useState<Expense | null>(null);
  const categories = useAsync(() => api.get<string[]>('/api/expenses/categories'), []);
  const list = useAsync(() => api.get<ExpenseList>('/api/expenses', { from: period.from, to: period.to, category, includeVoided: showVoided, page, size: 50 }), [period, category, showVoided, page]);

  return (
    <div>
      <PageHead title={t('Expenses')}>
        <button className="btn btn-primary" onClick={() => setAdding(true)}>
          <Icon name="plus" size={16} /> {t('Record expense')}
        </button>
      </PageHead>
      <div className="toolbar">
        <PeriodPicker value={period} onChange={(p) => (setPeriod(p), setPage(0))} keys={['week', 'month', 'quarter', 'year', 'custom']} />
        <select value={category} onChange={(e) => (setCategory(e.target.value), setPage(0))} aria-label={t('Category')}>
          <option value="">{t('All categories')}</option>
          {(categories.data ?? []).map((c) => (
            <option key={c} value={c}>
              {t(c)}
            </option>
          ))}
        </select>
        <label className="check">
          <input type="checkbox" checked={showVoided} onChange={(e) => (setShowVoided(e.target.checked), setPage(0))} /> {t('Show voided')}
        </label>
      </div>
      <DataState {...list} onRetry={list.reload}>
        {(data) => (
          <div className="split">
            <div>
              {data.content.length === 0 ? (
                <Empty icon="wallet" title={t('No expenses in this period.')}>
                  {t('Record rent, transport, airtime and everything else the business pays for.')}
                </Empty>
              ) : (
                <DataTable
                  rows={data.content}
                  rowKey={(e) => e.id}
                  rowClass={(e) => (e.voided ? 'row-voided' : '')}
                  cols={[
                    {
                      head: t('Category'),
                      main: true,
                      cell: (e) => (
                        <>
                          {t(e.category)} {e.voided && <StatusPill tone="muted">{t('Voided')}</StatusPill>}
                          <span className="sub">{[e.description, e.paidTo && t('to {name}', { name: e.paidTo })].filter(Boolean).join(' · ')}</span>
                          {e.voided && (
                            <span className="sub">
                              {e.voidReason} ({e.voidedByName}, {formatDateTime(e.voidedAt, business.timezone)})
                            </span>
                          )}
                        </>
                      ),
                    },
                    { head: t('Date'), cell: (e) => formatDate(e.expenseDate), bare: true },
                    {
                      head: t('Paid by'),
                      bare: true,
                      cell: (e) => (
                        <>
                          {t(expenseMethodLabels[e.method])} {e.reference && <span className="muted small">{e.reference}</span>}
                        </>
                      ),
                    },
                    { head: t('Recorded by'), cell: (e) => e.userName },
                    { head: t('Amount'), cell: (e) => fmt(e.amount), num: true, side: true },
                    {
                      head: '',
                      actions: true,
                      cell: (e) =>
                        !e.voided && (
                          <button className="btn btn-small btn-ghost" onClick={() => setVoiding(e)}>
                            {t('Void')}
                          </button>
                        ),
                    },
                  ]}
                />
              )}
              <Pagination page={data} onPage={setPage} />
            </div>
            <aside className="card" style={{ alignSelf: 'start' }}>
              <h2>{t('Total spent')}</h2>
              <p style={{ fontSize: '1.4rem', fontWeight: 650 }}>{fmt(data.total)}</p>
              <p className="muted small">{t('Voided expenses are left out')}</p>
              <BarList rows={data.byCategory.map((c) => ({ key: c.category, name: t(c.category), value: c.amount, note: t('{n} entries', { n: c.count }) }))} format={fmt} empty="" />
            </aside>
          </div>
        )}
      </DataState>
      {adding && (
        <FormModal
          title={t('Record expense')}
          submitLabel={t('Save expense')}
          initial={{ expenseDate: todayIn(business.timezone) }}
          fields={[
            { name: 'expenseDate', label: t('Date'), type: 'date', required: true, half: true, max: todayIn(business.timezone) },
            { name: 'amount', label: t('Amount'), type: 'money', min: '0.01', required: true, half: true },
            { name: 'category', label: t('Category'), type: 'combo', suggestions: categories.data ?? [], required: true, maxLength: 60, half: true, hint: t('Pick one or type a new one') },
            { name: 'method', label: t('Paid by'), type: 'select', options: optionsOf(expenseMethodLabels, t), half: true },
            { name: 'paidTo', label: t('Paid to'), maxLength: 150, half: true },
            { name: 'reference', label: t('Reference'), maxLength: 100, half: true, hint: t('Receipt or transaction code') },
            { name: 'description', label: t('Description'), maxLength: 300 },
          ]}
          onClose={() => setAdding(false)}
          onSubmit={async (v) => {
            await api.post('/api/expenses', v);
            setAdding(false);
            toast(t('Expense recorded'));
            list.reload();
            categories.reload();
          }}
        />
      )}
      {voiding && (
        <FormModal
          title={t('Void expense')}
          intro={
            <>
              {t('{category} · {amount} on {date}.', { category: t(voiding.category), amount: fmt(voiding.amount), date: formatDate(voiding.expenseDate) })} {t('A voided expense stays in the list for the record but is left out of totals and reports.')}
            </>
          }
          danger
          submitLabel={t('Void expense')}
          fields={[{ name: 'reason', label: t('Reason'), required: true, maxLength: 500 }]}
          onClose={() => setVoiding(null)}
          onSubmit={async (v) => {
            await api.post(`/api/expenses/${voiding.id}/void`, v);
            setVoiding(null);
            toast(t('Expense voided'));
            list.reload();
          }}
        />
      )}
    </div>
  );
}

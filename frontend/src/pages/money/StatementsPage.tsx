import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import { useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import { PeriodPicker, usePeriod } from '../../components/Period';
import { Alert, DataState, Empty, PageHead, Tabs } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDate, money, todayIn } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { currencyName } from '../../lib/options';

interface Line {
  accountId: number;
  code: string;
  name: string;
  amount: number;
}
interface ProfitLoss {
  income: Line[];
  totalIncome: number;
  costOfSales: Line[];
  totalCostOfSales: number;
  grossProfit: number;
  expenses: Line[];
  totalExpenses: number;
  netProfit: number;
}
interface Balance {
  assets: Line[];
  totalAssets: number;
  liabilities: Line[];
  totalLiabilities: number;
  equity: Line[];
  profitToDate: number;
  totalEquity: number;
  balanced: boolean;
}
interface CashFlow {
  opening: number;
  lines: { group: string; name: string; amount: number }[];
  net: number;
  closing: number;
}
interface TrialRow {
  accountId: number;
  code: string;
  name: string;
  debit: number;
  credit: number;
}

// Labels are English; shown through t(). In the order they appear.
export const cashGroups: Record<string, string> = {
  CUSTOMERS: 'From selling',
  SUPPLIERS: 'For stock',
  EXPENSES: 'Running costs',
  OTHER_OPERATING: 'Other day-to-day',
  INVESTING: 'Equipment and investments',
  FINANCING: 'Owner and loans',
  OPENING: 'Opening balances',
};
type Tab = 'profit' | 'balance' | 'cash' | 'trial';

export default function StatementsPage() {
  const t = useT();
  const business = useBusiness();
  const fmt = money(business);
  const [tab, setTab] = useState<Tab>('profit');
  const [period, setPeriod] = usePeriod('month');
  const [asOf, setAsOf] = useState(todayIn(business.timezone));
  const ranged = tab === 'profit' || tab === 'cash';
  const range = { from: period.from, to: period.to };
  const pl = useAsync(() => (tab === 'profit' ? api.get<ProfitLoss>('/api/accounting/profit-loss', range) : Promise.resolve(null)), [tab, period]);
  const bs = useAsync(() => (tab === 'balance' ? api.get<Balance>('/api/accounting/balance-sheet', { asOf }) : Promise.resolve(null)), [tab, asOf]);
  const cf = useAsync(() => (tab === 'cash' ? api.get<CashFlow>('/api/accounting/cash-flow', range) : Promise.resolve(null)), [tab, period]);
  const tb = useAsync(() => (tab === 'trial' ? api.get<TrialRow[]>('/api/accounting/trial-balance', { asOf }) : Promise.resolve(null)), [tab, asOf]);
  const titles: Record<Tab, string> = { profit: t('Profit and loss'), balance: t('Balance sheet'), cash: t('Cash flow'), trial: t('Trial balance') };

  const amount = (n: number) => <span className={n < 0 ? 'text-bad' : ''}>{n < 0 ? `(${fmt(-n)})` : fmt(n)}</span>;
  const section = (title: string, lines: Line[], total: number, totalLabel: string) => (
    <>
      <tr className="group-row">
        <th colSpan={2}>{title}</th>
      </tr>
      {lines.length === 0 && (
        <tr>
          <td className="muted">{t('Nothing here')}</td>
          <td />
        </tr>
      )}
      {lines.map((l) => (
        <tr key={l.accountId}>
          <td>
            {l.accountId === 0 ? t(l.name) : <Link to={`/accounting/accounts/${l.accountId}${ranged ? `?from=${period.from}&to=${period.to}` : ''}`}>{t(l.name)}</Link>}
          </td>
          <td className="num">{amount(l.amount)}</td>
        </tr>
      ))}
      {row(totalLabel, total, 'total-row')}
    </>
  );
  const row = (label: string, n: number, cls: string) => (
    <tr className={cls}>
      <td>{label}</td>
      <td className="num">{amount(n)}</td>
    </tr>
  );
  const sheet = (body: ReactNode) => (
    <div className="card print-sheet statement">
      <header>
        <strong>{business.name}</strong>
        <span>
          {titles[tab]} · {ranged ? `${formatDate(period.from)} – ${formatDate(period.to)}` : t('as of {date}', { date: formatDate(asOf) })} · {currencyName(business.currency)}
        </span>
      </header>
      <table className="table">
        <tbody>{body}</tbody>
      </table>
    </div>
  );

  return (
    <div>
      <PageHead title={t('Financial statements')} text={t('Built from the ledger, which every sale, purchase, payment and expense writes to.')}>
        <button className="btn" onClick={() => window.print()}>
          <Icon name="print" size={16} /> {t('Print')}
        </button>
      </PageHead>
      <Tabs value={tab} onChange={setTab} items={(Object.keys(titles) as Tab[]).map((key) => ({ key, label: titles[key] }))} />
      <div className="toolbar">
        {ranged ? (
          <PeriodPicker value={period} onChange={setPeriod} keys={['month', 'quarter', 'year', 'custom']} />
        ) : (
          <label className="inline">
            {t('As of')} <input type="date" value={asOf} onChange={(e) => e.target.value && setAsOf(e.target.value)} />
          </label>
        )}
      </div>
      {tab === 'profit' && (
        <DataState {...pl} onRetry={pl.reload} isEmpty={(d) => !d}>
          {(d) =>
            sheet(
              <>
                {section(t('Income'), d!.income, d!.totalIncome, t('Total income'))}
                {section(t('Cost of what you sold'), d!.costOfSales, d!.totalCostOfSales, t('Total cost of sales'))}
                {row(t('Gross profit'), d!.grossProfit, 'grand-row')}
                {section(t('Expenses'), d!.expenses, d!.totalExpenses, t('Total expenses'))}
                {row(d!.netProfit < 0 ? t('Net loss') : t('Net profit'), d!.netProfit, 'grand-row')}
              </>,
            )
          }
        </DataState>
      )}
      {tab === 'balance' && (
        <DataState {...bs} onRetry={bs.reload} isEmpty={(d) => !d}>
          {(d) => (
            <>
              {!d!.balanced && <Alert tone="error">{t('The two sides do not match. Tell your system administrator.')}</Alert>}
              {sheet(
                <>
                  {section(t('What the business has'), d!.assets, d!.totalAssets, t('Total assets'))}
                  {section(t('What it owes'), d!.liabilities, d!.totalLiabilities, t('Total liabilities'))}
                  {section(t('What belongs to the owner'), [...d!.equity, { accountId: 0, code: '', name: 'Profit to date', amount: d!.profitToDate }].filter((l) => l.accountId || l.amount), d!.totalEquity, t('Total equity'))}
                  {row(t('Liabilities and equity'), d!.totalLiabilities + d!.totalEquity, 'grand-row')}
                </>,
              )}
            </>
          )}
        </DataState>
      )}
      {tab === 'cash' && (
        <DataState {...cf} onRetry={cf.reload} isEmpty={(d) => !d}>
          {(d) =>
            sheet(
              <>
                {row(t('Money at the start'), d!.opening, 'total-row')}
                {Object.entries(cashGroups).map(([group, label]) => {
                  const lines = d!.lines.filter((l) => l.group === group);
                  return (
                    lines.length > 0 && [
                      <tr key={group} className="group-row">
                        <th colSpan={2}>{t(label)}</th>
                      </tr>,
                      ...lines.map((l) => (
                        <tr key={group + l.name}>
                          <td>{t(l.name)}</td>
                          <td className="num">{amount(l.amount)}</td>
                        </tr>
                      )),
                    ]
                  );
                })}
                {row(t('Change in money'), d!.net, 'total-row')}
                {row(t('Money at the end'), d!.closing, 'grand-row')}
              </>,
            )
          }
        </DataState>
      )}
      {tab === 'trial' && (
        <DataState {...tb} onRetry={tb.reload} isEmpty={(d) => !d || d.length === 0} empty={<Empty icon="book" title={t('No entries yet')} />}>
          {(d) =>
            sheet(
              <>
                <tr className="group-row">
                  <th>{t('Account')}</th>
                  <th className="num">{t('Debit')}</th>
                  <th className="num">{t('Credit')}</th>
                </tr>
                {d!.map((r) => (
                  <tr key={r.accountId}>
                    <td>
                      <span className="mono muted">{r.code}</span> <Link to={`/accounting/accounts/${r.accountId}`}>{t(r.name)}</Link>
                    </td>
                    <td className="num">{r.debit ? fmt(r.debit) : ''}</td>
                    <td className="num">{r.credit ? fmt(r.credit) : ''}</td>
                  </tr>
                ))}
                <tr className="grand-row">
                  <td>{t('Total')}</td>
                  <td className="num">{fmt(d!.reduce((s, r) => s + r.debit, 0))}</td>
                  <td className="num">{fmt(d!.reduce((s, r) => s + r.credit, 0))}</td>
                </tr>
              </>,
            )
          }
        </DataState>
      )}
    </div>
  );
}

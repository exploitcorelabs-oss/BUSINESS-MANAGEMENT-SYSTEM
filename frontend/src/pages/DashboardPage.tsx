import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { PaymentMethod } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import { BarList, Legend, TimeChart, type Series } from '../components/charts';
import Icon, { type IconName } from '../components/Icon';
import { PeriodPicker, usePeriod } from '../components/Period';
import { DataState, DataTable, Empty, Figure, Figures, PageHead, Segment } from '../components/ui';
import { useT } from '../i18n/I18nProvider';
import { formatDate, formatDateTime, formatMonth, formatNumber, money, paymentLabels } from '../lib/format';
import { useAsync } from '../lib/useAsync';

interface Totals {
  sales: number;
  salesTotal: number;
  revenue: number;
  grossProfit: number;
  expenses: number;
  netProfit: number;
  moneyIn: number;
  moneyOut: number;
  cashClosing: number;
}
interface Dashboard {
  current: Totals;
  previous: Totals;
  receivable: { total: number; customers: number; overdue: number; invoices: number };
  payable: { total: number; overdue: number };
  cash: { name: string; systemKey?: string; balance: number }[];
  stock: { value: number; products: number; low: number; out: number };
  unit: 'day' | 'month';
  series: { date: string; revenue: number; costs: number; moneyIn: number; moneyOut: number }[];
  topProducts: { productId: number; name: string; quantity: number; revenue: number }[];
  payments: { method: PaymentMethod; amount: number; count: number }[];
  branches: { id: number; name: string; revenue: number; grossProfit: number; sales: number }[];
  staff: { name: string; revenue: number; sales: number }[];
  recent: { kind: string; id: number; reference?: string; party?: string; amount: number; createdAt: string }[];
}

const recentKinds: Record<string, [string, IconName, (id: number) => string]> = {
  SALE: ['Sale', 'receipt', (id) => `/sales/${id}`],
  REFUND: ['Refund', 'back', (id) => `/sales/${id}`],
  EXPENSE: ['Expense', 'wallet', () => '/expenses'],
  SUPPLIER_PAYMENT: ['Payment to supplier', 'truck', (id) => `/suppliers/${id}`],
  CUSTOMER_PAYMENT: ['Payment from customer', 'person', (id) => `/customers/${id}`],
};

/** Change against the days just before. goodUp says whether more is better. */
function Delta({ now, before, goodUp = true }: { now: number; before: number; goodUp?: boolean }) {
  const t = useT();
  if (!before) return <>{t('nothing to compare with yet')}</>;
  const pct = Math.round(((now - before) / Math.abs(before)) * 100);
  if (Math.abs(pct) > 999) return null; // the earlier days were close to nothing, so a percentage would mislead
  if (pct === 0) return <>{t('same as before')}</>;
  const good = pct > 0 === goodUp;
  return (
    <>
      <span className={'delta ' + (good ? 'text-ok' : 'text-bad')}>
        {pct > 0 ? '▲' : '▼'} {Math.abs(pct)}%
      </span>{' '}
      {t('vs the days before')}
    </>
  );
}

export default function DashboardPage() {
  const business = useBusiness();
  const { user, uses, has, branchId, branches } = useAuth();
  const t = useT();
  const fmt = money(business);
  const [period, setPeriod] = usePeriod('month');
  const [view, setView] = useState<'profit' | 'cash' | 'table'>('profit');
  const data = useAsync(() => api.get<Dashboard>('/api/dashboard', { from: period.from, to: period.to }), [period.from, period.to]);
  const where = branches.length > 1 ? (branches.find((b) => b.id === branchId)?.name ?? t('All branches')) : null;

  return (
    <div>
      <PageHead
        title={t('Dashboard')}
        text={
          <>
            {period.from === period.to ? formatDate(period.from) : `${formatDate(period.from)} – ${formatDate(period.to)}`}
            {where && ` · ${where}`}
          </>
        }
      >
        <PeriodPicker value={period} onChange={setPeriod} />
      </PageHead>
      <DataState {...data} onRetry={data.reload} rows={10}>
        {(d) => {
          const short = (date: string) => (d.unit === 'month' ? formatMonth(date).split(' ')[0] : formatDate(date, 'short'));
          const long = (date: string) => (d.unit === 'month' ? formatMonth(date) : formatDate(date));
          const profit: Series[] = [
            { name: t('Revenue'), color: 'var(--series-1)', values: d.series.map((s) => s.revenue) },
            { name: t('Costs'), color: 'var(--series-2)', values: d.series.map((s) => s.costs) },
          ];
          const cash: Series[] = [
            { name: t('Money in'), color: 'var(--series-3)', values: d.series.map((s) => s.moneyIn) },
            { name: t('Money out'), color: 'var(--series-2)', values: d.series.map((s) => s.moneyOut) },
          ];
          const fresh = d.stock.products === 0 && d.previous.sales === 0 && d.current.sales === 0;
          return (
            <div className="stack">
              {fresh && user && (
                <div className="card">
                  <h2>{t('Get your first sale in')}</h2>
                  <p className="muted">{t('Figures appear here as soon as you record them. Nothing on this page is sample data.')}</p>
                  <div className="btn-row" style={{ marginTop: '0.8rem' }}>
                    <Link className="btn btn-primary" to="/products">
                      {t('Add products')}
                    </Link>
                    {uses('POS') && (
                      <Link className="btn" to="/checkout">
                        {t('Open the point of sale')}
                      </Link>
                    )}
                  </div>
                </div>
              )}
              <div>
                <Figures>
                  <Figure label={t('Revenue')} value={fmt(d.current.revenue)} note={<Delta now={d.current.revenue} before={d.previous.revenue} />} />
                  <Figure label={t('Gross profit')} value={fmt(d.current.grossProfit)} note={<Delta now={d.current.grossProfit} before={d.previous.grossProfit} />} />
                  <Figure label={t('Expenses')} value={fmt(d.current.expenses)} note={<Delta now={d.current.expenses} before={d.previous.expenses} goodUp={false} />} />
                  <Figure label={t('Net profit')} value={fmt(d.current.netProfit)} tone={d.current.netProfit < 0 ? 'bad' : undefined} note={<Delta now={d.current.netProfit} before={d.previous.netProfit} />} />
                  <Figure label={t('Sales made')} value={formatNumber(d.current.sales)} note={d.current.sales > 0 ? t('{amount} on average', { amount: fmt(d.current.salesTotal / d.current.sales) }) : t('none yet')} />
                </Figures>

                <div className="split wide-side">
                  <section className="card">
                    <div className="card-head">
                      <h2>{view === 'cash' ? t('Cash flow') : t('Revenue and costs')}</h2>
                      <Segment
                        label={t('Chart')}
                        value={view}
                        onChange={setView}
                        items={[
                          ['profit', t('Profit')],
                          ['cash', t('Cash')],
                          ['table', t('Table')],
                        ]}
                      />
                    </div>
                    {view === 'table' ? (
                      <div style={{ maxHeight: 300, overflowY: 'auto' }}>
                        <DataTable
                          rows={[...d.series].reverse()}
                          rowKey={(r) => r.date}
                          cols={[
                            { head: t('Date'), cell: (r) => long(r.date), main: true },
                            { head: t('Revenue'), cell: (r) => fmt(r.revenue), num: true },
                            { head: t('Costs'), cell: (r) => fmt(r.costs), num: true },
                            { head: t('Money in'), cell: (r) => fmt(r.moneyIn), num: true },
                            { head: t('Money out'), cell: (r) => fmt(r.moneyOut), num: true },
                          ]}
                        />
                      </div>
                    ) : (
                      <>
                        <Legend series={view === 'cash' ? cash : profit} />
                        <TimeChart
                          kind={view === 'cash' || d.series.length < 3 ? 'bar' : 'line'}
                          labels={d.series.map((s) => short(s.date))}
                          tipLabels={d.series.map((s) => long(s.date))}
                          series={view === 'cash' ? cash : profit}
                          format={fmt}
                          height={300}
                          label={view === 'cash' ? t('Cash flow') : t('Revenue and costs')}
                        />
                      </>
                    )}
                  </section>
                  <section className="card">
                    <h2>{t('Needs attention')}</h2>
                    <ul className="plain-list">
                      <Attention to="/debtors" label={t('Customers owe you')} value={fmt(d.receivable.total)} note={d.receivable.overdue > 0 ? t('{amount} past due', { amount: fmt(d.receivable.overdue) }) : undefined} open={has('CUSTOMERS_MANAGE')} />
                      {uses('PURCHASING') && <Attention to="/bills?state=OPEN" label={t('You owe suppliers')} value={fmt(d.payable.total)} note={d.payable.overdue > 0 ? t('{amount} past due', { amount: fmt(d.payable.overdue) }) : undefined} open={has('SUPPLIER_PAYMENTS')} />}
                      {uses('INVENTORY') && (
                        <>
                          <Attention to="/inventory?low=1" label={t('Running low')} value={t('{n} products', { n: d.stock.low + d.stock.out })} note={d.stock.out > 0 ? t('{n} out of stock', { n: d.stock.out }) : undefined} open={has('INVENTORY_MANAGE')} />
                          <Attention to="/reports/stock-valuation" label={t('Stock on hand, at cost')} value={fmt(d.stock.value)} open={has('REPORTS')} />
                        </>
                      )}
                    </ul>
                    {d.cash.length > 0 && (
                      <>
                        <h3 style={{ margin: '1rem 0 0.2rem' }}>{t('Money you have')}</h3>
                        <ul className="plain-list">
                          {d.cash.map((c) => (
                            <li key={c.name}>
                              <span className="muted">{t(c.name)}</span>
                              <span className={'strong' + (c.balance < 0 ? ' text-bad' : '')}>{fmt(c.balance)}</span>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </section>
                </div>
              </div>

              <div className="grid-3 gap">
                <section className="card">
                  <h2>{t('Best-selling products')}</h2>
                  <BarList rows={d.topProducts.map((p) => ({ key: p.productId, name: <Link to={`/products/${p.productId}`}>{p.name}</Link>, value: p.revenue, note: t('{n} sold', { n: p.quantity }) }))} format={fmt} />
                </section>
                <section className="card">
                  <h2>{d.branches.length > 1 ? t('Branches') : t('Sales by staff')}</h2>
                  {d.branches.length > 1 ? (
                    <BarList rows={d.branches.map((b) => ({ key: b.id, name: b.name, value: b.revenue, note: t('{n} sales', { n: b.sales }) }))} format={fmt} />
                  ) : (
                    <BarList rows={d.staff.map((s) => ({ key: s.name, name: s.name, value: s.revenue, note: t('{n} sales', { n: s.sales }) }))} format={fmt} />
                  )}
                </section>
                <section className="card">
                  <h2>{t('How customers paid')}</h2>
                  <BarList rows={d.payments.map((p) => ({ key: p.method, name: t(paymentLabels[p.method]), value: p.amount, note: t('{n} payments', { n: p.count }) }))} format={fmt} />
                </section>
              </div>

              <div className={d.branches.length > 1 ? 'split wide-side' : ''}>
                <section className="card">
                  <h2>{t('Recent transactions')}</h2>
                  {d.recent.length === 0 ? (
                    <Empty compact>{t('Sales, payments and expenses will show here.')}</Empty>
                  ) : (
                    <ul className="feed">
                      {d.recent.map((r, i) => {
                        const [label, icon, to] = recentKinds[r.kind];
                        const reference = r.reference && r.kind === 'EXPENSE' ? t(r.reference) : r.reference;
                        return (
                          <li key={i}>
                            <Icon name={icon} />
                            <span>
                              <Link to={to(r.id)}>{r.party ?? reference ?? t(label)}</Link>
                              <span className="muted small" style={{ display: 'block' }}>
                                {t(label)}
                                {r.party && reference ? ` ${reference}` : ''} · {formatDateTime(r.createdAt, business.timezone)}
                              </span>
                            </span>
                            <span className={'strong' + (r.amount < 0 ? ' text-bad' : '')}>{fmt(r.amount)}</span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
                {d.branches.length > 1 && (
                  <section className="card">
                    <h2>{t('Sales by staff')}</h2>
                    <BarList rows={d.staff.map((s) => ({ key: s.name, name: s.name, value: s.revenue, note: t('{n} sales', { n: s.sales }) }))} format={fmt} />
                  </section>
                )}
              </div>
            </div>
          );
        }}
      </DataState>
    </div>
  );
}

function Attention({ to, label, value, note, open }: { to: string; label: string; value: string; note?: string; open: boolean }) {
  return (
    <li>
      <span>{open ? <Link to={to}>{label}</Link> : label}</span>
      <span style={{ textAlign: 'right' }}>
        <span className="strong">{value}</span>
        {note && <span className="small text-bad" style={{ display: 'block' }}>{note}</span>}
      </span>
    </li>
  );
}

import { useState } from 'react';
import { api, download, errorMessage } from '../api/client';
import type { DailyTotal, ProductSales, ReportSummary, StockRow } from '../api/types';
import { useBusiness } from '../auth/AuthContext';
import { DataState, ErrorBanner, StatusPill } from '../components/ui';
import { useT } from '../i18n/I18nProvider';
import { firstOfMonthIn, money, paymentLabels, todayIn } from '../lib/format';
import { useAsync } from '../lib/useAsync';

export default function ReportsPage() {
  const business = useBusiness();
  const t = useT();
  const fmt = money(business);
  const [from, setFrom] = useState(firstOfMonthIn(business.timezone));
  const [to, setTo] = useState(todayIn(business.timezone));
  const [exportError, setExportError] = useState<string | null>(null);
  const range = { from, to };

  const summary = useAsync(() => api.get<ReportSummary>('/api/reports/summary', range), [from, to]);
  const products = useAsync(() => api.get<ProductSales[]>('/api/reports/sales-by-product', range), [from, to]);
  const daily = useAsync(() => api.get<DailyTotal[]>('/api/reports/daily', range), [from, to]);
  const stock = useAsync(() => api.get<StockRow[]>('/api/reports/stock', { lowOnly: true }), []);

  const exportCsv = (report: string, query: Record<string, string | boolean> = range) => {
    setExportError(null);
    download(`/api/reports/${report}/csv`, query, `${report}.csv`).catch((e) => setExportError(errorMessage(e)));
  };

  const setPreset = (preset: 'today' | 'week' | 'month') => {
    const tz = business.timezone;
    setTo(todayIn(tz));
    setFrom(preset === 'today' ? todayIn(tz) : preset === 'week' ? todayIn(tz, -6) : firstOfMonthIn(tz));
  };

  return (
    <div>
      <div className="page-head">
        <h1>{t('Reports')}</h1>
      </div>
      <div className="toolbar wrap">
        <label className="inline">
          {t('From')} <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="inline">
          {t('To')} <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </label>
        <button className="btn btn-small" onClick={() => setPreset('today')}>
          {t('Today')}
        </button>
        <button className="btn btn-small" onClick={() => setPreset('week')}>
          {t('Last 7 days')}
        </button>
        <button className="btn btn-small" onClick={() => setPreset('month')}>
          {t('This month')}
        </button>
        <span className="muted small">{t('Dates are in {zone}', { zone: business.timezone })}</span>
      </div>
      <ErrorBanner message={exportError} />

      <DataState {...summary} onRetry={summary.reload}>
        {(s) => (
          <>
            <div className="stat-grid">
              <Stat label={t('Sales')} value={fmt(s.salesTotal)} sub={t('{n} transactions', { n: s.salesCount })} />
              <Stat label={t('Refunds')} value={fmt(s.refundTotal)} sub={t('{n} refunds', { n: s.refundCount })} />
              <Stat label={t('Net sales')} value={fmt(s.netSales)} sub={t('Sales minus refunds')} />
              <Stat
                label={t('{tax} collected', { tax: t(business.taxLabel) })}
                value={fmt(s.taxTotal - s.refundTaxTotal)}
                sub={t('Discounts given {amount}', { amount: fmt(s.discountTotal) })}
              />
              <Stat label={t('Estimated gross profit')} value={fmt(s.profit.estimatedGrossProfit)} sub={t('Estimate')} />
              <Stat label={t('Expenses')} value={fmt(s.expensesTotal)} sub={s.expensesByCategory.slice(0, 2).map((e) => `${e.category} ${fmt(e.amount)}`).join(' · ') || t('None recorded')} />
              <Stat label={t('Estimated net profit')} value={fmt(s.estimatedNetProfit)} sub={t('Gross profit minus expenses')} />
              <Stat label={t('Debt collected')} value={fmt(s.creditCollected)} sub={t('Customers owe {amount} now', { amount: fmt(s.outstandingCredit) })} />
            </div>
            <p className="muted small">
              {s.profit.note}
              {s.profit.revenueWithoutCost > 0 && <> {t('Revenue without a cost price in this period: {amount}.', { amount: fmt(s.profit.revenueWithoutCost) })}</>}
            </p>
            <div className="card">
              <div className="card-head">
                <h2>{t('Payments by method')}</h2>
                <button className="btn btn-small" onClick={() => exportCsv('summary')}>
                  {t('Export summary CSV')}
                </button>
              </div>
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('Method')}</th>
                    <th className="num">{t('Payments')}</th>
                    <th className="num">{t('Received')}</th>
                    <th className="num">{t('Refunded')}</th>
                    <th className="num">{t('Net')}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.paymentsByMethod.map((p, i) => (
                    <tr key={p.method}>
                      <td>{t(paymentLabels[p.method])}</td>
                      <td className="num">{p.count}</td>
                      <td className="num">{fmt(p.amount)}</td>
                      <td className="num">{fmt(s.refundsByMethod[i].amount)}</td>
                      <td className="num strong">{fmt(s.netByMethod[i].amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </DataState>

      <div className="card">
        <div className="card-head">
          <h2>{t('Daily totals')}</h2>
          <button className="btn btn-small" onClick={() => exportCsv('daily')}>
            {t('Export CSV')}
          </button>
        </div>
        <DataState {...daily} onRetry={daily.reload} isEmpty={(d) => d.length === 0} empty={t('No sales in this period.')}>
          {(rows) => {
            const max = Math.max(...rows.map((r) => r.salesTotal), 1);
            return (
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('Date')}</th>
                    <th className="num">{t('Sales')}</th>
                    <th className="num">{t('Total')}</th>
                    <th className="num">{t('Refunds')}</th>
                    <th className="bar-col" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.day}>
                      <td>{r.day}</td>
                      <td className="num">{r.salesCount}</td>
                      <td className="num">{fmt(r.salesTotal)}</td>
                      <td className="num">{r.refundTotal > 0 ? fmt(r.refundTotal) : ''}</td>
                      <td className="bar-col">
                        <div className="bar" style={{ width: `${(r.salesTotal / max) * 100}%` }} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          }}
        </DataState>
      </div>

      <div className="card">
        <div className="card-head">
          <h2>{t('Sales by product')}</h2>
          <button className="btn btn-small" onClick={() => exportCsv('sales-by-product')}>
            {t('Export CSV')}
          </button>
        </div>
        <DataState {...products} onRetry={products.reload} isEmpty={(d) => d.length === 0} empty={t('No products sold in this period.')}>
          {(rows) => (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('Product')}</th>
                    <th>{t('Category')}</th>
                    <th className="num">{t('Qty sold')}</th>
                    <th className="num">{t('Qty returned')}</th>
                    <th className="num">{t('Sales')}</th>
                    <th className="num">{t('Refunded')}</th>
                    <th className="num">{t('Net')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.productId}>
                      <td>{r.productName}</td>
                      <td>{r.category ?? ''}</td>
                      <td className="num">{r.quantitySold}</td>
                      <td className="num">{r.quantityRefunded || ''}</td>
                      <td className="num">{fmt(r.salesAmount)}</td>
                      <td className="num">{r.refundedAmount > 0 ? fmt(r.refundedAmount) : ''}</td>
                      <td className="num strong">{fmt(r.netAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DataState>
      </div>

      <div className="card">
        <div className="card-head">
          <h2>{t('Low-stock products')}</h2>
          <div className="actions">
            <button className="btn btn-small" onClick={() => exportCsv('stock', { lowOnly: true })}>
              {t('Export low stock CSV')}
            </button>
            <button className="btn btn-small" onClick={() => exportCsv('stock', { lowOnly: false })}>
              {t('Export full stock CSV')}
            </button>
          </div>
        </div>
        <DataState {...stock} onRetry={stock.reload} isEmpty={(d) => d.length === 0} empty={t('No products are low on stock.')}>
          {(rows) => (
            <table className="table">
              <thead>
                <tr>
                  <th>{t('Product')}</th>
                  <th>{t('Barcode')}</th>
                  <th className="num">{t('In stock')}</th>
                  <th className="num">{t('Alert at')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.productId}>
                    <td>{r.name}</td>
                    <td className="mono">{r.barcode ?? ''}</td>
                    <td className="num strong">{r.stockQuantity}</td>
                    <td className="num">{r.lowStockThreshold}</td>
                    <td>
                      <StatusPill tone={r.stockQuantity <= 0 ? 'bad' : 'warn'}>{r.stockQuantity <= 0 ? t('Out of stock') : t('Low')}</StatusPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </DataState>
      </div>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="stat card">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="muted small">{sub}</div>}
    </div>
  );
}

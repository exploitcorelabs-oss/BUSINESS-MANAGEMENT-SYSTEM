import { useState } from 'react';
import { api, download, errorMessage } from '../api/client';
import type { DailyTotal, ProductSales, ReportSummary, StockRow } from '../api/types';
import { useBusiness } from '../auth/AuthContext';
import { DataState, ErrorBanner, StatusPill } from '../components/ui';
import { firstOfMonthIn, money, paymentLabels, todayIn } from '../lib/format';
import { useAsync } from '../lib/useAsync';

export default function ReportsPage() {
  const business = useBusiness();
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
        <h1>Reports</h1>
      </div>
      <div className="toolbar wrap">
        <label className="inline">
          From <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="inline">
          To <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </label>
        <button className="btn btn-small" onClick={() => setPreset('today')}>
          Today
        </button>
        <button className="btn btn-small" onClick={() => setPreset('week')}>
          Last 7 days
        </button>
        <button className="btn btn-small" onClick={() => setPreset('month')}>
          This month
        </button>
        <span className="muted small">Dates are in {business.timezone}</span>
      </div>
      <ErrorBanner message={exportError} />

      <DataState {...summary} onRetry={summary.reload}>
        {(s) => (
          <>
            <div className="stat-grid">
              <Stat label="Sales" value={fmt(s.salesTotal)} sub={`${s.salesCount} transactions`} />
              <Stat label="Refunds" value={fmt(s.refundTotal)} sub={`${s.refundCount} refunds`} />
              <Stat label="Net sales" value={fmt(s.netSales)} sub="Sales minus refunds" />
              <Stat label={`${business.taxLabel} collected`} value={fmt(s.taxTotal - s.refundTaxTotal)} sub={`Discounts given ${fmt(s.discountTotal)}`} />
              <Stat label="Estimated gross profit" value={fmt(s.profit.estimatedGrossProfit)} sub="Estimate" />
              <Stat label="Expenses" value={fmt(s.expensesTotal)} sub={s.expensesByCategory.slice(0, 2).map((e) => `${e.category} ${fmt(e.amount)}`).join(' · ') || 'None recorded'} />
              <Stat label="Estimated net profit" value={fmt(s.estimatedNetProfit)} sub="Gross profit minus expenses" />
              <Stat label="Debt collected" value={fmt(s.creditCollected)} sub={`Customers owe ${fmt(s.outstandingCredit)} now`} />
            </div>
            <p className="muted small">
              {s.profit.note}
              {s.profit.revenueWithoutCost > 0 && <> Revenue without a cost price in this period: {fmt(s.profit.revenueWithoutCost)}.</>}
            </p>
            <div className="card">
              <div className="card-head">
                <h2>Payments by method</h2>
                <button className="btn btn-small" onClick={() => exportCsv('summary')}>
                  Export summary CSV
                </button>
              </div>
              <table className="table">
                <thead>
                  <tr>
                    <th>Method</th>
                    <th className="num">Payments</th>
                    <th className="num">Received</th>
                    <th className="num">Refunded</th>
                    <th className="num">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {s.paymentsByMethod.map((p, i) => (
                    <tr key={p.method}>
                      <td>{paymentLabels[p.method]}</td>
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
          <h2>Daily totals</h2>
          <button className="btn btn-small" onClick={() => exportCsv('daily')}>
            Export CSV
          </button>
        </div>
        <DataState {...daily} onRetry={daily.reload} isEmpty={(d) => d.length === 0} empty="No sales in this period.">
          {(rows) => {
            const max = Math.max(...rows.map((r) => r.salesTotal), 1);
            return (
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th className="num">Sales</th>
                    <th className="num">Total</th>
                    <th className="num">Refunds</th>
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
          <h2>Sales by product</h2>
          <button className="btn btn-small" onClick={() => exportCsv('sales-by-product')}>
            Export CSV
          </button>
        </div>
        <DataState {...products} onRetry={products.reload} isEmpty={(d) => d.length === 0} empty="No products sold in this period.">
          {(rows) => (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Category</th>
                    <th className="num">Qty sold</th>
                    <th className="num">Qty returned</th>
                    <th className="num">Sales</th>
                    <th className="num">Refunded</th>
                    <th className="num">Net</th>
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
          <h2>Low-stock products</h2>
          <div className="actions">
            <button className="btn btn-small" onClick={() => exportCsv('stock', { lowOnly: true })}>
              Export low stock CSV
            </button>
            <button className="btn btn-small" onClick={() => exportCsv('stock', { lowOnly: false })}>
              Export full stock CSV
            </button>
          </div>
        </div>
        <DataState {...stock} onRetry={stock.reload} isEmpty={(d) => d.length === 0} empty="No products are low on stock.">
          {(rows) => (
            <table className="table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Barcode</th>
                  <th className="num">In stock</th>
                  <th className="num">Alert at</th>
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
                      <StatusPill tone={r.stockQuantity <= 0 ? 'bad' : 'warn'}>{r.stockQuantity <= 0 ? 'Out of stock' : 'Low'}</StatusPill>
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

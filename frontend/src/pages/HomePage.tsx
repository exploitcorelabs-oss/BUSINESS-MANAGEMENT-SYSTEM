import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { ReportSummary, StockRow } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import { DataState, StatusPill } from '../components/ui';
import { money, todayIn } from '../lib/format';
import { useAsync } from '../lib/useAsync';

export default function HomePage() {
  const { user, can } = useAuth();
  const business = useBusiness();
  const fmt = money(business);
  const manager = can('OWNER', 'MANAGER');
  const today = todayIn(business.timezone);
  const summary = useAsync(
    () => (manager ? api.get<ReportSummary>('/api/reports/summary', { from: today, to: today }) : Promise.resolve(null as unknown as ReportSummary)),
    [manager, today],
  );
  const low = useAsync(() => (manager ? api.get<StockRow[]>('/api/reports/stock', { lowOnly: true }) : Promise.resolve([])), [manager]);

  return (
    <div>
      <div className="page-head">
        <h1>Hello, {user?.fullName.split(' ')[0]}</h1>
        <Link to="/checkout" className="btn btn-primary btn-xl">
          Start a new sale
        </Link>
      </div>
      {manager && (
        <>
          <h2>Today</h2>
          <DataState {...summary} onRetry={summary.reload}>
            {(s) => (
              <div className="stat-grid">
                <div className="stat card">
                  <div className="stat-label">Sales</div>
                  <div className="stat-value">{fmt(s.salesTotal)}</div>
                  <div className="muted small">{s.salesCount} transactions</div>
                </div>
                <div className="stat card">
                  <div className="stat-label">Refunds</div>
                  <div className="stat-value">{fmt(s.refundTotal)}</div>
                </div>
                <div className="stat card">
                  <div className="stat-label">Net sales</div>
                  <div className="stat-value">{fmt(s.netSales)}</div>
                </div>
                <div className="stat card">
                  <div className="stat-label">Cash (net of refunds)</div>
                  <div className="stat-value">{fmt(s.netByMethod.find((m) => m.method === 'CASH')?.amount ?? 0)}</div>
                </div>
              </div>
            )}
          </DataState>
          <div className="card">
            <div className="card-head">
              <h2>Low-stock alerts</h2>
              <Link to="/inventory">Go to inventory</Link>
            </div>
            <DataState {...low} onRetry={low.reload} isEmpty={(d) => d.length === 0} empty="All products are above their low-stock level.">
              {(rows) => (
                <ul className="plain-list">
                  {rows.slice(0, 10).map((r) => (
                    <li key={r.productId}>
                      <span>{r.name}</span>
                      <span>
                        {r.stockQuantity} left <StatusPill tone={r.stockQuantity <= 0 ? 'bad' : 'warn'}>{r.stockQuantity <= 0 ? 'Out' : 'Low'}</StatusPill>
                      </span>
                    </li>
                  ))}
                  {rows.length > 10 && <li className="muted">and {rows.length - 10} more</li>}
                </ul>
              )}
            </DataState>
          </div>
        </>
      )}
      {!manager && (
        <div className="card">
          <p>Use New sale to scan items and take payment. Sales shows the sales you have made.</p>
        </div>
      )}
    </div>
  );
}

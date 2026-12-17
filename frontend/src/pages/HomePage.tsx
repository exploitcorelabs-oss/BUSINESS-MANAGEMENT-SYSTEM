import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { ReportSummary, StockRow } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import { DataState, StatusPill } from '../components/ui';
import { useT } from '../i18n/I18nProvider';
import { money, todayIn } from '../lib/format';
import { useAsync } from '../lib/useAsync';

export default function HomePage() {
  const { user, can } = useAuth();
  const business = useBusiness();
  const t = useT();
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
        <h1>{t('Hello, {name}', { name: user?.fullName.split(' ')[0] ?? '' })}</h1>
        <Link to="/checkout" className="btn btn-primary btn-xl">
          {t('Start a new sale')}
        </Link>
      </div>
      {manager && (
        <>
          <h2>{t('Today')}</h2>
          <DataState {...summary} onRetry={summary.reload}>
            {(s) => (
              <div className="stat-grid">
                <div className="stat card">
                  <div className="stat-label">{t('Sales')}</div>
                  <div className="stat-value">{fmt(s.salesTotal)}</div>
                  <div className="muted small">{t('{n} transactions', { n: s.salesCount })}</div>
                </div>
                <div className="stat card">
                  <div className="stat-label">{t('Refunds')}</div>
                  <div className="stat-value">{fmt(s.refundTotal)}</div>
                </div>
                <div className="stat card">
                  <div className="stat-label">{t('Net sales')}</div>
                  <div className="stat-value">{fmt(s.netSales)}</div>
                </div>
                <div className="stat card">
                  <div className="stat-label">{t('Cash (net of refunds)')}</div>
                  <div className="stat-value">{fmt(s.netByMethod.find((m) => m.method === 'CASH')?.amount ?? 0)}</div>
                </div>
              </div>
            )}
          </DataState>
          <div className="card">
            <div className="card-head">
              <h2>{t('Low-stock alerts')}</h2>
              <Link to="/inventory">{t('Go to inventory')}</Link>
            </div>
            <DataState {...low} onRetry={low.reload} isEmpty={(d) => d.length === 0} empty={t('All products are above their low-stock level.')}>
              {(rows) => (
                <ul className="plain-list">
                  {rows.slice(0, 10).map((r) => (
                    <li key={r.productId}>
                      <span>{r.name}</span>
                      <span>
                        {t('{n} left', { n: r.stockQuantity })}{' '}
                        <StatusPill tone={r.stockQuantity <= 0 ? 'bad' : 'warn'}>{r.stockQuantity <= 0 ? t('Out') : t('Low')}</StatusPill>
                      </span>
                    </li>
                  ))}
                  {rows.length > 10 && <li className="muted">{t('and {n} more', { n: rows.length - 10 })}</li>}
                </ul>
              )}
            </DataState>
          </div>
        </>
      )}
      {!manager && (
        <div className="card">
          <p>{t('Use New sale to scan items and take payment. Sales shows the sales you have made.')}</p>
        </div>
      )}
    </div>
  );
}

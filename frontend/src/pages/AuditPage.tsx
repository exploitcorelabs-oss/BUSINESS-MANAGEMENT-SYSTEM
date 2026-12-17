import { useState } from 'react';
import { api } from '../api/client';
import type { AuditEntry, Page } from '../api/types';
import { useBusiness } from '../auth/AuthContext';
import { DataState, Pagination } from '../components/ui';
import { useT } from '../i18n/I18nProvider';
import { formatDateTime } from '../lib/format';
import { useAsync } from '../lib/useAsync';

const actions = [
  'SALE_COMPLETED', 'REFUND_ISSUED', 'PRODUCT_CREATED', 'PRODUCT_UPDATED', 'PRODUCT_ARCHIVED', 'PRODUCT_RESTORED',
  'STOCK_RECEIVED', 'STOCK_ADJUSTED', 'USER_CREATED', 'USER_UPDATED', 'USER_ROLE_CHANGED', 'USER_PASSWORD_RESET',
  'PASSWORD_CHANGED', 'BUSINESS_SETTINGS_UPDATED', 'BUSINESS_CREATED', 'CUSTOMER_CREATED', 'CUSTOMER_UPDATED',
];

// SALE_COMPLETED -> "Sale completed"; the English label is then translated with t().
const pretty = (a: string) => a.charAt(0) + a.slice(1).toLowerCase().replace(/_/g, ' ');

function detailsText(details?: string) {
  if (!details) return '';
  try {
    return JSON.stringify(JSON.parse(details), null, 0).replace(/[{}"]/g, '').replace(/,/g, ', ').replace(/:/g, ': ');
  } catch {
    return details;
  }
}

export default function AuditPage() {
  const business = useBusiness();
  const t = useT();
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const log = useAsync(() => api.get<Page<AuditEntry>>('/api/audit-logs', { action, from, to, page, size: 50 }), [action, from, to, page]);

  return (
    <div>
      <div className="page-head">
        <h1>{t('Audit log')}</h1>
        <span className="muted">{t('Entries cannot be edited or deleted.')}</span>
      </div>
      <div className="toolbar wrap">
        <select value={action} onChange={(e) => (setAction(e.target.value), setPage(0))}>
          <option value="">{t('All actions')}</option>
          {actions.map((a) => (
            <option key={a} value={a}>
              {t(pretty(a))}
            </option>
          ))}
        </select>
        <label className="inline">
          {t('From')} <input type="date" value={from} onChange={(e) => (setFrom(e.target.value), setPage(0))} />
        </label>
        <label className="inline">
          {t('To')} <input type="date" value={to} onChange={(e) => (setTo(e.target.value), setPage(0))} />
        </label>
      </div>
      <DataState {...log} onRetry={log.reload} isEmpty={(d) => d.content.length === 0} empty={t('No entries match.')}>
        {(data) => (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('When')}</th>
                    <th>{t('User')}</th>
                    <th>{t('Action')}</th>
                    <th>{t('Details')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.content.map((e) => (
                    <tr key={e.id}>
                      <td className="nowrap">{formatDateTime(e.createdAt, business.timezone)}</td>
                      <td>{e.userName ?? ''}</td>
                      <td className="nowrap">{t(pretty(e.action))}</td>
                      <td className="small details">{detailsText(e.details)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={data} onPage={setPage} />
          </>
        )}
      </DataState>
    </div>
  );
}

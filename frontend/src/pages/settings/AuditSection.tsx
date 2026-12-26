import { useState } from 'react';
import { api } from '../../api/client';
import type { AuditEntry, Page } from '../../api/types';
import { useBusiness } from '../../auth/AuthContext';
import { DataState, DataTable, Empty, Pagination } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDateTime, paymentLabels } from '../../lib/format';
import { detailLabels, roleLabels } from '../../lib/labels';
import { useAsync } from '../../lib/useAsync';

export const auditActions = [
  'SALE_COMPLETED', 'INVOICE_ISSUED', 'REFUND_ISSUED', 'QUOTE_CREATED', 'QUOTE_UPDATED', 'QUOTE_SENT', 'QUOTE_ACCEPTED', 'QUOTE_DECLINED', 'QUOTE_CONVERTED', 'QUOTE_CANCELLED',
  'ORDER_CREATED', 'ORDER_UPDATED', 'ORDER_CONFIRMED', 'ORDER_CONVERTED', 'ORDER_CANCELLED', 'SHIFT_OPENED', 'SHIFT_CLOSED', 'SHIFT_CASH_IN', 'SHIFT_CASH_OUT',
  'CUSTOMER_CREATED', 'CUSTOMER_UPDATED', 'CREDIT_PAYMENT_RECEIVED', 'OPENING_BALANCE', 'FOLLOW_UP_DONE',
  'PRODUCT_CREATED', 'PRODUCT_UPDATED', 'PRODUCT_ARCHIVED', 'PRODUCT_RESTORED', 'STOCK_RECEIVED', 'STOCK_ADJUSTED', 'TRANSFER_SENT', 'TRANSFER_RECEIVED', 'TRANSFER_CANCELLED',
  'SUPPLIER_CREATED', 'SUPPLIER_UPDATED', 'PURCHASE_ORDER_CREATED', 'PURCHASE_ORDER_RECEIVED', 'PURCHASE_ORDER_CANCELLED', 'BILL_RECORDED', 'BILL_VOIDED', 'SUPPLIER_PAID', 'GOODS_RETURNED',
  'EXPENSE_RECORDED', 'EXPENSE_VOIDED', 'ACCOUNT_CREATED', 'ACCOUNT_UPDATED', 'ACCOUNT_RECONCILED', 'JOURNAL_POSTED', 'JOURNAL_REVERSED',
  'EMPLOYEE_ADDED', 'EMPLOYEE_UPDATED', 'ATTENDANCE_RECORDED', 'LEAVE_APPROVED', 'LEAVE_REJECTED', 'PAYROLL_STARTED', 'PAYROLL_PAID', 'PAYROLL_DISCARDED',
  'BUSINESS_CREATED', 'BUSINESS_SETTINGS_UPDATED', 'LOGO_CHANGED', 'MODULES_CHANGED', 'BRANCH_CREATED', 'BRANCH_UPDATED', 'USER_CREATED', 'USER_UPDATED', 'USER_ROLE_CHANGED',
  'USER_PASSWORD_RESET', 'PASSWORD_CHANGED', 'ROLE_PERMISSIONS_CHANGED', 'TWO_FACTOR_ENABLED', 'TWO_FACTOR_DISABLED', 'TWO_FACTOR_RESET',
];

// SALE_COMPLETED -> "Sale completed"; the English label is then translated with t().
export const prettyAction = (a: string) => a.charAt(0) + a.slice(1).toLowerCase().replace(/_/g, ' ');

const valueLabels: Record<string, string> = { ...paymentLabels, ...roleLabels };

/** The recorded details as readable text: "Amount: 5000, Payment method: Cash". */
function detailText(value: unknown, t: (text: string) => string): string {
  if (value === null || value === undefined) return '–';
  if (typeof value === 'boolean') return value ? t('Yes') : t('No');
  if (Array.isArray(value)) return value.map((v) => detailText(v, t)).join(', ');
  if (typeof value === 'object') {
    return Object.entries(value)
      .map(([k, v]) => `${t(detailLabels.get(k) ?? k)}: ${k === 'category' ? t(String(v)) : detailText(v, t)}`)
      .join(', ');
  }
  const text = String(value);
  return text in valueLabels ? t(valueLabels[text]) : text;
}

function detailsText(details: string | undefined, t: (text: string) => string) {
  if (!details) return '';
  try {
    return detailText(JSON.parse(details), t);
  } catch {
    return details;
  }
}

export default function AuditSection() {
  const business = useBusiness();
  const t = useT();
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const log = useAsync(() => api.get<Page<AuditEntry>>('/api/audit-logs', { action, from, to, page, size: 50 }), [action, from, to, page]);
  return (
    <div>
      <div className="card-head">
        <h2>{t('Audit log')}</h2>
        <span className="muted">{t('Entries cannot be edited or deleted.')}</span>
      </div>
      <div className="toolbar">
        <select value={action} aria-label={t('Action')} onChange={(e) => (setAction(e.target.value), setPage(0))}>
          <option value="">{t('All actions')}</option>
          {auditActions.map((a) => (
            <option key={a} value={a}>
              {t(prettyAction(a))}
            </option>
          ))}
        </select>
        <span className="inline">
          <input type="date" aria-label={t('From')} value={from} max={to || undefined} onChange={(e) => (setFrom(e.target.value), setPage(0))} />
          <span className="muted">{t('to')}</span>
          <input type="date" aria-label={t('To')} value={to} min={from || undefined} onChange={(e) => (setTo(e.target.value), setPage(0))} />
        </span>
      </div>
      <DataState {...log} onRetry={log.reload} isEmpty={(d) => d.content.length === 0} empty={<Empty icon="shield">{t('No entries match.')}</Empty>}>
        {(data) => (
          <>
            <DataTable
              rows={data.content}
              rowKey={(e) => e.id}
              cols={[
                {
                  head: t('Action'),
                  main: true,
                  cell: (e) => (
                    <>
                      {t(prettyAction(e.action))}
                      <span className="sub details">{detailsText(e.details, t)}</span>
                    </>
                  ),
                },
                { head: t('User'), cell: (e) => e.userName, bare: true },
                { head: t('When'), cell: (e) => <span className="nowrap">{formatDateTime(e.createdAt, business.timezone)}</span>, bare: true },
              ]}
            />
            <Pagination page={data} onPage={setPage} />
          </>
        )}
      </DataState>
    </div>
  );
}

import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { CustomerStatement, LedgerType } from '../api/types';
import { useBusiness } from '../auth/AuthContext';
import { useT } from '../i18n/I18nProvider';
import { formatDateTime, money, paymentLabels } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import Icon from './Icon';
import { DataState, DataTable, Empty } from './ui';

const ledgerLabels: Record<LedgerType, string> = {
  CREDIT_SALE: 'Credit sale',
  PAYMENT: 'Payment received',
  REFUND: 'Refund to account',
  OPENING: 'Opening balance',
};

/** What a customer bought on credit and paid back, with the balance after each entry. */
export default function Statement({ customerId, version }: { customerId: number; version?: number }) {
  const t = useT();
  const business = useBusiness();
  const fmt = money(business);
  const st = useAsync(() => api.get<CustomerStatement>(`/api/customers/${customerId}/statement`), [customerId, version]);
  return (
    <DataState {...st} onRetry={st.reload}>
      {(d) => (
        <div className="print-sheet">
          <div className="print-only" style={{ marginBottom: '1rem' }}>
            <h1>{t('Account statement')}</h1>
            <p>
              {business.name} · {d.customerName} {d.phone}
            </p>
          </div>
          <div className="card-head">
            <span>
              {t('Balance')} <strong className={d.balance > 0 ? 'text-bad' : ''}>{fmt(d.balance)}</strong>{' '}
              <span className="muted">· {d.creditLimit != null ? t('credit limit {amount}', { amount: fmt(d.creditLimit) }) : t('not allowed credit')}</span>
            </span>
            <button className="btn btn-small no-print" onClick={() => window.print()}>
              <Icon name="print" size={15} /> {t('Print statement')}
            </button>
          </div>
          {d.entries.length === 0 ? (
            <Empty compact>{t('No credit activity yet.')}</Empty>
          ) : (
            <DataTable
              rows={d.entries}
              rowKey={(e) => e.id}
              cols={[
                {
                  head: t('What'),
                  main: true,
                  cell: (e) => (
                    <>
                      {t(ledgerLabels[e.type])} {e.saleId && e.receiptNumber && <Link to={`/sales/${e.saleId}`}>{e.receiptNumber}</Link>}
                      {(e.method || e.reference || e.note) && <span className="sub">{[e.method && t(paymentLabels[e.method]), e.reference, e.note].filter(Boolean).join(' · ')}</span>}
                    </>
                  ),
                },
                { head: t('Date'), cell: (e) => formatDateTime(e.createdAt, business.timezone), bare: true },
                { head: t('By'), cell: (e) => e.userName },
                { head: t('Amount'), cell: (e) => <span className={e.amount > 0 ? '' : 'text-ok'}>{fmt(e.amount)}</span>, num: true, side: true },
                { head: t('Balance'), cell: (e) => fmt(e.balanceAfter), num: true },
              ]}
            />
          )}
        </div>
      )}
    </DataState>
  );
}

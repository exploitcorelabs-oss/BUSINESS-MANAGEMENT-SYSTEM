import { useState } from 'react';
import { api } from '../../api/client';
import type { Debtor, DebtorsReport } from '../../api/types';
import { useBusiness } from '../../auth/AuthContext';
import ReceivePaymentModal from '../../components/ReceivePaymentModal';
import { DataState, DataTable, Empty, Figure, Figures, PageHead, StatusPill } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDate, formatDay, money } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';

export default function DebtorsPage() {
  const t = useT();
  const business = useBusiness();
  const fmt = money(business);
  const report = useAsync(() => api.get<DebtorsReport>('/api/customers/debtors'), []);
  const [paying, setPaying] = useState<Debtor | null>(null);
  const some = (n: number) => (n > 0 ? fmt(n) : '');
  return (
    <div>
      <PageHead title={t('Who owes money')} text={t('By how long ago the unpaid sales were made. Payments settle the oldest first.')} />
      <DataState {...report} onRetry={report.reload}>
        {(r) =>
          r.debtors.length === 0 ? (
            <Empty icon="check" title={t('Nobody owes you money.')} />
          ) : (
            <>
              <Figures>
                <Figure label={t('Owed to you')} value={fmt(r.totalOwed)} note={t('{n} customers', { n: r.debtors.length })} />
                <Figure label={t('0 to 30 days')} value={fmt(r.current)} />
                <Figure label={t('31 to 60 days')} value={fmt(r.days31to60)} />
                <Figure label={t('Over 60 days')} value={fmt(r.days61to90 + r.over90)} tone={r.days61to90 + r.over90 > 0 ? 'bad' : undefined} note={t('Over 90 days: {amount}', { amount: fmt(r.over90) })} />
              </Figures>
              <DataTable
                rows={r.debtors}
                rowKey={(d) => d.customerId}
                to={(d) => `/customers/${d.customerId}`}
                cols={[
                  {
                    head: t('Customer'),
                    main: true,
                    cell: (d) => (
                      <>
                        {d.name} {d.creditLimit != null && d.balance > d.creditLimit && <StatusPill tone="bad">{t('over limit')}</StatusPill>}
                        {d.phone && <span className="sub">{d.phone}</span>}
                      </>
                    ),
                  },
                  { head: t('0–30 days'), cell: (d) => some(d.current), num: true },
                  { head: '31–60', cell: (d) => some(d.days31to60), num: true },
                  { head: '61–90', cell: (d) => some(d.days61to90), num: true },
                  { head: '90+', cell: (d) => d.over90 > 0 && <span className="text-bad">{fmt(d.over90)}</span>, num: true },
                  { head: t('Oldest unpaid'), cell: (d) => formatDate(d.oldestUnpaidDate) },
                  { head: t('Last payment'), cell: (d) => (d.lastPaymentAt ? formatDay(d.lastPaymentAt, business.timezone) : <span className="muted">{t('never')}</span>) },
                  { head: t('Owes'), cell: (d) => fmt(d.balance), num: true, side: true },
                  { head: '', actions: true, cell: (d) => <button className="btn btn-small" onClick={() => setPaying(d)}>{t('Take payment')}</button> },
                ]}
              />
            </>
          )
        }
      </DataState>
      {paying && (
        <ReceivePaymentModal
          customerId={paying.customerId}
          name={paying.name}
          owed={paying.balance}
          onClose={() => setPaying(null)}
          onDone={() => {
            setPaying(null);
            report.reload();
          }}
        />
      )}
    </div>
  );
}

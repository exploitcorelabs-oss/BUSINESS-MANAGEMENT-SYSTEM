import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { api, saveFile } from '../../api/client';
import { useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import { PeriodPicker, usePeriod, type Period } from '../../components/Period';
import { DataState, DataTable, Empty, Figure, Figures, PageHead } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import type { Account } from '../../lib/accounts';
import { toCsv } from '../../lib/csv';
import { formatDate, money } from '../../lib/format';
import { sourceLabels } from '../../lib/labels';
import { useAsync } from '../../lib/useAsync';
import { memoText } from '../../lib/serverText';

interface Ledger {
  account: Account;
  opening: number;
  closing: number;
  lines: { id: number; entryNumber: string; entryDate: string; sourceType: string; memo: string; debit: number; credit: number; reconciled: boolean; balance: number }[];
}

export default function LedgerPage() {
  const { id } = useParams();
  const t = useT();
  const fmt = money(useBusiness());
  const [params] = useSearchParams();
  const [initial] = usePeriod('month');
  const from = params.get('from');
  const to = params.get('to');
  const [period, setPeriod] = useState<Period>(from && to ? { key: 'custom', from, to } : initial);
  const data = useAsync(() => api.get<Ledger>(`/api/accounting/ledger/${id}`, { from: period.from, to: period.to }), [id, period]);
  return (
    <div>
      <PageHead crumbs={[['/accounting/accounts', t('Chart of accounts')]]} title={data.data ? `${data.data.account.code} ${t(data.data.account.name)}` : t('Account')}>
        <button
          className="btn"
          disabled={!data.data}
          onClick={() =>
            data.data &&
            saveFile(
              new Blob([toCsv([[t('Date'), t('Entry'), t('What'), t('Description'), t('Debit'), t('Credit'), t('Balance')], ...data.data.lines.map((l) => [l.entryDate, l.entryNumber, t(sourceLabels[l.sourceType] ?? l.sourceType), memoText(t, l), l.debit, l.credit, l.balance])])], { type: 'text/csv' }),
              `ledger-${data.data.account.code}-${period.from}-${period.to}.csv`,
            )
          }
        >
          <Icon name="download" size={16} /> CSV
        </button>
        <button className="btn" onClick={() => window.print()}>
          <Icon name="print" size={16} /> {t('Print')}
        </button>
      </PageHead>
      <div className="toolbar">
        <PeriodPicker value={period} onChange={setPeriod} keys={['month', 'quarter', 'year', 'custom']} />
      </div>
      <DataState {...data} onRetry={data.reload}>
        {(d) => (
          <>
            <Figures>
              <Figure label={t('Balance at the start')} value={fmt(d.opening)} />
              <Figure label={t('Change')} value={fmt(d.closing - d.opening)} />
              <Figure label={t('Balance at the end')} value={fmt(d.closing)} />
            </Figures>
            {d.lines.length === 0 ? (
              <Empty icon="book" title={t('No entries in this period')} />
            ) : (
              <DataTable
                rows={d.lines}
                rowKey={(l) => l.id}
                cols={[
                  { head: t('Date'), cell: (l) => formatDate(l.entryDate), bare: true },
                  { head: t('Entry'), cell: (l) => <span className="mono">{l.entryNumber}</span> },
                  {
                    head: t('What'),
                    main: true,
                    cell: (l) => (
                      <>
                        {t(sourceLabels[l.sourceType] ?? l.sourceType)}
                        <span className="sub">{memoText(t, l)}</span>
                      </>
                    ),
                  },
                  { head: t('Debit'), cell: (l) => (l.debit ? fmt(l.debit) : ''), num: true },
                  { head: t('Credit'), cell: (l) => (l.credit ? fmt(l.credit) : ''), num: true },
                  { head: t('Balance'), cell: (l) => fmt(l.balance), num: true, side: true },
                ]}
              />
            )}
          </>
        )}
      </DataState>
    </div>
  );
}

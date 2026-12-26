import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { useBusiness } from '../../auth/AuthContext';
import { Alert, DataState, DataTable, Empty, ErrorBanner, Field, PageHead, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDate, money, todayIn } from '../../lib/format';
import { sourceLabels } from '../../lib/labels';
import { fromCents, toCents } from '../../lib/money';
import { useAsync } from '../../lib/useAsync';
import { memoText } from '../../lib/serverText';

interface Reconcile {
  reconciledBalance: number;
  lines: { id: number; entryNumber: string; entryDate: string; sourceType: string; memo: string; amount: number }[];
  history: { id: number; statementDate: string; statementBalance: number; lineCount: number; userName: string }[];
}

/** Ticks off what appears on the bank or mobile money statement until both balances agree. */
export default function ReconcilePage() {
  const t = useT();
  const toast = useToast();
  const business = useBusiness();
  const fmt = money(business);
  const accounts = useAsync(() => api.get<{ id: number; name: string; systemKey?: string }[]>('/api/accounting/money-accounts'), []);
  const [chosen, setChosen] = useState<number | null>(null);
  const accountId = chosen ?? accounts.data?.find((a) => a.systemKey === 'BANK')?.id ?? null;
  const data = useAsync(() => (accountId ? api.get<Reconcile>(`/api/accounting/reconcile/${accountId}`) : Promise.resolve(null)), [accountId]);
  const [ticked, setTicked] = useState<number[]>([]);
  const [balance, setBalance] = useState('');
  const [date, setDate] = useState(todayIn(business.timezone));
  const save = useSave();
  useEffect(() => setTicked([]), [accountId]);

  return (
    <div>
      <PageHead title={t('Bank reconciliation')} text={t('Compare your books with the statement from the bank or mobile money company.')} />
      <div className="toolbar">
        <label className="inline">
          {t('Account')}
          <select value={accountId ?? ''} onChange={(e) => setChosen(Number(e.target.value))}>
            {(accounts.data ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {t(a.name)}
              </option>
            ))}
          </select>
        </label>
        {(data.data?.lines.length ?? 0) > 0 && (
          <label className="check">
            <input type="checkbox" checked={ticked.length === data.data!.lines.length} onChange={(e) => setTicked(e.target.checked ? data.data!.lines.map((l) => l.id) : [])} /> {t('Tick everything')}
          </label>
        )}
      </div>
      <DataState {...data} onRetry={data.reload} isEmpty={(d) => !d}>
        {(d) => {
          const matched = toCents(d!.reconciledBalance) + d!.lines.filter((l) => ticked.includes(l.id)).reduce((s, l) => s + toCents(l.amount), 0);
          const gap = balance === '' ? null : toCents(balance) - matched;
          return (
            <div className="split">
              <div>
                {d!.lines.length === 0 ? (
                  <Empty icon="check" title={t('Everything is matched')}>
                    {t('New payments show up here as they are recorded.')}
                  </Empty>
                ) : (
                  <DataTable
                    rows={d!.lines}
                    rowKey={(l) => l.id}
                    cols={[
                      {
                        head: t('On the statement'),
                        main: true,
                        cell: (l) => (
                          <label className="check">
                            <input type="checkbox" checked={ticked.includes(l.id)} onChange={(e) => setTicked(e.target.checked ? [...ticked, l.id] : ticked.filter((x) => x !== l.id))} />
                            <span>
                              {t(sourceLabels[l.sourceType] ?? l.sourceType)}
                              <span className="sub">{memoText(t, l)}</span>
                            </span>
                          </label>
                        ),
                      },
                      { head: t('Date'), cell: (l) => formatDate(l.entryDate), bare: true },
                      { head: t('Entry'), cell: (l) => <span className="mono">{l.entryNumber}</span> },
                      { head: t('Amount'), cell: (l) => <span className={l.amount < 0 ? 'text-bad' : ''}>{fmt(l.amount)}</span>, num: true, side: true },
                    ]}
                  />
                )}
              </div>
              <aside className="stack" style={{ alignContent: 'start' }}>
                <form
                  className="card"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void save.run(async () => {
                      await api.post(`/api/accounting/reconcile/${accountId}`, { statementDate: date, statementBalance: balance, lineIds: ticked });
                      setTicked([]);
                      setBalance('');
                      toast(t('Account reconciled'));
                      data.reload();
                    });
                  }}
                >
                  <h2>{t('Statement')}</h2>
                  <ErrorBanner message={save.message} />
                  <Field label={t('Statement date')}>
                    <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
                  </Field>
                  <Field label={t('Balance on the statement')}>
                    <input type="number" step="0.01" value={balance} onChange={(e) => setBalance(e.target.value)} required />
                  </Field>
                  <dl className="totals">
                    <div>
                      <dt>{t('Matched before')}</dt>
                      <dd>{fmt(d!.reconciledBalance)}</dd>
                    </div>
                    <div>
                      <dt>{t('Matched now')}</dt>
                      <dd>{fmt(fromCents(matched))}</dd>
                    </div>
                  </dl>
                  {gap !== null && <Alert tone={gap === 0 ? 'ok' : 'warn'}>{gap === 0 ? t('Both sides agree.') : t('{amount} still to explain. Look for missing bank charges or payments.', { amount: fmt(fromCents(Math.abs(gap))) })}</Alert>}
                  <button className="btn btn-primary btn-block" disabled={save.busy || gap !== 0 || ticked.length === 0}>
                    {t('Finish reconciliation')}
                  </button>
                </form>
                {d!.history.length > 0 && (
                  <section className="card">
                    <h2>{t('Earlier')}</h2>
                    <ul className="plain-list">
                      {d!.history.map((h) => (
                        <li key={h.id}>
                          <span>
                            {formatDate(h.statementDate)}
                            <span className="muted small" style={{ display: 'block' }}>
                              {t('{n} entries', { n: h.lineCount })} · {h.userName}
                            </span>
                          </span>
                          <span>{fmt(h.statementBalance)}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </aside>
            </div>
          );
        }}
      </DataState>
    </div>
  );
}

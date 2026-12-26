import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import type { Page } from '../../api/types';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import { PeriodPicker, usePeriod } from '../../components/Period';
import { ConfirmModal, DataState, Empty, ErrorBanner, Field, FormModal, Modal, PageHead, Pagination, SearchBox, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { canPostTo, type Account } from '../../lib/accounts';
import { formatDate, money, todayIn } from '../../lib/format';
import { manualSources, optionsOf, sourceLabels } from '../../lib/labels';
import { fromCents, toCents } from '../../lib/money';
import { useAsync, useDebounced } from '../../lib/useAsync';
import { memoText } from '../../lib/serverText';

interface Entry {
  id: number;
  entryNumber: string;
  entryDate: string;
  sourceType: string;
  memo: string;
  userName?: string;
  branchName?: string;
  lines: { accountId: number; code: string; name: string; debit: number; credit: number }[];
}

export default function JournalPage() {
  const t = useT();
  const toast = useToast();
  const { branches } = useAuth();
  const business = useBusiness();
  const fmt = money(business);
  const [period, setPeriod] = usePeriod('month');
  const [source, setSource] = useState('');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [page, setPage] = useState(0);
  const [dialog, setDialog] = useState<'move' | 'in' | 'manual' | null>(null);
  const [reversing, setReversing] = useState<Entry | null>(null);
  const list = useAsync(() => api.get<Page<Entry>>('/api/accounting/journal', { from: period.from, to: period.to, source, q: dq, page, size: 25 }), [period, source, dq, page]);
  const accounts = useAsync(() => api.get<Account[]>('/api/accounting/accounts'), []);
  const open = (accounts.data ?? []).filter(canPostTo);
  const options = (list: Account[]): [string, string][] => list.map((a) => [String(a.id), `${a.code} ${t(a.name)}`]);
  const done = (message: string) => {
    setDialog(null);
    setReversing(null);
    toast(message);
    list.reload();
  };
  const today = todayIn(business.timezone);

  return (
    <div>
      <PageHead title={t('Journal')} text={t('Every entry in the books, in order. Entries are never changed; a mistake is put right with a reversal.')}>
        <button className="btn" onClick={() => setDialog('move')}>
          {t('Move money')}
        </button>
        <button className="btn" onClick={() => setDialog('in')}>
          {t('Money in or out')}
        </button>
        <button className="btn btn-primary" onClick={() => setDialog('manual')}>
          <Icon name="plus" size={16} /> {t('New entry')}
        </button>
      </PageHead>
      <div className="toolbar">
        <SearchBox value={q} onChange={(v) => (setQ(v), setPage(0))} placeholder={t('Search description or number')} />
        <PeriodPicker value={period} onChange={(p) => (setPeriod(p), setPage(0))} keys={['today', 'month', 'quarter', 'custom']} />
        <select value={source} aria-label={t('Kind')} onChange={(e) => (setSource(e.target.value), setPage(0))}>
          <option value="">{t('Every kind')}</option>
          {optionsOf(sourceLabels, t).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.content.length === 0} empty={<Empty icon="book" title={t('No entries in this period')} />}>
        {(d) => (
          <>
            <div className="card flush journal">
              {d.content.map((e) => (
                <article key={e.id}>
                  <header>
                    <span>
                      <span className="mono">{e.entryNumber}</span> <strong>{t(sourceLabels[e.sourceType] ?? e.sourceType)}</strong> <span className="muted">{memoText(t, e)}</span>
                    </span>
                    <span className="muted small">
                      {[formatDate(e.entryDate), branches.length > 1 && e.branchName, e.userName].filter(Boolean).join(' · ')}{' '}
                      {manualSources.includes(e.sourceType) && (
                        <button className="btn btn-small btn-ghost" onClick={() => setReversing(e)}>
                          {t('Reverse')}
                        </button>
                      )}
                    </span>
                  </header>
                  <table>
                    <tbody>
                      {[...e.lines].sort((a, b) => Number(a.credit > 0) - Number(b.credit > 0)).map((l, i) => (
                        <tr key={i}>
                          <td className={l.credit ? 'credit' : ''}>
                            <Link to={`/accounting/accounts/${l.accountId}`}>{t(l.name)}</Link>
                          </td>
                          <td className="num">{l.debit ? fmt(l.debit) : ''}</td>
                          <td className="num">{l.credit ? fmt(l.credit) : ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </article>
              ))}
            </div>
            <Pagination page={d} onPage={setPage} />
          </>
        )}
      </DataState>
      {dialog === 'move' && (
        <FormModal
          title={t('Move money between accounts')}
          intro={t('For example cash taken to the bank, or mobile money withdrawn.')}
          initial={{ date: today, memo: t('Cash banked') }}
          fields={[
            { name: 'from', label: t('From'), type: 'select', options: options(open.filter((a) => a.isMoney)), required: true, half: true },
            { name: 'to', label: t('To'), type: 'select', options: options(open.filter((a) => a.isMoney)).reverse(), required: true, half: true },
            { name: 'amount', label: t('Amount'), type: 'money', min: '0.01', required: true, half: true },
            { name: 'date', label: t('Date'), type: 'date', required: true, half: true },
            { name: 'memo', label: t('Description'), required: true, maxLength: 500 },
          ]}
          onClose={() => setDialog(null)}
          onSubmit={async (v) => {
            if (v.from === v.to) throw new Error(t('Choose two different accounts.'));
            await api.post('/api/accounting/journal', { date: v.date, memo: v.memo, kind: 'TRANSFER', lines: [{ accountId: Number(v.to), debit: v.amount }, { accountId: Number(v.from), credit: v.amount }] });
            done(t('Money moved'));
          }}
        />
      )}
      {dialog === 'in' && (
        <FormModal
          title={t('Money in or out')}
          intro={t('For money that is not a sale, purchase or expense: the owner adding or taking money, a loan, interest or a grant.')}
          initial={{ date: today }}
          fields={[
            { name: 'way', label: t('Direction'), type: 'select', half: true, options: [['in', t('Money came in')], ['out', t('Money went out')]] },
            { name: 'account', label: t('Which account'), type: 'select', half: true, required: true, options: options(open.filter((a) => a.isMoney)) },
            { name: 'other', label: t('What for'), type: 'select', required: true, options: options(open.filter((a) => !a.isMoney && (['EQUITY', 'LIABILITY'].includes(a.type) || a.systemKey === 'OTHER_INCOME' || (a.type === 'INCOME' && !a.systemKey)))) },
            { name: 'amount', label: t('Amount'), type: 'money', min: '0.01', required: true, half: true },
            { name: 'date', label: t('Date'), type: 'date', required: true, half: true },
            { name: 'memo', label: t('Description'), required: true, maxLength: 500 },
          ]}
          onClose={() => setDialog(null)}
          onSubmit={async (v) => {
            const [debit, credit] = v.way === 'in' ? [v.account, v.other] : [v.other, v.account];
            await api.post('/api/accounting/journal', { date: v.date, memo: v.memo, kind: 'INCOME', lines: [{ accountId: Number(debit), debit: v.amount }, { accountId: Number(credit), credit: v.amount }] });
            done(t('Entry saved'));
          }}
        />
      )}
      {dialog === 'manual' && <ManualEntry accounts={open} today={today} onClose={() => setDialog(null)} onDone={() => done(t('Entry saved'))} />}
      {reversing && (
        <ConfirmModal
          title={t('Reverse {number}?', { number: reversing.entryNumber })}
          text={t('Adds an opposite entry on the same date. Both stay in the journal.')}
          confirmLabel={t('Reverse')}
          onClose={() => setReversing(null)}
          onConfirm={async () => {
            await api.post(`/api/accounting/journal/${reversing.id}/reverse`);
            done(t('Entry reversed'));
          }}
        />
      )}
    </div>
  );
}

const blank = { accountId: '', debit: '', credit: '' };

function ManualEntry({ accounts, today, onClose, onDone }: { accounts: Account[]; today: string; onClose: () => void; onDone: () => void }) {
  const t = useT();
  const fmt = money(useBusiness());
  const [date, setDate] = useState(today);
  const [memo, setMemo] = useState('');
  const [opening, setOpening] = useState(false);
  const [rows, setRows] = useState([blank, blank]);
  const save = useSave();
  const edit = (i: number, patch: Partial<typeof blank>) => setRows(rows.map((r, j) => (i === j ? { ...r, ...patch } : r)));
  const debit = rows.reduce((s, r) => s + toCents(r.debit || 0), 0);
  const credit = rows.reduce((s, r) => s + toCents(r.credit || 0), 0);
  return (
    <Modal title={t('New entry')} onClose={onClose} wide>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save.run(async () => {
            await api.post('/api/accounting/journal', {
              date,
              memo,
              kind: opening ? 'OPENING' : 'MANUAL',
              lines: rows.filter((r) => r.accountId).map((r) => ({ accountId: Number(r.accountId), debit: r.debit || null, credit: r.credit || null })),
            });
            onDone();
          });
        }}
      >
        <ErrorBanner message={save.message} />
        <div className="grid-2">
          <Field label={t('Date')}>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
          <Field label={t('Description')}>
            <input value={memo} onChange={(e) => setMemo(e.target.value)} required maxLength={500} />
          </Field>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('Account')}</th>
                <th className="num">{t('Debit')}</th>
                <th className="num">{t('Credit')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td>
                    <select value={r.accountId} onChange={(e) => edit(i, { accountId: e.target.value })} aria-label={t('Account')}>
                      <option value="">{t('Choose an account')}</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.code} {t(a.name)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="num">
                    <input className="disc-input" type="number" min={0} step="0.01" value={r.debit} onChange={(e) => edit(i, { debit: e.target.value, credit: '' })} aria-label={t('Debit')} />
                  </td>
                  <td className="num">
                    <input className="disc-input" type="number" min={0} step="0.01" value={r.credit} onChange={(e) => edit(i, { credit: e.target.value, debit: '' })} aria-label={t('Credit')} />
                  </td>
                  <td>
                    <button type="button" className="icon-btn" disabled={rows.length <= 2} onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={t('Remove')}>
                      <Icon name="trash" size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>{debit === credit ? t('Total') : <span className="text-bad">{t('{amount} apart', { amount: fmt(fromCents(Math.abs(debit - credit))) })}</span>}</td>
                <td className="num">{fmt(fromCents(debit))}</td>
                <td className="num">{fmt(fromCents(credit))}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
        <div>
          <button type="button" className="btn btn-small" onClick={() => setRows([...rows, blank])}>
            <Icon name="plus" size={15} /> {t('Add a line')}
          </button>
        </div>
        <label className="check">
          <input type="checkbox" checked={opening} onChange={(e) => setOpening(e.target.checked)} /> {t('These are balances from before you used BMS')}
        </label>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn btn-primary" disabled={save.busy || debit !== credit || debit === 0}>
            {save.busy ? t('Saving…') : t('Save entry')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

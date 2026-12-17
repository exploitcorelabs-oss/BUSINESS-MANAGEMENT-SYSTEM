import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api/client';
import type { Page, Shift } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import { DataState, ErrorBanner, Field, Modal, Pagination, Spinner, StatusPill } from '../components/ui';
import { formatDateTime, money } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { useT } from '../i18n/I18nProvider';

export default function ShiftPage() {
  const t = useT();
  const { can } = useAuth();
  const current = useAsync(() => api.get<Shift | undefined>('/api/shifts/current'), []);
  const [page, setPage] = useState(0);
  const history = useAsync(() => api.get<Page<Shift>>('/api/shifts', { page, size: 20 }), [page]);
  const [viewing, setViewing] = useState<Shift | null>(null);
  const reloadAll = () => {
    current.reload();
    history.reload();
  };

  return (
    <div>
      <div className="page-head">
        <h1>{t('Cash drawer')}</h1>
      </div>
      {current.loading && current.data === null ? (
        <Spinner />
      ) : current.error ? (
        <ErrorBanner message={current.error} onRetry={current.reload} />
      ) : current.data ? (
        <OpenShift shift={current.data} onChange={reloadAll} />
      ) : (
        <OpenShiftForm onOpened={reloadAll} />
      )}

      <div className="card">
        <div className="card-head">
          <h2>{can('OWNER', 'MANAGER') ? t('All shifts') : t('My shifts')}</h2>
        </div>
        <ShiftTable data={history} onPage={setPage} onView={setViewing} />
      </div>
      {viewing && (
        <Modal title={t('Shift of {name}', { name: viewing.userName })} onClose={() => setViewing(null)} wide>
          <ShiftSummary shift={viewing} />
          {viewing.status === 'OPEN' && can('OWNER', 'MANAGER') && (
            <CloseShiftForm
              shift={viewing}
              onClosed={() => {
                setViewing(null);
                reloadAll();
              }}
            />
          )}
        </Modal>
      )}
    </div>
  );
}

function OpenShiftForm({ onOpened }: { onOpened: () => void }) {
  const t = useT();
  const [float, setFloat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/shifts/open', { openingFloat: float || '0' });
      onOpened();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="card form narrow" onSubmit={submit}>
      <h2>{t('Open your shift')}</h2>
      <p className="muted">{t('Count the cash in the drawer before you start selling. At the end, count it again and the system shows any shortage or extra.')}</p>
      <ErrorBanner message={error} />
      <Field label={t('Cash in the drawer now (float)')}>
        <input type="number" min="0" step="0.01" inputMode="decimal" value={float} onChange={(e) => setFloat(e.target.value)} placeholder="0.00" autoFocus />
      </Field>
      <button className="btn btn-primary" disabled={busy}>
        {busy ? t('Opening…') : t('Open shift')}
      </button>
    </form>
  );
}

function OpenShift({ shift, onChange }: { shift: Shift; onChange: () => void }) {
  const t = useT();
  const [moving, setMoving] = useState<'PAY_IN' | 'PAY_OUT' | null>(null);
  return (
    <div className="card">
      <div className="card-head">
        <h2>
          {t('Your shift')} <StatusPill tone="ok">{t('Open')}</StatusPill>
        </h2>
        <div className="row-actions">
          <button className="btn btn-small" onClick={() => setMoving('PAY_IN')}>
            {t('Cash in')}
          </button>
          <button className="btn btn-small" onClick={() => setMoving('PAY_OUT')}>
            {t('Cash out')}
          </button>
          <button className="btn btn-small" onClick={onChange}>
            {t('Refresh')}
          </button>
        </div>
      </div>
      <ShiftSummary shift={shift} />
      <CloseShiftForm shift={shift} onClosed={onChange} />
      {moving && (
        <MovementModal
          type={moving}
          onClose={() => setMoving(null)}
          onDone={() => {
            setMoving(null);
            onChange();
          }}
        />
      )}
    </div>
  );
}

export function ShiftSummary({ shift }: { shift: Shift }) {
  const business = useBusiness();
  const fmt = money(business);
  const t = useT();
  const tk = shift.takings;
  const varianceTone = shift.variance === undefined || shift.variance === null ? 'muted' : shift.variance === 0 ? 'ok' : shift.variance > 0 ? 'warn' : 'bad';
  return (
    <div className="shift-summary">
      <p className="muted small">
        {t('Opened {when}', { when: formatDateTime(shift.openedAt, business.timezone) })}
        {shift.closedAt && <> · {t('closed {when}', { when: formatDateTime(shift.closedAt, business.timezone) })}</>}
        {shift.closedByName && shift.closedByName !== shift.userName && <> {t('by {name}', { name: shift.closedByName })}</>} ·{' '}
        {t('{n} sales', { n: tk.salesCount })}
      </p>
      <div className="grid-2">
        <dl className="totals">
          <dt>{t('Opening float')}</dt>
          <dd>{fmt(shift.openingFloat)}</dd>
          <dt>{t('Cash sales')}</dt>
          <dd>+{fmt(tk.cashSales)}</dd>
          <dt>{t('Debt repayments in cash')}</dt>
          <dd>+{fmt(tk.cashDebtRepayments)}</dd>
          <dt>{t('Cash in')}</dt>
          <dd>+{fmt(tk.payIns)}</dd>
          <dt>{t('Cash refunds')}</dt>
          <dd>−{fmt(tk.cashRefunds)}</dd>
          <dt>{t('Cash out')}</dt>
          <dd>−{fmt(tk.payOuts)}</dd>
          <dt className="grand">{t('Expected in drawer')}</dt>
          <dd className="grand">{fmt(shift.expectedCash)}</dd>
          {shift.countedCash !== undefined && shift.countedCash !== null && (
            <>
              <dt>{t('Counted')}</dt>
              <dd>{fmt(shift.countedCash)}</dd>
              <dt>{t('Difference')}</dt>
              <dd>
                <StatusPill tone={varianceTone}>
                  {shift.variance === 0
                    ? t('Balanced')
                    : (shift.variance ?? 0) > 0
                      ? t('{amount} extra', { amount: fmt(shift.variance) })
                      : t('{amount} short', { amount: fmt(Math.abs(shift.variance ?? 0)) })}
                </StatusPill>
              </dd>
            </>
          )}
        </dl>
        <dl className="totals">
          <dt>{t('Card')}</dt>
          <dd>{fmt(tk.cardSales)}</dd>
          <dt>{t('Mobile money')}</dt>
          <dd>{fmt(tk.mobileMoneySales)}</dd>
          <dt>{t('Sold on credit')}</dt>
          <dd>{fmt(tk.creditSales)}</dd>
          <dt className="grand">{t('All takings')}</dt>
          <dd className="grand">{fmt(tk.cashSales + tk.cardSales + tk.mobileMoneySales + tk.creditSales)}</dd>
        </dl>
      </div>
      {shift.movements.length > 0 && (
        <table className="table">
          <thead>
            <tr>
              <th>{t('Time')}</th>
              <th>{t('Type')}</th>
              <th>{t('Reason')}</th>
              <th className="num">{t('Amount')}</th>
            </tr>
          </thead>
          <tbody>
            {shift.movements.map((m) => (
              <tr key={m.id}>
                <td>{formatDateTime(m.createdAt, business.timezone)}</td>
                <td>{m.type === 'PAY_IN' ? t('Cash in') : t('Cash out')}</td>
                <td>{m.reason}</td>
                <td className="num">{fmt(m.type === 'PAY_IN' ? m.amount : -m.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {shift.closingNote && <p className="muted">{t('Note: {note}', { note: shift.closingNote })}</p>}
    </div>
  );
}

function CloseShiftForm({ shift, onClosed }: { shift: Shift; onClosed: () => void }) {
  const t = useT();
  const business = useBusiness();
  const fmt = money(business);
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const diff = counted === '' ? null : Math.round((Number(counted) - shift.expectedCash) * 100) / 100;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/shifts/${shift.id}/close`, { countedCash: counted, note: note || null });
      onClosed();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="form close-shift" onSubmit={submit}>
      <h3>{t('Close shift')}</h3>
      <ErrorBanner message={error} />
      <div className="grid-2">
        <Field label={t('Cash counted in the drawer')}>
          <input type="number" min="0" step="0.01" inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} required />
        </Field>
        <Field label={t('Note (optional)')} hint={diff !== null && diff !== 0 ? t('Explain the difference if you can') : undefined}>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </Field>
      </div>
      {diff !== null && !Number.isNaN(diff) && (
        <div className={'alert ' + (diff === 0 ? 'alert-ok' : 'alert-warn')}>
          {diff === 0
            ? t('The drawer balances.')
            : diff > 0
              ? t('{amount} more than expected.', { amount: fmt(diff) })
              : t('{amount} less than expected.', { amount: fmt(-diff) })}
        </div>
      )}
      <button className="btn btn-primary" disabled={busy || counted === ''}>
        {busy ? t('Closing…') : t('Close shift')}
      </button>
    </form>
  );
}

function MovementModal({ type, onClose, onDone }: { type: 'PAY_IN' | 'PAY_OUT'; onClose: () => void; onDone: () => void }) {
  const t = useT();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal title={type === 'PAY_IN' ? t('Put cash into the drawer') : t('Take cash out of the drawer')} onClose={onClose}>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await api.post('/api/shifts/current/movements', { type, amount, reason });
            onDone();
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <ErrorBanner message={error} />
        <Field label={t('Amount')}>
          <input type="number" min="0.01" step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required autoFocus />
        </Field>
        <Field label={t('Reason (required)')} hint={type === 'PAY_OUT' ? t('For example: paid for milk, banked at noon') : t('For example: extra change from the safe')}>
          <input value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={300} />
        </Field>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn btn-primary" disabled={busy}>
            {t('Save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ShiftTable({
  data,
  onPage,
  onView,
}: {
  data: { data: Page<Shift> | null; loading: boolean; error: string | null; reload: () => void };
  onPage: (p: number) => void;
  onView: (s: Shift) => void;
}) {
  const t = useT();
  const business = useBusiness();
  const fmt = money(business);
  return (
    <DataState {...data} onRetry={data.reload} isEmpty={(d) => d.content.length === 0} empty={t('No shifts yet.')}>
      {(page) => (
        <>
          <table className="table">
            <thead>
              <tr>
                <th>{t('Staff')}</th>
                <th>{t('Opened')}</th>
                <th>{t('Closed')}</th>
                <th className="num">{t('Expected')}</th>
                <th className="num">{t('Counted')}</th>
                <th className="num">{t('Difference')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {page.content.map((s) => (
                <tr key={s.id}>
                  <td>{s.userName}</td>
                  <td>{formatDateTime(s.openedAt, business.timezone)}</td>
                  <td>{s.closedAt ? formatDateTime(s.closedAt, business.timezone) : <StatusPill tone="ok">{t('Open')}</StatusPill>}</td>
                  <td className="num">{fmt(s.expectedCash)}</td>
                  <td className="num">{s.countedCash != null ? fmt(s.countedCash) : ''}</td>
                  <td className={'num ' + ((s.variance ?? 0) < 0 ? 'text-bad' : '')}>{s.variance != null ? fmt(s.variance) : ''}</td>
                  <td className="row-actions">
                    <button className="btn btn-small" onClick={() => onView(s)}>
                      {t('Details')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination page={page} onPage={onPage} />
        </>
      )}
    </DataState>
  );
}

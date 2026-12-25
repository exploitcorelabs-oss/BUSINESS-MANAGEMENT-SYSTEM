import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { SaleStatus } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import Icon from '../components/Icon';
import { DataState, DataTable, Empty, ErrorBanner, Figure, Figures, FormModal, PageHead, StatusPill, useSave, useToast } from '../components/ui';
import { useT } from '../i18n/I18nProvider';
import { formatDate, formatDateTime, formatMonth, formatTime, money, statusLabels, todayIn } from '../lib/format';
import { attendanceStatuses, leaveStatuses, leaveTypes, optionsOf, toneOf } from '../lib/labels';
import { useAsync } from '../lib/useAsync';

interface Work {
  linked: boolean;
  employee?: { fullName: string; jobTitle?: string; leaveDays: number };
  today?: { status: string; clockIn?: string; clockOut?: string };
  leave?: { id: number; type: string; fromDate: string; toDate: string; days: number; reason?: string; status: string }[];
  leaveTaken?: number;
  payslips?: { period: string; base: number; allowances: number; deductions: number; net: number }[];
}
interface Day {
  sales: number;
  total: number;
  recent: { id: number; receiptNumber: string; total: number; status: SaleStatus; createdAt: string; customerName?: string }[];
}

/** Everyone's own page: their sales today, their hours, leave and payslips. */
export default function MyDayPage() {
  const { user, has, uses } = useAuth();
  const business = useBusiness();
  const t = useT();
  const fmt = money(business);
  const toast = useToast();
  const staff = uses('HR');
  const sells = has('SALES_CREATE', 'SALES_DOCUMENTS');
  const day = useAsync(() => api.get<Day>('/api/my/day'), []);
  const work = useAsync(() => (staff ? api.get<Work>('/api/my/work') : Promise.resolve({ linked: false } as Work)), [staff]);
  const [asking, setAsking] = useState(false);
  const save = useSave();
  const clock = (path: string, message: string) =>
    save.run(async () => {
      work.setData(await api.post<Work>('/api/my/' + path));
      toast(message);
    });
  const w = work.data;

  return (
    <div>
      <PageHead title={t('Hello, {name}', { name: user!.fullName.split(' ')[0] })} text={formatDate(todayIn(business.timezone))}>
        {has('SALES_CREATE') && uses('POS') && (
          <Link className="btn btn-primary" to="/checkout">
            <Icon name="register" size={16} /> {t('New sale')}
          </Link>
        )}
      </PageHead>
      <ErrorBanner message={save.message} />
      {staff && w?.linked && (
        <section className="card" style={{ marginBottom: '1rem' }}>
          <div className="card-head" style={{ marginBottom: 0 }}>
            <div>
              <h2>{t('Hours today')}</h2>
              <p className="muted">
                {!w.today?.clockIn
                  ? t('You have not clocked in yet.')
                  : w.today.clockOut
                    ? t('Clocked in {in}, out {out}.', { in: formatTime(w.today.clockIn, business.timezone), out: formatTime(w.today.clockOut, business.timezone) })
                    : t('Clocked in at {in}.', { in: formatTime(w.today.clockIn, business.timezone) })}
              </p>
            </div>
            {!w.today?.clockIn ? (
              <button className="btn btn-primary" disabled={save.busy} onClick={() => clock('clock-in', t('Clocked in'))}>
                <Icon name="clock" size={16} /> {t('Clock in')}
              </button>
            ) : (
              !w.today.clockOut && (
                <button className="btn" disabled={save.busy} onClick={() => clock('clock-out', t('Clocked out'))}>
                  <Icon name="clock" size={16} /> {t('Clock out')}
                </button>
              )
            )}
          </div>
        </section>
      )}
      {sells && (
        <DataState {...day} onRetry={day.reload}>
          {(d) => (
            <>
              <Figures>
                <Figure label={t('Your sales today')} value={d.sales} />
                <Figure label={t('Worth')} value={fmt(d.total)} />
              </Figures>
              <h2 style={{ margin: '1.2rem 0 0.6rem' }}>{t('Your latest sales')}</h2>
              {d.recent.length === 0 ? (
                <Empty icon="receipt">{t('Your sales will show here.')}</Empty>
              ) : (
                <DataTable
                  rows={d.recent}
                  rowKey={(r) => r.id}
                  to={(r) => `/sales/${r.id}`}
                  cols={[
                    { head: t('Receipt'), cell: (r) => r.receiptNumber, main: true },
                    { head: t('Time'), cell: (r) => formatDateTime(r.createdAt, business.timezone), bare: true },
                    { head: t('Customer'), cell: (r) => r.customerName ?? t('Walk-in'), bare: true },
                    { head: t('Status'), cell: (r) => (r.status === 'COMPLETED' ? '' : <StatusPill tone={toneOf(r.status)}>{t(statusLabels[r.status])}</StatusPill>), bare: true },
                    { head: t('Total'), cell: (r) => fmt(r.total), num: true, side: true },
                  ]}
                />
              )}
            </>
          )}
        </DataState>
      )}
      {staff && (
        <DataState {...work} onRetry={work.reload}>
          {(x) =>
            !x.linked ? (
              sells ? null : (
                <Empty icon="badge" title={t('No employee record yet')}>
                  {t('Ask a manager to link your sign-in to your employee record. Then you can clock in, ask for leave and see your payslips here.')}
                </Empty>
              )
            ) : (
              <div className="grid-2 gap" style={{ marginTop: '1.4rem' }}>
                <section className="card">
                  <div className="card-head">
                    <h2>{t('Leave')}</h2>
                    <button className="btn btn-small" onClick={() => setAsking(true)}>
                      {t('Ask for leave')}
                    </button>
                  </div>
                  <p className="muted">{t('{taken} of {total} days of annual leave used this year', { taken: x.leaveTaken ?? 0, total: x.employee?.leaveDays ?? 0 })}</p>
                  <ul className="plain-list">
                    {(x.leave ?? []).map((l) => (
                      <li key={l.id}>
                        <span>
                          {t(leaveTypes[l.type])}
                          <span className="muted small" style={{ display: 'block' }}>
                            {formatDate(l.fromDate)} – {formatDate(l.toDate)}
                          </span>
                        </span>
                        <StatusPill tone={toneOf(l.status)}>{t(leaveStatuses[l.status])}</StatusPill>
                      </li>
                    ))}
                  </ul>
                </section>
                <section className="card">
                  <h2>{t('Payslips')}</h2>
                  {(x.payslips ?? []).length === 0 ? (
                    <p className="muted">{t('Payslips show here once payroll is paid.')}</p>
                  ) : (
                    <ul className="plain-list">
                      {x.payslips!.map((p) => (
                        <li key={p.period}>
                          <span>
                            {formatMonth(p.period)}
                            <span className="muted small" style={{ display: 'block' }}>
                              {t('Pay {base}, extras {extras}, deductions {less}', { base: fmt(p.base), extras: fmt(p.allowances), less: fmt(p.deductions) })}
                            </span>
                          </span>
                          <strong>{fmt(p.net)}</strong>
                        </li>
                      ))}
                    </ul>
                  )}
                  {w?.today && <p className="muted small">{t('Marked today: {status}', { status: t(attendanceStatuses[w.today.status]) })}</p>}
                </section>
              </div>
            )
          }
        </DataState>
      )}
      {asking && (
        <FormModal
          title={t('Ask for leave')}
          submitLabel={t('Send request')}
          fields={[
            { name: 'type', label: t('Kind of leave'), type: 'select', options: optionsOf(leaveTypes, t) },
            { name: 'fromDate', label: t('First day'), type: 'date', required: true, half: true },
            { name: 'toDate', label: t('Last day'), type: 'date', required: true, half: true },
            { name: 'reason', label: t('Reason'), type: 'textarea' },
          ]}
          onClose={() => setAsking(false)}
          onSubmit={async (v) => {
            await api.post('/api/my/leave', v);
            setAsking(false);
            work.reload();
            toast(t('Request sent'));
          }}
        />
      )}
    </div>
  );
}

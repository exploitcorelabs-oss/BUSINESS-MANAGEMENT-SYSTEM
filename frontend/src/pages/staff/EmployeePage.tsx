import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../../api/client';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import EmployeeForm, { type Employee } from '../../components/EmployeeForm';
import Icon from '../../components/Icon';
import LeaveForm from '../../components/LeaveForm';
import { DataState, DataTable, Empty, Figure, Figures, PageHead, StatusPill, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDate, formatTime, money } from '../../lib/format';
import { attendanceStatuses, employmentTypes, leaveStatuses, leaveTypes, toneOf } from '../../lib/labels';
import { useAsync } from '../../lib/useAsync';

interface Detail extends Employee {
  leaveTaken: number;
  attendance: { status: string; days: number }[];
  recentAttendance: { workDate: string; status: string; clockIn?: string; clockOut?: string; note?: string }[];
  leave: { id: number; type: string; fromDate: string; toDate: string; days: number; reason?: string; status: string }[];
  salesThisMonth?: { count: number; total: number };
}

export default function EmployeePage() {
  const { id } = useParams();
  const t = useT();
  const toast = useToast();
  const { has } = useAuth();
  const business = useBusiness();
  const fmt = money(business);
  const data = useAsync(() => api.get<Detail>(`/api/hr/employees/${id}`), [id]);
  const [dialog, setDialog] = useState<'edit' | 'leave' | null>(null);
  const done = (message: string) => {
    setDialog(null);
    data.reload();
    toast(message);
  };
  return (
    <DataState {...data} onRetry={data.reload}>
      {(e) => {
        const days = (s: string) => e.attendance.find((a) => a.status === s)?.days ?? 0;
        return (
          <div>
            <PageHead crumbs={[['/staff', t('Employees')]]} title={e.fullName} pill={!e.active && <StatusPill tone="muted">{t('Left')}</StatusPill>} text={[e.jobTitle, e.departmentName, e.branchName].filter(Boolean).join(' · ')}>
              <button className="btn" onClick={() => setDialog('leave')}>
                {t('Add leave')}
              </button>
              <button className="btn btn-primary" onClick={() => setDialog('edit')}>
                <Icon name="edit" size={16} /> {t('Edit')}
              </button>
            </PageHead>
            <Figures>
              <Figure label={t('Days worked, last 30 days')} value={days('PRESENT') + days('LATE')} note={t('{late} late, {absent} absent', { late: days('LATE'), absent: days('ABSENT') })} />
              <Figure label={t('Annual leave left')} value={e.leaveDays - e.leaveTaken} note={t('{taken} of {all} days taken this year', { taken: e.leaveTaken, all: e.leaveDays })} />
              {e.salesThisMonth && <Figure label={t('Sold this month')} value={fmt(e.salesThisMonth.total)} note={t('{n} sales', { n: e.salesThisMonth.count })} />}
              {has('PAYROLL') && e.baseSalary != null && <Figure label={t('Monthly salary')} value={fmt(e.baseSalary)} />}
            </Figures>
            <div className="split">
              <div className="stack">
                <section className="card">
                  <h2>{t('Recent attendance')}</h2>
                  {e.recentAttendance.length === 0 ? (
                    <Empty compact>{t('No attendance recorded yet.')}</Empty>
                  ) : (
                    <DataTable
                      rows={e.recentAttendance}
                      rowKey={(a) => a.workDate}
                      cols={[
                        { head: t('Date'), cell: (a) => formatDate(a.workDate), main: true },
                        { head: t('In'), cell: (a) => a.clockIn && formatTime(a.clockIn, business.timezone) },
                        { head: t('Out'), cell: (a) => a.clockOut && formatTime(a.clockOut, business.timezone) },
                        { head: t('Note'), cell: (a) => a.note },
                        { head: t('Status'), cell: (a) => <StatusPill tone={toneOf(a.status)}>{t(attendanceStatuses[a.status])}</StatusPill>, side: true },
                      ]}
                    />
                  )}
                </section>
                <section className="card">
                  <h2>{t('Leave')}</h2>
                  {e.leave.length === 0 ? (
                    <Empty compact>{t('No leave yet.')}</Empty>
                  ) : (
                    <DataTable
                      rows={e.leave}
                      rowKey={(l) => l.id}
                      cols={[
                        { head: t('Kind'), cell: (l) => t(leaveTypes[l.type]), main: true },
                        { head: t('Dates'), cell: (l) => `${formatDate(l.fromDate)} – ${formatDate(l.toDate)}`, bare: true },
                        { head: t('Days'), cell: (l) => l.days, num: true },
                        { head: t('Reason'), cell: (l) => l.reason },
                        { head: t('Status'), cell: (l) => <StatusPill tone={toneOf(l.status)}>{t(leaveStatuses[l.status])}</StatusPill>, side: true },
                      ]}
                    />
                  )}
                </section>
              </div>
              <aside className="card" style={{ alignSelf: 'start' }}>
                <h2>{t('Details')}</h2>
                <dl className="kv">
                  <dt>{t('Number')}</dt>
                  <dd className="mono">{e.employeeNumber}</dd>
                  <dt>{t('Employment')}</dt>
                  <dd>{t(employmentTypes[e.employmentType])}</dd>
                  {e.hireDate && (
                    <>
                      <dt>{t('Started on')}</dt>
                      <dd>{formatDate(e.hireDate)}</dd>
                    </>
                  )}
                  {e.phone && (
                    <>
                      <dt>{t('Phone')}</dt>
                      <dd>
                        <a href={`tel:${e.phone}`}>{e.phone}</a>
                      </dd>
                    </>
                  )}
                  {e.email && (
                    <>
                      <dt>{t('Email')}</dt>
                      <dd>
                        <a href={`mailto:${e.email}`}>{e.email}</a>
                      </dd>
                    </>
                  )}
                  <dt>{t('BMS sign-in')}</dt>
                  <dd>{e.userEmail ?? t('Not linked')}</dd>
                </dl>
              </aside>
            </div>
            {dialog === 'edit' && <EmployeeForm employee={e} onClose={() => setDialog(null)} onSaved={() => done(t('Saved'))} />}
            {dialog === 'leave' && <LeaveForm path={`/api/hr/employees/${id}/leave`} title={t('Leave for {name}', { name: e.fullName })} onClose={() => setDialog(null)} onSaved={() => done(t('Leave request saved'))} />}
          </div>
        );
      }}
    </DataState>
  );
}

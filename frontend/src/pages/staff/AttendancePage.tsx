import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import { useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import { DataState, DataTable, Empty, ErrorBanner, PageHead, Segment, StatusPill, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { addDays, formatDate, formatTime, todayIn } from '../../lib/format';
import { attendanceStatuses, optionsOf } from '../../lib/labels';
import { useAsync } from '../../lib/useAsync';

interface Row {
  employeeId: number;
  fullName: string;
  jobTitle?: string;
  status?: string;
  clockIn?: string;
  clockOut?: string;
  note?: string;
  onLeave?: boolean;
}
type Mark = { status: string; note: string };

export default function AttendancePage() {
  const t = useT();
  const toast = useToast();
  const business = useBusiness();
  const today = todayIn(business.timezone);
  const [date, setDate] = useState(today);
  const [marks, setMarks] = useState<Record<number, Mark>>({});
  const list = useAsync(() => api.get<Row[]>('/api/hr/attendance', { date }), [date]);
  const save = useSave();
  useEffect(() => setMarks({}), [date]);
  const mark = (r: Row): Mark => marks[r.employeeId] ?? { status: r.status ?? (r.onLeave ? 'LEAVE' : ''), note: r.note ?? '' };
  const set = (r: Row, patch: Partial<Mark>) => setMarks({ ...marks, [r.employeeId]: { ...mark(r), ...patch } });
  const changed = Object.entries(marks).filter(([, m]) => m.status);
  const rows = list.data ?? [];
  const count = (s: string) => rows.filter((r) => mark(r).status === s).length;

  return (
    <div>
      <PageHead title={t('Attendance')} text={t('Mark who came to work. People with a sign-in can also clock in themselves from “My day”.')}>
        <button className="btn" disabled={rows.length === 0} onClick={() => setMarks(Object.fromEntries(rows.map((r) => [r.employeeId, mark(r).status ? mark(r) : { status: 'PRESENT', note: '' }])))}>
          {t('Mark the rest present')}
        </button>
        <button
          className="btn btn-primary"
          disabled={save.busy || changed.length === 0}
          onClick={() =>
            save.run(async () => {
              await api.put('/api/hr/attendance', { date, lines: changed.map(([id, m]) => ({ employeeId: Number(id), status: m.status, note: m.note.trim() || null })) });
              setMarks({});
              toast(t('Attendance saved'));
              list.reload();
            })
          }
        >
          {save.busy ? t('Saving…') : t('Save')}
        </button>
      </PageHead>
      <div className="toolbar">
        <button className="icon-btn" aria-label={t('Day before')} onClick={() => setDate(addDays(date, -1))}>
          <Icon name="back" size={18} />
        </button>
        <input type="date" aria-label={t('Date')} value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
        {date !== today && (
          <button className="btn btn-small" onClick={() => setDate(today)}>
            {t('Today')}
          </button>
        )}
        <span className="muted">
          {optionsOf(attendanceStatuses, t)
            .map(([k, l]) => `${l} ${count(k)}`)
            .join(' · ')}
        </span>
      </div>
      <ErrorBanner message={save.message} />
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.length === 0} empty={<Empty icon="badge" title={t('No employees here')} action={<Link className="btn btn-primary" to="/staff">{t('Add employee')}</Link>} />}>
        {(d) => (
          <DataTable
            rows={d}
            rowKey={(r) => r.employeeId}
            cols={[
              {
                head: t('Name'),
                main: true,
                cell: (r) => (
                  <>
                    <Link to={`/staff/${r.employeeId}`}>{r.fullName}</Link> {r.onLeave && <StatusPill tone="muted">{t('On leave')}</StatusPill>}
                    {r.jobTitle && <span className="sub">{r.jobTitle}</span>}
                  </>
                ),
              },
              {
                head: t('Status'),
                bare: true,
                cell: (r) => <Segment label={t('Status of {name} on {date}', { name: r.fullName, date: formatDate(date) })} value={mark(r).status} onChange={(status) => set(r, { status })} items={optionsOf(attendanceStatuses, t)} />,
              },
              { head: t('In'), cell: (r) => r.clockIn && formatTime(r.clockIn, business.timezone) },
              { head: t('Out'), cell: (r) => r.clockOut && formatTime(r.clockOut, business.timezone) },
              { head: t('Note'), bare: true, cell: (r) => <input value={mark(r).note} maxLength={300} placeholder={t('Note')} aria-label={t('Note about {name}', { name: r.fullName })} onChange={(e) => set(r, { note: e.target.value })} /> },
            ]}
          />
        )}
      </DataState>
    </div>
  );
}

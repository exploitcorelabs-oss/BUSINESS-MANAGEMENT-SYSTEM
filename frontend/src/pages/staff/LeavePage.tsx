import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import type { Page } from '../../api/types';
import { DataState, DataTable, Empty, ErrorBanner, PageHead, Pagination, Segment, StatusPill, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDate } from '../../lib/format';
import { leaveStatuses, leaveTypes, toneOf } from '../../lib/labels';
import { useAsync } from '../../lib/useAsync';

interface Leave {
  id: number;
  employeeId: number;
  fullName: string;
  type: string;
  fromDate: string;
  toDate: string;
  days: number;
  reason?: string;
  status: string;
  decidedByName?: string;
  leaveDays: number;
  leaveTaken: number;
}

export default function LeavePage() {
  const t = useT();
  const toast = useToast();
  const [status, setStatus] = useState<'PENDING' | 'APPROVED' | 'REJECTED' | ''>('PENDING');
  const [page, setPage] = useState(0);
  const list = useAsync(() => api.get<Page<Leave>>('/api/hr/leave', { status, page, size: 25 }), [status, page]);
  const save = useSave();
  const decide = (l: Leave, approve: boolean) =>
    save.run(async () => {
      await api.post(`/api/hr/leave/${l.id}/decision`, { approve });
      toast(approve ? t('Leave approved') : t('Leave declined'));
      list.reload();
    });
  return (
    <div>
      <PageHead title={t('Leave requests')} text={t('To add leave for someone, open their page under Employees.')} />
      <div className="toolbar">
        <Segment
          label={t('Status')}
          value={status}
          onChange={(s) => (setStatus(s), setPage(0))}
          items={[
            ['PENDING', t('To decide')],
            ['APPROVED', t('Approved')],
            ['REJECTED', t('Declined')],
            ['', t('All')],
          ]}
        />
      </div>
      <ErrorBanner message={save.message} />
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.content.length === 0} empty={<Empty icon="calendar" title={status === 'PENDING' ? t('Nothing to decide') : t('No leave here')} />}>
        {(d) => (
          <>
            <DataTable
              rows={d.content}
              rowKey={(l) => l.id}
              cols={[
                { head: t('Name'), cell: (l) => <Link to={`/staff/${l.employeeId}`}>{l.fullName}</Link>, main: true },
                { head: t('Kind'), cell: (l) => t(leaveTypes[l.type]), bare: true },
                { head: t('Dates'), cell: (l) => `${formatDate(l.fromDate)} – ${formatDate(l.toDate)}`, bare: true },
                { head: t('Days'), cell: (l) => l.days, num: true },
                { head: t('Annual leave left'), cell: (l) => l.leaveDays - l.leaveTaken, num: true },
                { head: t('Reason'), cell: (l) => l.reason, bare: true },
                {
                  head: t('Status'),
                  side: true,
                  cell: (l) => (
                    <>
                      <StatusPill tone={toneOf(l.status)}>{t(leaveStatuses[l.status])}</StatusPill>
                      {l.decidedByName && <span className="sub">{l.decidedByName}</span>}
                    </>
                  ),
                },
                {
                  head: '',
                  actions: true,
                  cell: (l) =>
                    l.status === 'PENDING' && (
                      <>
                        <button className="btn btn-small btn-primary" disabled={save.busy} onClick={() => decide(l, true)}>
                          {t('Approve')}
                        </button>
                        <button className="btn btn-small" disabled={save.busy} onClick={() => decide(l, false)}>
                          {t('Decline')}
                        </button>
                      </>
                    ),
                },
              ]}
            />
            <Pagination page={d} onPage={setPage} />
          </>
        )}
      </DataState>
    </div>
  );
}

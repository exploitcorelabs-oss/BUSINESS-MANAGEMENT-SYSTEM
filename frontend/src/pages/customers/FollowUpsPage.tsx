import { useState } from 'react';
import { api } from '../../api/client';
import type { Page } from '../../api/types';
import { DataState, DataTable, Empty, ErrorBanner, PageHead, Pagination, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDate } from '../../lib/format';
import { activityTypes } from '../../lib/labels';
import { useAsync } from '../../lib/useAsync';

interface FollowUp {
  id: number;
  type: string;
  body: string;
  dueDate: string;
  customerId: number;
  customerName: string;
  customerPhone?: string;
  userName: string;
  overdue: boolean;
}

export default function FollowUpsPage() {
  const t = useT();
  const toast = useToast();
  const save = useSave();
  const [page, setPage] = useState(0);
  const list = useAsync(() => api.get<Page<FollowUp>>('/api/activities/follow-ups', { page, size: 50 }), [page]);
  return (
    <div>
      <PageHead title={t('Follow-ups')} text={t('Calls to return and promises to keep, the most urgent first.')} />
      <ErrorBanner message={save.message} />
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.content.length === 0} empty={<Empty icon="task" title={t('Nothing to follow up')}>{t('Open a customer and add a note with a date to see it here.')}</Empty>}>
        {(d) => (
          <>
            <DataTable
              rows={d.content}
              rowKey={(f) => f.id}
              to={(f) => `/customers/${f.customerId}`}
              cols={[
                { head: t('Customer'), cell: (f) => f.customerName, main: true },
                { head: t('What'), cell: (f) => f.body, bare: true },
                { head: t('Kind'), cell: (f) => t(activityTypes[f.type]) },
                { head: t('Phone'), cell: (f) => f.customerPhone && <a href={`tel:${f.customerPhone}`}>{f.customerPhone}</a>, bare: true },
                { head: t('Added by'), cell: (f) => f.userName },
                { head: t('Due'), cell: (f) => <span className={f.overdue ? 'text-bad' : ''}>{formatDate(f.dueDate)}</span>, side: true },
                {
                  head: '',
                  actions: true,
                  cell: (f) => (
                    <button
                      className="btn btn-small"
                      disabled={save.busy}
                      onClick={() =>
                        save.run(async () => {
                          await api.post(`/api/activities/${f.id}/done`);
                          toast(t('Marked as done'));
                          list.reload();
                        })
                      }
                    >
                      {t('Mark as done')}
                    </button>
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

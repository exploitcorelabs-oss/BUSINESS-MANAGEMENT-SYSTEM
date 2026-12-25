import { useState } from 'react';
import { api } from '../../api/client';
import type { Movement, MovementType, Page } from '../../api/types';
import MovementTable from '../../components/MovementTable';
import { DataState, Empty, PageHead, Pagination } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { movementLabels } from '../../lib/format';
import { optionsOf } from '../../lib/labels';
import { useAsync } from '../../lib/useAsync';

export default function MovementsPage() {
  const t = useT();
  const [type, setType] = useState<MovementType | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const list = useAsync(() => api.get<Page<Movement>>('/api/inventory/movements', { type, from, to, page, size: 50 }), [type, from, to, page]);
  return (
    <div>
      <PageHead title={t('Movement history')} text={t('Every time stock went up or down, and who did it. Entries cannot be changed.')} />
      <div className="toolbar">
        <select value={type} aria-label={t('Type')} onChange={(e) => (setType(e.target.value as MovementType | ''), setPage(0))}>
          <option value="">{t('All movement types')}</option>
          {optionsOf(movementLabels, t).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <span className="inline">
          <input type="date" aria-label={t('From')} value={from} max={to || undefined} onChange={(e) => (setFrom(e.target.value), setPage(0))} />
          <span className="muted">{t('to')}</span>
          <input type="date" aria-label={t('To')} value={to} min={from || undefined} onChange={(e) => (setTo(e.target.value), setPage(0))} />
        </span>
      </div>
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.content.length === 0} empty={<Empty icon="layers" title={t('No stock movements yet.')} />}>
        {(d) => (
          <>
            <MovementTable rows={d.content} />
            <Pagination page={d} onPage={setPage} />
          </>
        )}
      </DataState>
    </div>
  );
}

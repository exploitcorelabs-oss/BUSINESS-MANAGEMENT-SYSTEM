import { useState } from 'react';
import { api } from '../../api/client';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import { DataState, DataTable, Empty, FormModal, PageHead, Segment, StatusPill, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDate, money } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';

interface Batch {
  id: number;
  productId: number;
  productName: string;
  unit?: string;
  branchName: string;
  batchNumber?: string;
  expiryDate?: string;
  quantityReceived: number;
  quantityRemaining: number;
  daysLeft?: number;
  value: number;
}

export default function BatchesPage() {
  const t = useT();
  const toast = useToast();
  const { branches, has } = useAuth();
  const fmt = money(useBusiness());
  const [within, setWithin] = useState<'all' | '0' | '30' | '90'>('all');
  const [writing, setWriting] = useState<Batch | null>(null);
  const list = useAsync(() => api.get<Batch[]>('/api/inventory/batches', { withinDays: within === 'all' ? null : Number(within) }), [within]);
  return (
    <div>
      <PageHead title={t('Batches and expiry')} text={t('For products with batch tracking turned on. Sales take the batch that expires first.')} />
      <div className="toolbar">
        <Segment
          label={t('Expires within')}
          value={within}
          onChange={setWithin}
          items={[
            ['all', t('All')],
            ['0', t('Expired')],
            ['30', t('In 30 days')],
            ['90', t('In 90 days')],
          ]}
        />
      </div>
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.length === 0} empty={<Empty icon="clock" title={within === 'all' ? t('No batches yet') : t('No batches in this range')}>{within === 'all' ? t('Turn on “Track batches and expiry dates” for a product, then receive stock with its batch number and date.') : undefined}</Empty>}>
        {(d) => (
          <DataTable
            rows={d}
            rowKey={(b) => b.id}
            to={(b) => `/products/${b.productId}`}
            cols={[
              { head: t('Product'), cell: (b) => b.productName, main: true },
              { head: t('Batch'), cell: (b) => <span className="mono">{b.batchNumber ?? '–'}</span> },
              branches.length > 1 && { head: t('Branch'), cell: (b) => b.branchName, bare: true },
              {
                head: t('Expires'),
                bare: true,
                cell: (b) =>
                  b.expiryDate ? (
                    <>
                      {formatDate(b.expiryDate)}{' '}
                      {b.daysLeft! < 0 ? <StatusPill tone="bad">{t('Expired')}</StatusPill> : b.daysLeft! <= 30 && <StatusPill tone="warn">{t('{n} days left', { n: b.daysLeft! })}</StatusPill>}
                    </>
                  ) : (
                    <span className="muted">{t('no date')}</span>
                  ),
              },
              has('COSTS_VIEW') && { head: t('Value'), cell: (b) => fmt(b.value), num: true },
              { head: t('Left'), cell: (b) => `${b.quantityRemaining} / ${b.quantityReceived}`, num: true, side: true },
              { head: '', actions: true, cell: (b) => <button className="btn btn-small" onClick={() => setWriting(b)}>{t('Write off')}</button> },
            ]}
          />
        )}
      </DataState>
      {writing && (
        <FormModal
          title={t('Write off {name}', { name: writing.productName })}
          intro={t('Takes the {n} left in batch {batch} out of stock and books their cost as a loss.', { n: writing.quantityRemaining, batch: writing.batchNumber ?? '–' })}
          danger
          submitLabel={t('Write off')}
          initial={{ reason: writing.daysLeft !== undefined && writing.daysLeft < 0 ? t('Expired') : '' }}
          fields={[{ name: 'reason', label: t('Reason'), required: true, maxLength: 500 }]}
          onClose={() => setWriting(null)}
          onSubmit={async (v) => {
            await api.post(`/api/inventory/batches/${writing.id}/write-off`, v);
            setWriting(null);
            list.reload();
            toast(t('Written off'));
          }}
        />
      )}
    </div>
  );
}

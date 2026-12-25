import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../../api/client';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import { ConfirmModal, DataState, DataTable, ErrorBanner, PageHead, StatusPill, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDateTime } from '../../lib/format';
import { toneOf, transferStatuses } from '../../lib/labels';
import { useAsync } from '../../lib/useAsync';

interface Transfer {
  id: number;
  transferNumber: string;
  status: string;
  note?: string;
  createdAt: string;
  closedAt?: string;
  fromBranch: string;
  fromBranchId: number;
  toBranch: string;
  toBranchId: number;
  sentByName: string;
  closedByName?: string;
  items: { id: number; productName: string; barcode?: string; unit?: string; quantity: number }[];
}

export default function TransferPage() {
  const { id } = useParams();
  const t = useT();
  const toast = useToast();
  const business = useBusiness();
  const { user } = useAuth();
  const data = useAsync(() => api.get<Transfer>(`/api/transfers/${id}`), [id]);
  const [cancelling, setCancelling] = useState(false);
  const save = useSave();
  return (
    <DataState {...data} onRetry={data.reload}>
      {(x) => {
        const moving = x.status === 'IN_TRANSIT';
        const mine = (branch: number) => !user?.branchId || user.branchId === branch;
        return (
          <div>
            <PageHead crumbs={[['/transfers', t('Transfers')]]} title={<span className="mono">{x.transferNumber}</span>} pill={<StatusPill tone={toneOf(x.status)}>{t(transferStatuses[x.status])}</StatusPill>} text={t('From {from} to {to}', { from: x.fromBranch, to: x.toBranch })}>
              <button className="btn" onClick={() => window.print()}>
                <Icon name="print" size={16} /> {t('Print')}
              </button>
              {moving && mine(x.fromBranchId) && (
                <button className="btn" onClick={() => setCancelling(true)}>
                  {t('Cancel transfer')}
                </button>
              )}
              {moving && mine(x.toBranchId) && (
                <button
                  className="btn btn-primary"
                  disabled={save.busy}
                  onClick={() =>
                    save.run(async () => {
                      await api.post(`/api/transfers/${id}/receive`);
                      toast(t('Stock received at {branch}', { branch: x.toBranch }));
                      data.reload();
                    })
                  }
                >
                  <Icon name="check" size={16} /> {t('Confirm it arrived')}
                </button>
              )}
            </PageHead>
            <ErrorBanner message={save.message} />
            <div className="split">
              <DataTable
                rows={x.items}
                rowKey={(i) => i.id}
                cols={[
                  {
                    head: t('Product'),
                    main: true,
                    cell: (i) => (
                      <>
                        {i.productName}
                        {i.barcode && <span className="sub mono">{i.barcode}</span>}
                      </>
                    ),
                  },
                  { head: t('Quantity'), cell: (i) => `${i.quantity} ${i.unit ?? ''}`, num: true, side: true },
                ]}
              />
              <aside className="card">
                <dl className="kv">
                  <dt>{t('Sent')}</dt>
                  <dd>
                    {formatDateTime(x.createdAt, business.timezone)}
                    <br />
                    {x.sentByName}
                  </dd>
                  {x.closedAt && (
                    <>
                      <dt>{x.status === 'RECEIVED' ? t('Arrived') : t('Cancelled')}</dt>
                      <dd>
                        {formatDateTime(x.closedAt, business.timezone)}
                        <br />
                        {x.closedByName}
                      </dd>
                    </>
                  )}
                  {x.note && (
                    <>
                      <dt>{t('Note')}</dt>
                      <dd>{x.note}</dd>
                    </>
                  )}
                </dl>
              </aside>
            </div>
            {cancelling && (
              <ConfirmModal
                title={t('Cancel this transfer?')}
                text={t('The stock goes back to {branch}.', { branch: x.fromBranch })}
                confirmLabel={t('Cancel transfer')}
                onClose={() => setCancelling(false)}
                onConfirm={async () => {
                  await api.post(`/api/transfers/${id}/cancel`);
                  setCancelling(false);
                  data.reload();
                  toast(t('Transfer cancelled'));
                }}
              />
            )}
          </div>
        );
      }}
    </DataState>
  );
}

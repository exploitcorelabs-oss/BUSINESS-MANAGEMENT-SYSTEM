import { Link } from 'react-router-dom';
import type { Movement } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import { useT } from '../i18n/I18nProvider';
import { formatDateTime, movementLabels } from '../lib/format';
import { DataTable } from './ui';
import { reasonText } from '../lib/serverText';

export default function MovementTable({ rows, product = true }: { rows: (Movement & { branchId?: number })[]; product?: boolean }) {
  const t = useT();
  const business = useBusiness();
  const { branches } = useAuth();
  return (
    <DataTable
      rows={rows}
      rowKey={(m) => m.id}
      cols={[
        product
          ? { head: t('Product'), cell: (m) => <Link to={`/products/${m.productId}`}>{m.productName}</Link>, main: true }
          : { head: t('Type'), cell: (m) => t(movementLabels[m.type]), main: true },
        product && { head: t('Type'), cell: (m) => t(movementLabels[m.type]), bare: true },
        { head: t('When'), cell: (m) => <span className="nowrap">{formatDateTime(m.createdAt, business.timezone)}</span>, bare: true },
        branches.length > 1 && { head: t('Branch'), cell: (m) => branches.find((b) => b.id === m.branchId)?.name ?? '', bare: true },
        {
          head: t('Reason / sale'),
          bare: true,
          cell: (m) =>
            m.saleId ? (
              <>
                <Link to={`/sales/${m.saleId}`} className="mono">
                  {m.receiptNumber}
                </Link>{' '}
                {reasonText(t, m.reason)}
              </>
            ) : (
              reasonText(t, m.reason)
            ),
        },
        { head: t('By'), cell: (m) => m.userName },
        {
          head: t('Change'),
          num: true,
          side: true,
          cell: (m) => (
            <span className={'strong ' + (m.quantityChange < 0 ? 'text-bad' : 'text-ok')}>
              {m.quantityChange > 0 ? '+' : ''}
              {m.quantityChange}
            </span>
          ),
        },
        { head: t('After'), cell: (m) => m.quantityAfter, num: true },
      ]}
    />
  );
}

import { Link } from 'react-router-dom';
import { useBusiness } from '../auth/AuthContext';
import { useT } from '../i18n/I18nProvider';
import { formatDate, money } from '../lib/format';
import { billStates, toneOf } from '../lib/labels';
import { DataTable, StatusPill } from './ui';

export interface Bill {
  id: number;
  billNumber: string;
  supplierRef?: string;
  supplierId: number;
  supplierName: string;
  billDate: string;
  dueDate: string;
  total: number;
  note?: string;
  voidReason?: string;
  accountName?: string;
  purchaseOrderId?: number;
  poNumber?: string;
  openAmount: number;
  state: string;
}

export default function BillTable({ rows, supplier = true, onPay, onVoid }: { rows: Bill[]; supplier?: boolean; onPay?: (b: Bill) => void; onVoid?: (b: Bill) => void }) {
  const t = useT();
  const fmt = money(useBusiness());
  return (
    <DataTable
      rows={rows}
      rowKey={(b) => b.id}
      rowClass={(b) => (b.state === 'VOID' ? 'row-voided' : '')}
      cols={[
        {
          head: t('Invoice'),
          main: true,
          cell: (b) => (
            <>
              <span className="mono">{b.supplierRef ?? b.billNumber}</span>
              {b.supplierRef && <span className="sub mono">{b.billNumber}</span>}
            </>
          ),
        },
        supplier && { head: t('Supplier'), cell: (b) => <Link to={`/suppliers/${b.supplierId}`}>{b.supplierName}</Link>, bare: true },
        {
          head: t('For'),
          bare: true,
          cell: (b) => (
            <>
              {b.poNumber ? <Link to={`/purchasing/${b.purchaseOrderId}`}>{b.poNumber}</Link> : b.accountName ? t(b.accountName) : t('Goods')}
              {(b.voidReason ?? b.note) && <span className="sub">{b.voidReason ?? b.note}</span>}
            </>
          ),
        },
        { head: t('Date'), cell: (b) => formatDate(b.billDate) },
        { head: t('Due'), cell: (b) => <span className={b.state === 'OVERDUE' ? 'text-bad' : ''}>{formatDate(b.dueDate)}</span> },
        { head: t('Status'), cell: (b) => <StatusPill tone={toneOf(b.state)}>{t(billStates[b.state])}</StatusPill>, bare: true },
        { head: t('Total'), cell: (b) => fmt(b.total), num: true },
        { head: t('Still to pay'), cell: (b) => (b.openAmount > 0 ? <span className="strong">{fmt(b.openAmount)}</span> : ''), num: true, side: true },
        (onPay || onVoid) && {
          head: '',
          actions: true,
          cell: (b) => (
            <>
              {onPay && b.openAmount > 0 && (
                <button className="btn btn-small" onClick={() => onPay(b)}>
                  {t('Pay')}
                </button>
              )}
              {onVoid && b.state !== 'VOID' && (
                <button className="btn btn-small btn-ghost" onClick={() => onVoid(b)}>
                  {t('Void')}
                </button>
              )}
            </>
          ),
        },
      ]}
    />
  );
}

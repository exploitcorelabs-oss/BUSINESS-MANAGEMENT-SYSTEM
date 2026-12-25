import type { ReactNode } from 'react';
import type { Business } from '../api/types';
import { useT } from '../i18n/I18nProvider';
import { formatDate, money } from '../lib/format';

export interface PaperLine {
  name: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  total: number;
}

/** A quotation, order or invoice as the customer sees it, on screen and on paper. */
export default function Paper({
  business: b,
  branch,
  title,
  number,
  date,
  due,
  dueLabel,
  customer,
  lines,
  totals,
  note,
  children,
}: {
  business: Business;
  branch?: { name: string; address?: string; phone?: string };
  title: string;
  number: string;
  date: string;
  due?: string;
  dueLabel?: string;
  customer?: { name: string; company?: string; address?: string; phone?: string; email?: string; taxNumber?: string };
  lines: PaperLine[];
  totals: { subtotal: number; discount: number; tax: number; total: number; pricesIncludeTax: boolean };
  note?: string;
  children?: ReactNode;
}) {
  const t = useT();
  const fmt = money(b);
  const discounts = lines.some((l) => l.discount > 0);
  return (
    <div className="paper">
      <div className="paper-head">
        <div>
          {b.logo && b.receiptShowLogo && <img src={b.logo} alt="" />}
          <strong>{b.name}</strong>
          {(branch?.address ?? b.address) && <div>{branch?.address ?? b.address}</div>}
          {(branch?.phone ?? b.phone) && <div>{branch?.phone ?? b.phone}</div>}
          {b.email && <div>{b.email}</div>}
          {b.taxNumber && <div>{t('{tax} no. {number}', { tax: t(b.taxLabel), number: b.taxNumber })}</div>}
        </div>
        <div className="paper-meta">
          <div className="paper-title">{title}</div>
          <div className="mono">{number}</div>
          <div>{formatDate(date)}</div>
          {due && (
            <div>
              {dueLabel ?? t('Due')} <strong>{formatDate(due)}</strong>
            </div>
          )}
        </div>
      </div>
      {customer && (
        <div className="paper-parties">
          <div>
            <div className="muted small">{t('For')}</div>
            <strong>{customer.company ?? customer.name}</strong>
            {customer.company && <div>{customer.name}</div>}
            {customer.address && <div>{customer.address}</div>}
            {(customer.phone || customer.email) && <div>{[customer.phone, customer.email].filter(Boolean).join(' · ')}</div>}
            {customer.taxNumber && <div>{t('{tax} no. {number}', { tax: t(b.taxLabel), number: customer.taxNumber })}</div>}
          </div>
        </div>
      )}
      <table className="table">
        <thead>
          <tr>
            <th>{t('Item')}</th>
            <th className="num">{t('Qty')}</th>
            <th className="num">{t('Price')}</th>
            {discounts && <th className="num">{t('Discount')}</th>}
            <th className="num">{t('Total')}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              <td>{l.name}</td>
              <td className="num">{l.quantity}</td>
              <td className="num">{fmt(l.unitPrice)}</td>
              {discounts && <td className="num">{l.discount > 0 ? fmt(l.discount) : ''}</td>}
              <td className="num">{fmt(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="totals">
        <dt>{t('Subtotal')}</dt>
        <dd>{fmt(totals.subtotal)}</dd>
        {totals.discount > 0 && (
          <>
            <dt>{t('Discounts')}</dt>
            <dd>−{fmt(totals.discount)}</dd>
          </>
        )}
        <dt>
          {t(b.taxLabel)}
          {totals.pricesIncludeTax ? ` (${t('included')})` : ''}
        </dt>
        <dd>{fmt(totals.tax)}</dd>
        <dt className="grand">{t('Total')}</dt>
        <dd className="grand">{fmt(totals.total)}</dd>
        {children}
      </dl>
      {(note || b.receiptFooter) && (
        <div className="paper-foot">
          {note && <p className="pre-line">{note}</p>}
          {b.receiptFooter && <p>{b.receiptFooter}</p>}
        </div>
      )}
    </div>
  );
}

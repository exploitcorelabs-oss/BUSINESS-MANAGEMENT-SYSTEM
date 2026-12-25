import type { SaleDetail } from '../api/types';
import { useT } from '../i18n/I18nProvider';
import { formatDateTime, money, paymentLabels } from '../lib/format';

/** Printable receipt in the cashier's language. Print styles show only `.print-area` when printing. */
export default function Receipt({ sale }: { sale: SaleDetail }) {
  const t = useT();
  const b = sale.business;
  const taxLabel = t(b.taxLabel);
  const fmt = money(b);
  return (
    <div className="receipt print-area">
      <div className="receipt-head">
        {b.logo && b.receiptShowLogo && <img className="receipt-logo" src={b.logo} alt="" />}
        <strong className="receipt-title">{b.name}</strong>
        {sale.branch && sale.branch.address && <div>{sale.branch.name}</div>}
        {(sale.branch?.address ?? b.address) && <div>{sale.branch?.address ?? b.address}</div>}
        {(sale.branch?.phone ?? b.phone) && <div>{sale.branch?.phone ?? b.phone}</div>}
        {b.taxNumber && (
          <div>
            {t('{tax} no. {number}', { tax: taxLabel, number: b.taxNumber })}
          </div>
        )}
      </div>
      <div className="receipt-meta">
        <div>
          {t('Receipt')} <strong>{sale.receiptNumber}</strong>
        </div>
        <div>{formatDateTime(sale.createdAt, b.timezone)}</div>
        <div>{t('Served by {name}', { name: sale.cashierName })}</div>
        {sale.customerName && <div>{t('Customer: {name}', { name: sale.customerName })}</div>}
      </div>
      <table className="receipt-items">
        <tbody>
          {sale.items.map((i) => (
            <tr key={i.id}>
              <td>
                {i.productName}
                <div className="receipt-sub">
                  {i.quantity} × {fmt(i.unitPrice)}
                  {i.discountAmount > 0 && <> − {t('{amount} discount', { amount: fmt(i.discountAmount) })}</>}
                </div>
              </td>
              <td className="num">{fmt(i.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="receipt-totals">
        <tbody>
          <tr>
            <td>{t('Subtotal')}</td>
            <td className="num">{fmt(sale.subtotal)}</td>
          </tr>
          {sale.discountTotal > 0 && (
            <tr>
              <td>{t('Discounts')}</td>
              <td className="num">−{fmt(sale.discountTotal)}</td>
            </tr>
          )}
          {b.receiptShowTax && <tr>
            <td>
              {taxLabel}
              {sale.pricesIncludeTax ? ` (${t('included')})` : ''}
            </td>
            <td className="num">{fmt(sale.taxTotal)}</td>
          </tr>}
          <tr className="receipt-total">
            <td>{t('Total')}</td>
            <td className="num">{fmt(sale.total)}</td>
          </tr>
          {sale.payments.map((p) => (
            <tr key={p.id}>
              <td>
                {t(paymentLabels[p.method])}
                {p.reference ? ` (${p.reference})` : ''}
              </td>
              <td className="num">{fmt(p.amountTendered)}</td>
            </tr>
          ))}
          <tr>
            <td>{t('Amount paid')}</td>
            <td className="num">{fmt(sale.amountTendered)}</td>
          </tr>
          <tr>
            <td>{t('Change')}</td>
            <td className="num">{fmt(sale.changeDue)}</td>
          </tr>
          {sale.refundedTotal > 0 && (
            <tr>
              <td>{t('Refunded')}</td>
              <td className="num">−{fmt(sale.refundedTotal)}</td>
            </tr>
          )}
        </tbody>
      </table>
      {b.receiptFooter && <div className="receipt-foot">{b.receiptFooter}</div>}
    </div>
  );
}

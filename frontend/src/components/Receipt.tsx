import type { SaleDetail } from '../api/types';
import { formatDateTime, money, paymentLabels } from '../lib/format';

/** Printable receipt. Print styles show only `.print-area` when printing. */
export default function Receipt({ sale }: { sale: SaleDetail }) {
  const b = sale.business;
  const fmt = money(b);
  return (
    <div className="receipt print-area">
      <div className="receipt-head">
        <strong className="receipt-title">{b.name}</strong>
        {b.address && <div>{b.address}</div>}
        {b.phone && <div>{b.phone}</div>}
        {b.taxNumber && (
          <div>
            {b.taxLabel} no. {b.taxNumber}
          </div>
        )}
      </div>
      <div className="receipt-meta">
        <div>
          Receipt <strong>{sale.receiptNumber}</strong>
        </div>
        <div>{formatDateTime(sale.createdAt, b.timezone)}</div>
        <div>Served by {sale.cashierName}</div>
        {sale.customerName && <div>Customer: {sale.customerName}</div>}
      </div>
      <table className="receipt-items">
        <tbody>
          {sale.items.map((i) => (
            <tr key={i.id}>
              <td>
                {i.productName}
                <div className="receipt-sub">
                  {i.quantity} × {fmt(i.unitPrice)}
                  {i.discountAmount > 0 && <> − {fmt(i.discountAmount)} discount</>}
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
            <td>Subtotal</td>
            <td className="num">{fmt(sale.subtotal)}</td>
          </tr>
          {sale.discountTotal > 0 && (
            <tr>
              <td>Discounts</td>
              <td className="num">−{fmt(sale.discountTotal)}</td>
            </tr>
          )}
          <tr>
            <td>
              {b.taxLabel}
              {sale.pricesIncludeTax ? ' (included)' : ''}
            </td>
            <td className="num">{fmt(sale.taxTotal)}</td>
          </tr>
          <tr className="receipt-total">
            <td>Total</td>
            <td className="num">{fmt(sale.total)}</td>
          </tr>
          {sale.payments.map((p) => (
            <tr key={p.id}>
              <td>
                {paymentLabels[p.method]}
                {p.reference ? ` (${p.reference})` : ''}
              </td>
              <td className="num">{fmt(p.amountTendered)}</td>
            </tr>
          ))}
          <tr>
            <td>Amount paid</td>
            <td className="num">{fmt(sale.amountTendered)}</td>
          </tr>
          <tr>
            <td>Change</td>
            <td className="num">{fmt(sale.changeDue)}</td>
          </tr>
          {sale.refundedTotal > 0 && (
            <tr>
              <td>Refunded</td>
              <td className="num">−{fmt(sale.refundedTotal)}</td>
            </tr>
          )}
        </tbody>
      </table>
      {b.receiptFooter && <div className="receipt-foot">{b.receiptFooter}</div>}
    </div>
  );
}

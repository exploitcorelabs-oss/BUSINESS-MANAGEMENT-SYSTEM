// Sale arithmetic in integer cents with BigInt, matching the server's HALF_UP rounding,
// so the total shown at checkout is the total the server records.

export function toCents(amount: number | string): number {
  const s = typeof amount === 'number' ? amount.toFixed(2) : amount.trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return NaN;
  const negative = s.startsWith('-');
  const [whole, frac = ''] = s.replace('-', '').split('.');
  const cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return negative ? -cents : cents;
}

export function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

/** Tax rate percentage with up to three decimals, as thousandths of a percent. */
function rateMilli(ratePercent: number): bigint {
  return BigInt(Math.round(ratePercent * 1000));
}

/** Rounds num/den (both positive) half up. */
function divHalfUp(num: bigint, den: bigint): bigint {
  return (2n * num + den) / (2n * den);
}

export function taxOnNet(netCents: number, ratePercent: number): number {
  if (netCents <= 0 || ratePercent === 0) return 0;
  return Number(divHalfUp(BigInt(netCents) * rateMilli(ratePercent), 100000n));
}

export function taxInGross(grossCents: number, ratePercent: number): number {
  if (grossCents <= 0 || ratePercent === 0) return 0;
  const r = rateMilli(ratePercent);
  return Number(divHalfUp(BigInt(grossCents) * r, 100000n + r));
}

export interface CartLineInput {
  unitPrice: number; // currency units, e.g. 2.5
  quantity: number;
  discount: number; // currency units for the whole line
  taxRate: number; // percent
}

export interface LineTotals {
  grossCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
}

export function lineTotals(line: CartLineInput, pricesIncludeTax: boolean): LineTotals {
  const grossCents = toCents(line.unitPrice) * line.quantity;
  const discountCents = Math.min(Math.max(toCents(line.discount || 0) || 0, 0), grossCents);
  const net = grossCents - discountCents;
  if (pricesIncludeTax) {
    return { grossCents, discountCents, taxCents: taxInGross(net, line.taxRate), totalCents: net };
  }
  const tax = taxOnNet(net, line.taxRate);
  return { grossCents, discountCents, taxCents: tax, totalCents: net + tax };
}

export function cartTotals(lines: CartLineInput[], pricesIncludeTax: boolean) {
  return lines.reduce(
    (acc, l) => {
      const t = lineTotals(l, pricesIncludeTax);
      acc.subtotalCents += t.grossCents;
      acc.discountCents += t.discountCents;
      acc.taxCents += t.taxCents;
      acc.totalCents += t.totalCents;
      return acc;
    },
    { subtotalCents: 0, discountCents: 0, taxCents: 0, totalCents: 0 },
  );
}

export interface PaymentInput {
  method: 'CASH' | 'CARD' | 'MOBILE_MONEY' | 'BANK' | 'CREDIT';
  amountCents: number;
}

/** Mirrors the server's payment rules so the Complete Sale button is only enabled when the server will accept it. */
export function paymentStatus(totalCents: number, payments: PaymentInput[]) {
  const tendered = payments.reduce((s, p) => s + (p.amountCents > 0 ? p.amountCents : 0), 0);
  const nonCash = payments.filter((p) => p.method !== 'CASH').reduce((s, p) => s + Math.max(p.amountCents, 0), 0);
  const remaining = Math.max(totalCents - tendered, 0);
  const change = Math.max(tendered - totalCents, 0);
  let error: string | null = null;
  if (payments.some((p) => !(p.amountCents > 0))) error = 'Enter an amount for every payment';
  else if (nonCash > totalCents) error = 'Only cash can be more than the amount due';
  else if (change > 0 && nonCash === totalCents) error = 'Other payments already cover the total; remove the cash';
  const ok = error === null && tendered >= totalCents && (payments.length > 0 || totalCents === 0);
  return { tendered, remaining, change, error, ok };
}

/** An amount as it is put into an input: "12500", or "12500.50" when there are cents. */
export function inputAmount(amount: number): string {
  return amount.toFixed(2).replace('.00', '');
}

import type { Business, MovementType, PaymentMethod, SaleStatus } from '../api/types';
import { dateLocale } from '../i18n/core';

export function formatMoney(amount: number | undefined | null, currency: string): string {
  if (amount === undefined || amount === null || Number.isNaN(amount)) return '–';
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export function formatDateTime(iso: string | undefined, timeZone: string): string {
  if (!iso) return '–';
  try {
    return new Intl.DateTimeFormat(dateLocale(), { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

/** Today's date (YYYY-MM-DD) in the business timezone. */
export function todayIn(timeZone: string, offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export function firstOfMonthIn(timeZone: string): string {
  return todayIn(timeZone).slice(0, 8) + '01';
}

// Labels are English; show them through t(), which translates them.
export const paymentLabels: Record<PaymentMethod, string> = {
  CASH: 'Cash',
  CARD: 'Card',
  MOBILE_MONEY: 'Mobile money',
  CREDIT: 'Credit (pay later)',
};

/** Methods that settle money now; CREDIT puts the amount on a customer's account. */
export const immediateMethods: PaymentMethod[] = ['CASH', 'CARD', 'MOBILE_MONEY'];

export const statusLabels: Record<SaleStatus, string> = {
  COMPLETED: 'Completed',
  PARTIALLY_REFUNDED: 'Partly refunded',
  REFUNDED: 'Refunded',
};

export const movementLabels: Record<MovementType, string> = {
  INITIAL: 'Opening stock',
  SALE: 'Sale',
  REFUND: 'Return',
  RECEIVE: 'Received',
  ADJUSTMENT: 'Adjustment',
};

export function money(business: Business | null | undefined) {
  const currency = business?.currency ?? 'USD';
  return (amount: number | undefined | null) => formatMoney(amount, currency);
}

/** A UUID for idempotency keys; crypto.randomUUID needs a secure context, so fall back for LAN http. */
export function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto && window.isSecureContext) {
    return crypto.randomUUID();
  }
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

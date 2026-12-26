import type { Business, MovementType, PaymentMethod, SaleStatus } from '../api/types';
import { dateLocale } from '../i18n/core';
import { defaultCurrency } from './options';

/** "TSh 12,500", the way it is written in Tanzania. Cents are not used there, so they show only when an amount has them. */
function formatShillings(amount: number): string {
  const digits = Number.isInteger(Math.round(amount * 100) / 100) ? 0 : 2;
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'TZS', minimumFractionDigits: digits, maximumFractionDigits: digits })
    .formatToParts(amount)
    .map((p) => (p.type === 'currency' ? 'TSh' : p.value))
    .join('');
}

export function formatMoney(amount: number | undefined | null, currency: string): string {
  if (amount === undefined || amount === null || Number.isNaN(amount)) return '–';
  try {
    if (currency === 'TZS') return formatShillings(amount);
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

/** A calendar date (YYYY-MM-DD, no time) in the reader's format. */
export function formatDate(iso: string | undefined | null, style: 'medium' | 'short' = 'medium'): string {
  if (!iso) return '';
  const d = new Date(iso.slice(0, 10) + 'T00:00:00Z');
  const opts: Intl.DateTimeFormatOptions = style === 'medium' ? { dateStyle: 'medium' } : { day: 'numeric', month: 'short' };
  return new Intl.DateTimeFormat(dateLocale(), { ...opts, timeZone: 'UTC' }).format(d);
}

export function formatMonth(iso: string | undefined): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat(dateLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso.slice(0, 7) + '-01T00:00:00Z'));
}

export function formatTime(iso: string | undefined, timeZone: string): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat(dateLocale(), { timeStyle: 'short', timeZone }).format(new Date(iso));
}

/** Moves a YYYY-MM-DD date by whole days. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
}

/** The YYYY-MM-DD date of a moment in a timezone. */
export function dayIn(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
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
  BANK: 'Bank transfer',
  CREDIT: 'Credit (pay later)',
};

/** The methods this business accepts that settle money now; CREDIT puts the amount on a customer's account. */
export function moneyMethods(business: Business): PaymentMethod[] {
  return business.paymentMethods.length > 0 ? business.paymentMethods : ['CASH'];
}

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
  TRANSFER_OUT: 'Sent to another branch',
  TRANSFER_IN: 'Received from another branch',
  PURCHASE_RETURN: 'Returned to supplier',
};

/** Short figures for chart axes: 12K, 3.4M. */
export function compactNumber(n: number): string {
  return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}

export function formatNumber(n: number | undefined | null): string {
  return n === undefined || n === null ? '' : new Intl.NumberFormat().format(n);
}

export function money(business: Business | null | undefined) {
  const currency = business?.currency ?? defaultCurrency;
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

/** The calendar day of a moment, in the business's timezone. */
export function formatDay(iso: string | undefined | null, timeZone: string): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat(dateLocale(), { dateStyle: 'medium', timeZone }).format(new Date(iso));
}

/** What a new business starts with. */
export const defaultCurrency = 'TZS';

export const currencies = [
  'TZS', 'KES', 'UGX', 'USD', 'EUR', 'GBP', 'RWF', 'NGN', 'GHS', 'ZAR', 'XOF', 'XAF', 'EGP', 'MAD', 'ETB',
  'ZMW', 'MWK', 'INR', 'PKR', 'BDT', 'PHP', 'IDR', 'MYR', 'AED', 'SAR', 'CAD', 'AUD', 'BRL', 'MXN', 'JPY', 'CNY',
];

/** The code people know from price tags, with the official one next to it where they differ. */
export function currencyName(code: string): string {
  return code === 'TZS' ? 'TSh (TZS)' : code;
}

export function timezones(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  const list = intl.supportedValuesOf?.('timeZone') ?? [];
  return list.includes('UTC') ? list : ['UTC', ...list];
}

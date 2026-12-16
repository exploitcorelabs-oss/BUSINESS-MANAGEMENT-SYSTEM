export const currencies = [
  'USD', 'EUR', 'GBP', 'KES', 'UGX', 'TZS', 'RWF', 'NGN', 'GHS', 'ZAR', 'XOF', 'XAF', 'EGP', 'MAD', 'ETB',
  'ZMW', 'MWK', 'INR', 'PKR', 'BDT', 'PHP', 'IDR', 'MYR', 'AED', 'SAR', 'CAD', 'AUD', 'BRL', 'MXN', 'JPY', 'CNY',
];

export function timezones(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  const list = intl.supportedValuesOf?.('timeZone') ?? [];
  return list.includes('UTC') ? list : ['UTC', ...list];
}

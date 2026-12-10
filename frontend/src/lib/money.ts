/** Display currency (docs/assumptions.md AMB price): one code from configuration, INR by default. */
export const CURRENCY: string = (import.meta.env['VITE_CURRENCY'] as string | undefined) ?? 'INR';

/** Formats an API amount string ("49.90") for display. Never used for calculations. */
export function formatMoney(amount: string, currency = CURRENCY, locale?: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(amount));
}

function toCents(amount: string): bigint {
  const [whole = '0', fraction = ''] = amount.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
}

/**
 * price x tickets as a two-decimal string, computed in whole cents. Only for the booking
 * preview: the booking's real total is the one the server returns.
 */
export function estimateTotal(price: string, tickets: number): string {
  const cents = toCents(price) * BigInt(tickets);
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;
}

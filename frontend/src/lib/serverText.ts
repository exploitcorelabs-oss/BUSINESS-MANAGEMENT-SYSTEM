type T = (text: string, params?: Record<string, string | number>) => string;

/** Reasons the server writes itself, such as "Received on PO-000001 from Crown Paints". Reasons people typed are left alone. */
export function reasonText(t: T, reason: string | undefined | null): string {
  if (!reason) return '';
  let m = /^Received on (PO-\d+) from (.+)$/.exec(reason);
  if (m) return t('Received on {number} from {name}', { number: m[1], name: m[2] });
  m = /^Returned on (RF-\d+)$/.exec(reason);
  if (m) return t('Returned on {number}', { number: m[1] });
  return reason === 'Opening stock' ? t('Opening stock') : reason;
}

/** The description of a journal entry. For an expense it starts with the kind of expense. */
export function memoText(t: T, entry: { memo?: string; sourceType: string }): string {
  return (entry.memo ?? '')
    .split(' · ')
    .map((part, i) => (i === 0 && entry.sourceType.startsWith('EXPENSE') ? t(part) : reasonText(t, part)))
    .join(' · ');
}

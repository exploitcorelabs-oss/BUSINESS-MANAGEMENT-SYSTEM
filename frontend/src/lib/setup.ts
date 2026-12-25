import type { ModuleKey } from '../api/types';

/** What each kind of business usually needs first. Everything stays one switch away in Settings. */
export function suggestedModules(type: string, size: string): ModuleKey[] {
  const set = new Set<ModuleKey>(['POS', 'EXPENSES', 'ACCOUNTING']);
  if (type !== 'SERVICES' && type !== 'SALON') set.add('INVENTORY');
  if (['SUPERMARKET', 'WHOLESALE', 'PHARMACY', 'ELECTRONICS', 'HARDWARE', 'MANUFACTURING', 'RESTAURANT', 'FASHION'].includes(type)) set.add('PURCHASING');
  if (['WHOLESALE', 'SERVICES', 'HARDWARE', 'MANUFACTURING', 'ELECTRONICS', 'OTHER'].includes(type)) set.add('INVOICING');
  if (['SERVICES', 'SALON', 'WHOLESALE', 'MANUFACTURING'].includes(type)) set.add('CRM');
  if (type === 'SERVICES') set.delete('POS');
  if (size !== 'SOLO') set.add('HR');
  if (size === 'MEDIUM' || size === 'LARGE') (['BRANCHES', 'PURCHASING', 'INVOICING', 'CRM'] as ModuleKey[]).forEach((m) => set.add(m));
  return [...set];
}

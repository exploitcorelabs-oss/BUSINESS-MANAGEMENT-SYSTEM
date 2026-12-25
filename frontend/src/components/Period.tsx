import { useState } from 'react';
import { useBusiness } from '../auth/AuthContext';
import { useT } from '../i18n/I18nProvider';
import { addDays, todayIn } from '../lib/format';
import { Segment } from './ui';

export type PeriodKey = 'today' | 'week' | 'month' | 'quarter' | 'year' | 'custom';
export interface Period {
  key: PeriodKey;
  from: string;
  to: string;
}

export function periodDates(key: PeriodKey, today: string): { from: string; to: string } {
  const month = Number(today.slice(5, 7));
  switch (key) {
    case 'week': {
      const weekday = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7; // Monday is 0
      return { from: addDays(today, -weekday), to: today };
    }
    case 'month':
      return { from: today.slice(0, 8) + '01', to: today };
    case 'quarter':
      return { from: `${today.slice(0, 5)}${String(month - ((month - 1) % 3)).padStart(2, '0')}-01`, to: today };
    case 'year':
      return { from: today.slice(0, 5) + '01-01', to: today };
    default:
      return { from: today, to: today };
  }
}

/** Period state that starts at the business's own date, not the device's. */
export function usePeriod(initial: PeriodKey) {
  const today = todayIn(useBusiness().timezone);
  return useState<Period>(() => ({ key: initial, ...periodDates(initial, today) }));
}

export function PeriodPicker({ value, onChange, keys = ['today', 'week', 'month', 'quarter', 'custom'] }: { value: Period; onChange: (p: Period) => void; keys?: PeriodKey[] }) {
  const t = useT();
  const today = todayIn(useBusiness().timezone);
  const names: Record<PeriodKey, string> = { today: t('Today'), week: t('This week'), month: t('This month'), quarter: t('This quarter'), year: t('This year'), custom: t('Custom') };
  return (
    <span className="period">
      <Segment label={t('Period')} value={value.key} onChange={(key) => onChange({ key, ...(key === 'custom' ? { from: value.from, to: value.to } : periodDates(key, today)) })} items={keys.map((k) => [k, names[k]])} />
      {value.key === 'custom' && (
        <span className="inline">
          <input type="date" aria-label={t('From')} value={value.from} max={value.to} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} />
          <span className="muted">{t('to')}</span>
          <input type="date" aria-label={t('To')} value={value.to} min={value.from} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} />
        </span>
      )}
    </span>
  );
}

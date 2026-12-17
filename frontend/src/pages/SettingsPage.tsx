import { useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage } from '../api/client';
import type { Business } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import { ErrorBanner, Field } from '../components/ui';
import { useT } from '../i18n/I18nProvider';
import { currencies, timezones } from '../lib/options';

export default function SettingsPage() {
  const business = useBusiness();
  const { setBusiness } = useAuth();
  const t = useT();
  const [form, setForm] = useState({ ...business, taxNumber: business.taxNumber ?? '', address: business.address ?? '', phone: business.phone ?? '', receiptFooter: business.receiptFooter ?? '' });
  const [error, setError] = useState<ApiError | string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => (setForm({ ...form, [k]: e.target.value }), setSaved(false));
  const flag = (k: 'pricesIncludeTax' | 'allowNegativeStock' | 'discountsEnabled' | 'requireOpenShift') => (e: { target: { checked: boolean } }) =>
    (setForm({ ...form, [k]: e.target.checked }), setSaved(false));
  const fe = (f: string) => (error instanceof ApiError ? error.fieldError(f) : undefined);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const b = await api.put<Business>('/api/business', form);
      setBusiness(b);
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="page-head">
        <h1>{t('Business settings')}</h1>
      </div>
      <form className="card form narrow" onSubmit={submit}>
        <ErrorBanner message={error instanceof ApiError ? error.message : error} />
        {saved && <div className="alert alert-ok">{t('Settings saved.')}</div>}
        <Field label={t('Business name')} error={fe('name')}>
          <input value={form.name} onChange={set('name')} required maxLength={200} />
        </Field>
        <div className="grid-2">
          <Field label={t('Currency')} error={fe('currency')} hint={t('Changing it does not convert past amounts')}>
            <select value={form.currency} onChange={set('currency')}>
              {(currencies.includes(form.currency) ? currencies : [form.currency, ...currencies]).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label={t('Timezone')} error={fe('timezone')} hint={t('Used for dates on screens, receipts and reports')}>
            <select value={form.timezone} onChange={set('timezone')}>
              {timezones().map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          </Field>
        </div>
        <h2>{t('Tax')}</h2>
        <div className="grid-3">
          <Field label={t('Tax name')} error={fe('taxLabel')} hint={t('“Tax” shows as “Kodi” in Swahili; other names are printed as typed.')}>
            <input value={form.taxLabel} onChange={set('taxLabel')} required maxLength={30} />
          </Field>
          <Field label={t('Default rate % for new products')} error={fe('defaultTaxRate')}>
            <input type="number" min={0} max={100} step="0.001" value={form.defaultTaxRate} onChange={set('defaultTaxRate')} required />
          </Field>
          <Field label={t('Tax registration number')} error={fe('taxNumber')}>
            <input value={form.taxNumber} onChange={set('taxNumber')} maxLength={60} />
          </Field>
        </div>
        <label className="check">
          <input type="checkbox" checked={form.pricesIncludeTax} onChange={flag('pricesIncludeTax')} /> {t('Selling prices already include tax')}
        </label>
        <h2>{t('Selling')}</h2>
        <label className="check">
          <input type="checkbox" checked={form.discountsEnabled} onChange={flag('discountsEnabled')} /> {t('Allow line discounts at checkout')}
        </label>
        <label className="check">
          <input type="checkbox" checked={form.allowNegativeStock} onChange={flag('allowNegativeStock')} /> {t('Allow selling more than the recorded stock (stock can go negative)')}
        </label>
        <label className="check">
          <input type="checkbox" checked={!!form.requireOpenShift} onChange={flag('requireOpenShift')} />{' '}
          {t('Staff must open a cash drawer shift before they can sell')}
        </label>
        <h2>{t('Receipts')}</h2>
        <div className="grid-2">
          <Field label={t('Receipt number prefix')} error={fe('receiptPrefix')}>
            <input value={form.receiptPrefix} onChange={set('receiptPrefix')} required maxLength={10} />
          </Field>
          <Field label={t('Phone')} error={fe('phone')}>
            <input value={form.phone} onChange={set('phone')} maxLength={50} />
          </Field>
        </div>
        <Field label={t('Address')} error={fe('address')}>
          <input value={form.address} onChange={set('address')} maxLength={300} />
        </Field>
        <Field label={t('Receipt footer')} error={fe('receiptFooter')}>
          <input value={form.receiptFooter} onChange={set('receiptFooter')} maxLength={300} />
        </Field>
        <div className="actions">
          <button className="btn btn-primary" disabled={busy}>
            {busy ? t('Saving…') : t('Save settings')}
          </button>
        </div>
      </form>
    </div>
  );
}

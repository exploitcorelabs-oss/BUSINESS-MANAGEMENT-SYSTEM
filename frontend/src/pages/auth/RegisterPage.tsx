import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import type { LoginResponse } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { Alert, ErrorBanner, Field, PasswordInput, useSave } from '../../components/ui';
import { useI18n } from '../../i18n/I18nProvider';
import { currencies, timezones } from '../../lib/options';
import AuthLayout from './AuthLayout';

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const zoneCurrency: Record<string, string> = {
  'Africa/Nairobi': 'KES', 'Africa/Dar_es_Salaam': 'TZS', 'Africa/Kampala': 'UGX', 'Africa/Kigali': 'RWF', 'Africa/Lagos': 'NGN',
  'Africa/Accra': 'GHS', 'Africa/Johannesburg': 'ZAR', 'Africa/Addis_Ababa': 'ETB', 'Africa/Lusaka': 'ZMW', 'Africa/Cairo': 'EGP',
  'Europe/London': 'GBP', 'Asia/Kolkata': 'INR', 'Asia/Dubai': 'AED',
};

export default function RegisterPage() {
  const { signIn } = useAuth();
  const { t, lang } = useI18n();
  const [open, setOpen] = useState<boolean | null>(null);
  const [form, setForm] = useState({ businessName: '', ownerName: '', email: '', password: '', currency: zoneCurrency[zone] ?? 'USD', timezone: zone });
  const save = useSave();
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  useEffect(() => {
    api.get<{ registrationEnabled: boolean }>('/api/auth/config').then((c) => setOpen(c.registrationEnabled), () => setOpen(true));
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save.run(async () => signIn(await api.post<LoginResponse>('/api/auth/register', { ...form, language: lang }), true));
  };
  const foot = (
    <>
      {t('Already have an account?')} <Link to="/">{t('Sign in')}</Link>
    </>
  );

  if (open === false) {
    return (
      <AuthLayout title={t('Registration is closed')} foot={foot}>
        <Alert tone="info">{t('New businesses cannot register here at the moment. Ask whoever runs this system for an account.')}</Alert>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout wide title={t('Set up your business')} lead={t('It takes a minute. You can change everything later in Settings.')} foot={foot}>
      <form className="form" onSubmit={submit}>
        <ErrorBanner message={save.message} />
        <div className="grid-2">
          <Field label={t('Business name')} error={save.field('businessName')} span>
            <input value={form.businessName} onChange={set('businessName')} autoComplete="organization" required maxLength={200} autoFocus />
          </Field>
          <Field label={t('Currency')} error={save.field('currency')}>
            <select value={form.currency} onChange={set('currency')}>
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label={t('Timezone')} error={save.field('timezone')}>
            <select value={form.timezone} onChange={set('timezone')}>
              {[...new Set([zone, ...timezones()])].map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          </Field>
          <Field label={t('Your name')} error={save.field('ownerName')}>
            <input value={form.ownerName} onChange={set('ownerName')} autoComplete="name" required maxLength={150} />
          </Field>
          <Field label={t('Email')} error={save.field('email')}>
            <input type="email" value={form.email} onChange={set('email')} autoComplete="email" required maxLength={254} />
          </Field>
          <Field label={t('Password')} error={save.field('password')} hint={t('At least 8 characters')} span>
            <PasswordInput value={form.password} onChange={(password) => setForm({ ...form, password })} autoComplete="new-password" minLength={8} />
          </Field>
        </div>
        <button className="btn btn-primary btn-block" disabled={save.busy}>
          {save.busy ? t('Creating…') : t('Create account')}
        </button>
      </form>
    </AuthLayout>
  );
}

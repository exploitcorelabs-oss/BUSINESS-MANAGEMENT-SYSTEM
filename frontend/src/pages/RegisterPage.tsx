import { useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api, ApiError, errorMessage } from '../api/client';
import type { LoginResponse } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { ErrorBanner, Field } from '../components/ui';
import { currencies, timezones } from '../lib/options';

export default function RegisterPage() {
  const { user, signIn } = useAuth();
  const [form, setForm] = useState({
    businessName: '',
    currency: 'USD',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    ownerName: '',
    email: '',
    password: '',
  });
  const [error, setError] = useState<ApiError | string | null>(null);
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/" replace />;

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const fe = (f: string) => (error instanceof ApiError ? error.fieldError(f) : undefined);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      signIn(await api.post<LoginResponse>('/api/auth/register', form));
    } catch (err) {
      setError(err instanceof ApiError ? err : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <form className="card auth-card" onSubmit={submit}>
        <h1>Create your business</h1>
        <ErrorBanner message={error instanceof ApiError ? error.message : error} />
        <Field label="Business name" error={fe('businessName')}>
          <input value={form.businessName} onChange={set('businessName')} required maxLength={200} autoFocus />
        </Field>
        <div className="grid-2">
          <Field label="Currency" error={fe('currency')}>
            <select value={form.currency} onChange={set('currency')}>
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="Timezone" error={fe('timezone')}>
            <select value={form.timezone} onChange={set('timezone')}>
              {timezones().map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Your name" error={fe('ownerName')}>
          <input value={form.ownerName} onChange={set('ownerName')} required maxLength={150} />
        </Field>
        <Field label="Email" error={fe('email')}>
          <input type="email" autoComplete="username" value={form.email} onChange={set('email')} required />
        </Field>
        <Field label="Password" error={fe('password')} hint="At least 8 characters">
          <input type="password" autoComplete="new-password" value={form.password} onChange={set('password')} required minLength={8} maxLength={72} />
        </Field>
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'Creating…' : 'Create business'}
        </button>
        <p className="muted center">
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </form>
    </div>
  );
}

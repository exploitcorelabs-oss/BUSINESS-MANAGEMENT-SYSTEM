import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import type { LoginResponse } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import LanguageSwitch from '../components/LanguageSwitch';
import { ErrorBanner, Field } from '../components/ui';
import { useT } from '../i18n/I18nProvider';

export default function LoginPage() {
  const { user, signIn } = useAuth();
  const t = useT();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [canRegister, setCanRegister] = useState(false);

  useEffect(() => {
    api.get<{ registrationEnabled: boolean }>('/api/auth/config').then((c) => setCanRegister(c.registrationEnabled), () => {});
  }, []);

  if (user) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      signIn(await api.post<LoginResponse>('/api/auth/login', { email, password }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <form className="card auth-card" onSubmit={submit}>
        <div className="auth-lang">
          <LanguageSwitch />
        </div>
        <h1>{t('Sign in')}</h1>
        <ErrorBanner message={error} />
        <Field label={t('Email')}>
          <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </Field>
        <Field label={t('Password')}>
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? t('Signing in…') : t('Sign in')}
        </button>
        {canRegister && (
          <p className="muted center">
            {t('New business?')} <Link to="/register">{t('Create an account')}</Link>
          </p>
        )}
      </form>
    </div>
  );
}

import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import type { LoginResponse } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { ErrorBanner, Field, PasswordInput, useSave } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import AuthLayout from './AuthLayout';

export default function LoginPage() {
  const { signIn } = useAuth();
  const t = useT();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState<string | null>(null);
  const [canRegister, setCanRegister] = useState(false);
  const save = useSave();

  useEffect(() => {
    api.get<{ registrationEnabled: boolean }>('/api/auth/config').then((c) => setCanRegister(c.registrationEnabled), () => {});
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save.run(async () => {
      const res = challenge
        ? await api.post<LoginResponse>('/api/auth/login/2fa', { challenge, code: code.trim() })
        : await api.post<LoginResponse & { challenge?: string }>('/api/auth/login', { email: email.trim(), password, remember });
      if ('challenge' in res && typeof res.challenge === 'string') setChallenge(res.challenge);
      else signIn(res, remember);
    });
  };

  if (challenge) {
    return (
      <AuthLayout title={t('Enter your code')} lead={t('Open your authenticator app and type the 6-digit code for BMS. A recovery code also works.')}>
        <form className="form" onSubmit={submit}>
          <ErrorBanner message={save.message} />
          <Field label={t('Code')}>
            <input className="auth-code" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required maxLength={20} autoFocus />
          </Field>
          <button className="btn btn-primary btn-block" disabled={save.busy}>
            {save.busy ? t('Checking…') : t('Sign in')}
          </button>
          <button type="button" className="btn btn-ghost btn-block" onClick={() => (setChallenge(null), setCode(''), save.setError(null))}>
            {t('Back')}
          </button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={t('Sign in')}
      lead={t('Good to see you again.')}
      foot={
        canRegister && (
          <>
            {t('New business?')} <Link to="/register">{t('Create an account')}</Link>
          </>
        )
      }
    >
      <form className="form" onSubmit={submit}>
        <ErrorBanner message={save.message} />
        <Field label={t('Email or username')}>
          <input autoComplete="username" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </Field>
        <Field label={t('Password')}>
          <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" />
        </Field>
        <div className="auth-row">
          <label className="check">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> {t('Keep me signed in')}
          </label>
          <Link to="/forgot-password">{t('Forgot password?')}</Link>
        </div>
        <button className="btn btn-primary btn-block" disabled={save.busy}>
          {save.busy ? t('Signing in…') : t('Sign in')}
        </button>
      </form>
    </AuthLayout>
  );
}

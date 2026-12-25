import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Alert, ErrorBanner, Field, PasswordInput, Spinner, useSave } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import AuthLayout from './AuthLayout';

export function ForgotPasswordPage() {
  const t = useT();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [emailOn, setEmailOn] = useState(true);
  const save = useSave();
  useEffect(() => {
    api.get<{ emailEnabled: boolean }>('/api/auth/config').then((c) => setEmailOn(c.emailEnabled), () => {});
  }, []);
  const back = <Link to="/">{t('Back to sign in')}</Link>;

  if (!emailOn) {
    return (
      <AuthLayout title={t('Forgot password?')} foot={back}>
        <Alert tone="info">
          {t('This system does not send email yet, so it cannot send you a reset link. Ask the owner of your business to set a new password for you under Settings, Users.')}
        </Alert>
      </AuthLayout>
    );
  }
  if (sent) {
    return (
      <AuthLayout title={t('Check your email')} foot={back}>
        <Alert tone="ok">{t('If {email} belongs to an account, a link to choose a new password is on its way. It works for one hour.', { email })}</Alert>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title={t('Forgot password?')} lead={t('Type your email and we will send you a link to choose a new one.')} foot={back}>
      <form
        className="form"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void save.run(async () => {
            await api.post('/api/auth/forgot-password', { email: email.trim() });
            setSent(true);
          });
        }}
      >
        <ErrorBanner message={save.message} />
        <Field label={t('Email')} error={save.field('email')}>
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </Field>
        <button className="btn btn-primary btn-block" disabled={save.busy}>
          {save.busy ? t('Sending…') : t('Send the link')}
        </button>
      </form>
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const t = useT();
  const { signOut } = useAuth();
  const [params] = useSearchParams();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [done, setDone] = useState(false);
  const save = useSave();
  const back = <Link to="/">{t('Back to sign in')}</Link>;
  if (done) {
    return (
      <AuthLayout title={t('Password changed')} foot={back}>
        <Alert tone="ok">{t('Sign in with your new password. Every other device was signed out.')}</Alert>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title={t('Choose a new password')} foot={back}>
      <form
        className="form"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (password !== again) return save.setError(t('The two passwords are not the same'));
          void save.run(async () => {
            await api.post('/api/auth/reset-password', { token: params.get('token') ?? '', password });
            signOut();
            setDone(true);
          });
        }}
      >
        <ErrorBanner message={save.message} />
        <Field label={t('New password')} hint={t('At least 8 characters')} error={save.field('password')}>
          <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" minLength={8} autoFocus />
        </Field>
        <Field label={t('New password again')}>
          <PasswordInput value={again} onChange={setAgain} autoComplete="new-password" minLength={8} />
        </Field>
        <button className="btn btn-primary btn-block" disabled={save.busy}>
          {save.busy ? t('Saving…') : t('Change password')}
        </button>
      </form>
    </AuthLayout>
  );
}

export function VerifyEmailPage() {
  const t = useT();
  const { user, setUser } = useAuth();
  const [params] = useSearchParams();
  const [state, setState] = useState<'busy' | 'ok' | string>('busy');
  const started = useRef(false); // the link works once, so it must be sent once
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    api.post('/api/auth/verify-email', { token: params.get('token') ?? '' }).then(
      () => (setState('ok'), user && setUser({ ...user, emailVerified: true })),
      (e) => setState(errorMessage(e)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <AuthLayout title={t('Email confirmation')} foot={<Link to="/">{user ? t('Go to the app') : t('Back to sign in')}</Link>}>
      {state === 'busy' ? <Spinner /> : state === 'ok' ? <Alert tone="ok">{t('Your email address is confirmed.')}</Alert> : <ErrorBanner message={state} />}
    </AuthLayout>
  );
}

import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api/client';
import LanguageSwitch from '../components/LanguageSwitch';
import { ErrorBanner, Field } from '../components/ui';
import { useT } from '../i18n/I18nProvider';

export default function AccountPage() {
  const t = useT();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setDone(false);
    try {
      await api.post('/api/auth/change-password', { currentPassword: current, newPassword: next });
      setDone(true);
      setCurrent('');
      setNext('');
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <div>
      <div className="page-head">
        <h1>{t('My account')}</h1>
      </div>
      <div className="card form narrow">
        <h2>{t('Language')}</h2>
        <p className="muted">{t('Screens, receipts and messages use this language. It is saved to your account.')}</p>
        <div>
          <LanguageSwitch />
        </div>
      </div>
      <form className="card form narrow" onSubmit={submit}>
        <h2>{t('Change password')}</h2>
        <ErrorBanner message={error} />
        {done && <div className="alert alert-ok">{t('Password changed.')}</div>}
        <Field label={t('Current password')}>
          <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        </Field>
        <Field label={t('New password')} hint={t('At least 8 characters')}>
          <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={8} maxLength={72} />
        </Field>
        <div className="actions">
          <button className="btn btn-primary">{t('Change password')}</button>
        </div>
      </form>
    </div>
  );
}

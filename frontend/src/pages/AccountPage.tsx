import { useEffect, useState } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router-dom';
import { api } from '../api/client';
import type { LoginResponse, User } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import Icon, { type IconName } from '../components/Icon';
import LanguageSwitch from '../components/LanguageSwitch';
import { noticeKinds } from '../components/Notifications';
import { Alert, ErrorBanner, Field, FormModal, Modal, PageHead, PasswordInput, StatusPill, Switch, useSave, useToast } from '../components/ui';
import { useT } from '../i18n/I18nProvider';
import { roleLabels } from '../lib/labels';
import { qrSvg } from '../lib/qr';

// Labels are English; shown through t().
export const accountSections: { path: string; label: string; icon: IconName }[] = [
  { path: 'profile', label: 'Profile', icon: 'person' },
  { path: 'security', label: 'Password and security', icon: 'shield' },
  { path: 'notifications', label: 'Notifications', icon: 'bell' },
];

export default function AccountPage() {
  const t = useT();
  return (
    <div>
      <PageHead title={t('My account')} />
      <div className="settings">
        <nav className="setting-nav" aria-label={t('My account')}>
          {accountSections.map((s) => (
            <NavLink key={s.path} to={`/account/${s.path}`}>
              <Icon name={s.icon} size={17} /> {t(s.label)}
            </NavLink>
          ))}
        </nav>
        <div>
          <Routes>
            <Route path="profile" element={<Profile />} />
            <Route path="security" element={<Security />} />
            <Route path="notifications" element={<Preferences />} />
            <Route path="*" element={<Navigate to="/account/profile" replace />} />
          </Routes>
        </div>
      </div>
    </div>
  );
}

function Profile() {
  const t = useT();
  const toast = useToast();
  const { user, setUser } = useAuth();
  const [form, setForm] = useState({ fullName: user!.fullName, username: user!.username ?? '' });
  const save = useSave();
  const verify = useSave();
  return (
    <div className="stack narrow">
      <form
        className="card form"
        onSubmit={(e) => {
          e.preventDefault();
          void save.run(async () => {
            setUser(await api.put<User>('/api/auth/me', { fullName: form.fullName, username: form.username.trim() || null }));
            toast(t('Saved'));
          });
        }}
      >
        <h2>{t('Profile')}</h2>
        <ErrorBanner message={save.message} />
        <Field label={t('Full name')} error={save.field('fullName')}>
          <input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required maxLength={150} autoComplete="name" />
        </Field>
        <Field label={t('Username')} optional error={save.field('username')} hint={t('A short name to sign in with instead of the email.')}>
          <input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} maxLength={40} autoComplete="username" />
        </Field>
        <dl className="kv">
          <dt>{t('Email')}</dt>
          <dd>
            {user!.email} {user!.emailVerified ? <StatusPill tone="ok">{t('Confirmed')}</StatusPill> : <StatusPill tone="warn">{t('Not confirmed')}</StatusPill>}
          </dd>
          <dt>{t('Role')}</dt>
          <dd>{t(roleLabels[user!.role])}</dd>
        </dl>
        {!user!.emailVerified && (
          <p style={{ marginTop: '0.6rem' }}>
            <button
              type="button"
              className="btn btn-small"
              disabled={verify.busy}
              onClick={() =>
                verify.run(async () => {
                  await api.post('/api/auth/resend-verification');
                  toast(t('Email sent. Open the link in it to confirm your address.'));
                })
              }
            >
              {t('Send the confirmation email again')}
            </button>
          </p>
        )}
        <ErrorBanner message={verify.message} />
        <div className="actions">
          <button className="btn btn-primary" disabled={save.busy}>
            {save.busy ? t('Saving…') : t('Save changes')}
          </button>
        </div>
      </form>
      <section className="card">
        <h2>{t('Language')}</h2>
        <p className="muted" style={{ marginBottom: '0.7rem' }}>
          {t('Screens, receipts and messages use this language. It is saved to your account.')}
        </p>
        <LanguageSwitch />
      </section>
    </div>
  );
}

function Security() {
  const t = useT();
  const toast = useToast();
  const { user, setUser, signIn } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [disabling, setDisabling] = useState(false);
  const save = useSave();
  const start = useSave();
  return (
    <div className="stack narrow">
      <form
        className="card form"
        onSubmit={(e) => {
          e.preventDefault();
          void save.run(async () => {
            // Every other device is signed out; this one goes on with the new sign-in.
            signIn(await api.post<LoginResponse>('/api/auth/change-password', { currentPassword: current, newPassword: next }), !!localStorage.getItem('bms.token'));
            setCurrent('');
            setNext('');
            toast(t('Password changed. Other devices are signed out.'));
          });
        }}
      >
        <h2>{t('Change password')}</h2>
        <ErrorBanner message={save.message} />
        <Field label={t('Current password')} error={save.field('currentPassword')}>
          <PasswordInput value={current} onChange={setCurrent} autoComplete="current-password" />
        </Field>
        <Field label={t('New password')} hint={t('At least 8 characters')} error={save.field('newPassword')}>
          <PasswordInput value={next} onChange={setNext} autoComplete="new-password" minLength={8} />
        </Field>
        <div className="actions">
          <button className="btn btn-primary" disabled={save.busy}>
            {save.busy ? t('Saving…') : t('Change password')}
          </button>
        </div>
      </form>
      <section className="card">
        <div className="card-head">
          <h2>{t('Two-step sign-in')}</h2>
          {user!.twoFactorEnabled ? <StatusPill tone="ok">{t('On')}</StatusPill> : <StatusPill tone="muted">{t('Off')}</StatusPill>}
        </div>
        <p className="muted">{t('After your password, BMS asks for a code from an app on your phone, such as Google Authenticator. Someone who learns your password still cannot get in.')}</p>
        <ErrorBanner message={start.message} />
        <div className="actions">
          {user!.twoFactorEnabled ? (
            <button className="btn" onClick={() => setDisabling(true)}>
              {t('Turn off')}
            </button>
          ) : (
            <button className="btn btn-primary" disabled={start.busy} onClick={() => start.run(async () => setSetup(await api.post('/api/auth/2fa/setup')))}>
              {t('Set up')}
            </button>
          )}
        </div>
      </section>
      {setup && (
        <SetupTwoFactor
          setup={setup}
          onClose={() => setSetup(null)}
          onDone={(recovery) => {
            setSetup(null);
            setCodes(recovery);
            setUser({ ...user!, twoFactorEnabled: true });
          }}
        />
      )}
      {codes && (
        <Modal title={t('Keep these recovery codes')} onClose={() => setCodes(null)}>
          <p>{t('Each code signs you in once if you lose your phone. They are shown only now, so print them or write them down.')}</p>
          <div className="print-sheet">
            <ul className="mono recovery-codes">
              {codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
          <div className="actions">
            <button className="btn" onClick={() => window.print()}>
              <Icon name="print" size={16} /> {t('Print')}
            </button>
            <button className="btn btn-primary" onClick={() => setCodes(null)}>
              {t('I have saved them')}
            </button>
          </div>
        </Modal>
      )}
      {disabling && (
        <FormModal
          title={t('Turn off two-step sign-in')}
          submitLabel={t('Turn off')}
          danger
          fields={[{ name: 'password', label: t('Your password'), type: 'password', required: true }]}
          onClose={() => setDisabling(false)}
          onSubmit={async (v) => {
            await api.post('/api/auth/2fa/disable', v);
            setDisabling(false);
            setUser({ ...user!, twoFactorEnabled: false });
            toast(t('Two-step sign-in is off'));
          }}
        />
      )}
    </div>
  );
}

function SetupTwoFactor({ setup, onClose, onDone }: { setup: { secret: string; uri: string }; onClose: () => void; onDone: (codes: string[]) => void }) {
  const t = useT();
  const [picture, setPicture] = useState<string | null>(null);
  useEffect(() => {
    qrSvg(setup.uri).then((svg) => setPicture('data:image/svg+xml;utf8,' + encodeURIComponent(svg)), () => {});
  }, [setup.uri]);
  return (
    <FormModal
      title={t('Set up two-step sign-in')}
      submitLabel={t('Turn on')}
      intro={
        <>
          <p>{t('1. Scan this with your authenticator app, or type the key in by hand.')}</p>
          <div className="qr">{picture && <img src={picture} alt={t('QR code for the authenticator app')} width={180} height={180} />}</div>
          <p className="mono" style={{ wordBreak: 'break-all', textAlign: 'center' }}>
            {setup.secret.replace(/(.{4})/g, '$1 ')}
          </p>
          <p style={{ marginTop: '0.8rem' }}>{t('2. Enter the 6-digit code the app shows.')}</p>
        </>
      }
      fields={[{ name: 'code', label: t('Code'), required: true, maxLength: 7 }]}
      onClose={onClose}
      onSubmit={async (v) => onDone((await api.post<{ recoveryCodes: string[] }>('/api/auth/2fa/enable', v)).recoveryCodes)}
    />
  );
}

function Preferences() {
  const t = useT();
  const { user, setUser } = useAuth();
  const save = useSave();
  const muted = user!.mutedNotifications;
  const set = (kind: string, on: boolean) => {
    const next = on ? muted.filter((k) => k !== kind) : [...muted, kind];
    void save.run(async () => {
      await api.put('/api/notifications/preferences', { muted: next });
      setUser({ ...user!, mutedNotifications: next });
    });
  };
  return (
    <section className="card narrow">
      <h2>{t('Notifications')}</h2>
      <p className="muted">{t('Choose what the bell at the top tells you about. You only see what your role allows.')}</p>
      <ErrorBanner message={save.message} />
      {Object.entries(noticeKinds).map(([kind, label]) => (
        <Switch key={kind} label={t(label)} checked={!muted.includes(kind)} disabled={save.busy} onChange={(on) => set(kind, on)} />
      ))}
      <Alert tone="info">{t('Notifications are shown inside BMS. They are not sent by email or SMS yet.')}</Alert>
    </section>
  );
}

import { useState } from 'react';
import { api } from '../../api/client';
import type { Branch, Role, User } from '../../api/types';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import { ConfirmModal, DataState, DataTable, FormModal, StatusPill, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDateTime } from '../../lib/format';
import { optionsOf, roleLabels, roleTexts } from '../../lib/labels';
import { useAsync } from '../../lib/useAsync';

export default function UsersSection() {
  const t = useT();
  const toast = useToast();
  const business = useBusiness();
  const { user: me } = useAuth();
  const users = useAsync(() => api.get<User[]>('/api/users'), []);
  const branches = useAsync(() => api.get<Branch[]>('/api/branches', { all: true }), []);
  const [editing, setEditing] = useState<User | 'new' | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'password' | '2fa'; user: User } | null>(null);
  const user = editing === 'new' ? null : editing;
  const places = branches.data ?? [];
  const done = (message: string) => {
    setEditing(null);
    setDialog(null);
    toast(message);
    users.reload();
  };
  return (
    <div>
      <div className="card-head">
        <div>
          <h2>{t('Users')}</h2>
          <p className="muted">{t('Give each person their own sign-in, so you can see who did what.')}</p>
        </div>
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          <Icon name="plus" size={16} /> {t('Add user')}
        </button>
      </div>
      <DataState {...users} onRetry={users.reload}>
        {(list) => (
          <DataTable
            rows={list}
            rowKey={(u) => u.id}
            cols={[
              {
                head: t('Name'),
                main: true,
                cell: (u) => (
                  <>
                    {u.fullName} {u.id === me?.id && <span className="muted">({t('you')})</span>} {!u.active && <StatusPill tone="muted">{t('Deactivated')}</StatusPill>}
                    <span className="sub">{[u.email, u.username].filter(Boolean).join(' · ')}</span>
                  </>
                ),
              },
              { head: t('Role'), cell: (u) => t(roleLabels[u.role]), bare: true },
              places.length > 1 && { head: t('Branch'), cell: (u) => places.find((b) => b.id === u.branchId)?.name ?? t('All branches'), bare: true },
              { head: t('Two-step sign-in'), cell: (u) => (u.twoFactorEnabled ? <StatusPill tone="ok">{t('On')}</StatusPill> : <span className="muted">{t('Off')}</span>) },
              { head: t('Last sign-in'), cell: (u) => (u.lastLoginAt ? <span className="nowrap">{formatDateTime(u.lastLoginAt, business.timezone)}</span> : <span className="muted">{t('never')}</span>) },
              {
                head: '',
                actions: true,
                cell: (u) => (
                  <>
                    <button className="btn btn-small" onClick={() => setEditing(u)}>
                      {t('Edit')}
                    </button>
                    {u.id !== me?.id && (
                      <button className="btn btn-small btn-ghost" onClick={() => setDialog({ kind: 'password', user: u })}>
                        {t('Reset password')}
                      </button>
                    )}
                    {u.id !== me?.id && u.twoFactorEnabled && (
                      <button className="btn btn-small btn-ghost" onClick={() => setDialog({ kind: '2fa', user: u })}>
                        {t('Turn off two-step sign-in')}
                      </button>
                    )}
                  </>
                ),
              },
            ]}
          />
        )}
      </DataState>
      {editing && (
        <FormModal
          title={user ? t('Edit user') : t('Add user')}
          initial={{ fullName: user?.fullName ?? '', email: user?.email ?? '', username: user?.username ?? '', role: user?.role ?? 'CASHIER', branchId: String(user?.branchId ?? ''), active: user?.active ?? true, password: '' }}
          fields={[
            { name: 'fullName', label: t('Full name'), required: true, maxLength: 150 },
            ...(user ? [] : [{ name: 'email', label: t('Email'), type: 'email' as const, required: true, maxLength: 254 }]),
            { name: 'username', label: t('Username'), maxLength: 40, hint: t('A short name to sign in with instead of the email.') },
            { name: 'role', label: t('Role'), type: 'select', options: optionsOf(roleLabels, t), half: places.length > 1 },
            ...(places.length > 1 ? [{ name: 'branchId', label: t('Works in'), type: 'select' as const, half: true, options: [['', t('All branches')], ...places.filter((b) => b.active).map((b) => [String(b.id), b.name])] as [string, string][] }] : []),
            ...(user ? [] : [{ name: 'password', label: t('First password'), type: 'password' as const, required: true, maxLength: 72, hint: t('At least 8 characters') }]),
            ...(user && user.id !== me?.id ? [{ name: 'active', label: t('Can sign in'), type: 'check' as const }] : []),
          ]}
          onClose={() => setEditing(null)}
          onSubmit={async (v) => {
            const body = { ...v, branchId: v.branchId ? Number(v.branchId) : null };
            if (user) await api.put(`/api/users/${user.id}`, body);
            else await api.post('/api/users', body);
            done(user ? t('Saved') : t('User added. Tell them their password in person.'));
          }}
        >
          {(v) => <p className="muted">{t(roleTexts[v.role as Role])}</p>}
        </FormModal>
      )}
      {dialog?.kind === 'password' && (
        <FormModal
          title={t('Reset password of {name}', { name: dialog.user.fullName })}
          intro={t('They are signed out everywhere and use the new password from now on.')}
          fields={[{ name: 'password', label: t('New password'), type: 'password', required: true, maxLength: 72, hint: t('At least 8 characters') }]}
          onClose={() => setDialog(null)}
          onSubmit={async (v) => {
            await api.post(`/api/users/${dialog.user.id}/reset-password`, v);
            done(t('Password changed.'));
          }}
        />
      )}
      {dialog?.kind === '2fa' && (
        <ConfirmModal
          title={t('Turn off two-step sign-in for {name}?', { name: dialog.user.fullName })}
          text={t('Do this when they lost their phone. They can set it up again afterwards.')}
          confirmLabel={t('Turn off')}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await api.post(`/api/users/${dialog.user.id}/reset-2fa`);
            done(t('Two-step sign-in is off'));
          }}
        />
      )}
    </div>
  );
}

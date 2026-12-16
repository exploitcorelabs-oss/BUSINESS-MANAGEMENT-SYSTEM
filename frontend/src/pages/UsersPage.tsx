import { useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage } from '../api/client';
import type { Role, User } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import { DataState, ErrorBanner, Field, Modal, StatusPill } from '../components/ui';
import { formatDateTime } from '../lib/format';
import { useAsync } from '../lib/useAsync';

const roles: { value: Role; label: string; text: string }[] = [
  { value: 'CASHIER', label: 'Cashier', text: 'Makes sales and takes payments; sees only their own sales.' },
  { value: 'MANAGER', label: 'Manager', text: 'Also manages products, stock, refunds and reports.' },
  { value: 'OWNER', label: 'Owner', text: 'Full access, including settings, users and the audit log.' },
];

export default function UsersPage() {
  const business = useBusiness();
  const { user: me } = useAuth();
  const users = useAsync(() => api.get<User[]>('/api/users'), []);
  const [editing, setEditing] = useState<User | 'new' | null>(null);
  const [resetting, setResetting] = useState<User | null>(null);

  return (
    <div>
      <div className="page-head">
        <h1>Users</h1>
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          Add user
        </button>
      </div>
      <DataState {...users} onRetry={users.reload}>
        {(list) => (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Last sign-in</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((u) => (
                  <tr key={u.id}>
                    <td>
                      {u.fullName} {u.id === me?.id && <span className="muted">(you)</span>}
                    </td>
                    <td>{u.email}</td>
                    <td>{roles.find((r) => r.value === u.role)?.label}</td>
                    <td>{u.active ? <StatusPill tone="ok">Active</StatusPill> : <StatusPill tone="muted">Deactivated</StatusPill>}</td>
                    <td>{u.lastLoginAt ? formatDateTime(u.lastLoginAt, business.timezone) : <span className="muted">never</span>}</td>
                    <td className="row-actions">
                      <button className="btn btn-small" onClick={() => setEditing(u)}>
                        Edit
                      </button>
                      <button className="btn btn-small" onClick={() => setResetting(u)}>
                        Set password
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DataState>
      {editing && (
        <UserModal
          user={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            users.reload();
          }}
        />
      )}
      {resetting && <PasswordModal user={resetting} onClose={() => setResetting(null)} />}
    </div>
  );
}

function UserModal({ user, onClose, onSaved }: { user: User | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ fullName: user?.fullName ?? '', email: user?.email ?? '', role: user?.role ?? ('CASHIER' as Role), active: user?.active ?? true, password: '' });
  const [error, setError] = useState<ApiError | string | null>(null);
  const [busy, setBusy] = useState(false);
  const fe = (f: string) => (error instanceof ApiError ? error.fieldError(f) : undefined);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (user) await api.put(`/api/users/${user.id}`, { fullName: form.fullName, role: form.role, active: form.active });
      else await api.post('/api/users', { fullName: form.fullName, email: form.email, role: form.role, password: form.password });
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={user ? `Edit ${user.fullName}` : 'Add user'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <ErrorBanner message={error instanceof ApiError ? error.message : error} />
        <Field label="Full name" error={fe('fullName')}>
          <input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required maxLength={150} autoFocus />
        </Field>
        {!user && (
          <>
            <Field label="Email (used to sign in)" error={fe('email')}>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
            </Field>
            <Field label="Temporary password" error={fe('password')} hint="At least 8 characters. Share it privately.">
              <input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={8} maxLength={72} />
            </Field>
          </>
        )}
        <fieldset className="radio-cards">
          <legend>Role</legend>
          {roles.map((r) => (
            <label key={r.value} className={form.role === r.value ? 'radio-card selected' : 'radio-card'}>
              <input type="radio" name="role" checked={form.role === r.value} onChange={() => setForm({ ...form, role: r.value })} />
              <strong>{r.label}</strong>
              <span className="muted small">{r.text}</span>
            </label>
          ))}
        </fieldset>
        {user && (
          <label className="check">
            <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Account is active (can sign in)
          </label>
        )}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function PasswordModal({ user, onClose }: { user: User; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  return (
    <Modal title={`Set password for ${user.fullName}`} onClose={onClose}>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          try {
            await api.post(`/api/users/${user.id}/reset-password`, { password });
            setDone(true);
          } catch (err) {
            setError(errorMessage(err));
          }
        }}
      >
        <ErrorBanner message={error} />
        {done ? (
          <div className="alert alert-ok">Password changed.</div>
        ) : (
          <Field label="New password" hint="At least 8 characters">
            <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} maxLength={72} autoFocus />
          </Field>
        )}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          {!done && <button className="btn btn-primary">Set password</button>}
        </div>
      </form>
    </Modal>
  );
}

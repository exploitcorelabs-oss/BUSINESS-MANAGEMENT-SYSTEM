import { useState } from 'react';
import { api } from '../../api/client';
import type { Permission, Role } from '../../api/types';
import { DataState, ErrorBanner, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { permissionLabels, roleLabels } from '../../lib/labels';
import { useAsync } from '../../lib/useAsync';

interface RoleView {
  role: Role;
  permissions: Permission[];
  defaults: Permission[];
}
const same = (a: Permission[], b: Permission[]) => a.length === b.length && a.every((p) => b.includes(p));

export default function RolesSection() {
  const t = useT();
  const toast = useToast();
  const save = useSave();
  const roles = useAsync(() => api.get<RoleView[]>('/api/roles'), []);
  const [changes, setChanges] = useState<Partial<Record<Role, Permission[]>>>({});
  const current = (r: RoleView) => changes[r.role] ?? r.permissions;
  return (
    <div>
      <h2>{t('Roles and permissions')}</h2>
      <p className="muted" style={{ marginBottom: '1rem' }}>
        {t('Tick what each role may do. Changes apply the next time someone opens a page.')}
      </p>
      <ErrorBanner message={save.message} />
      <DataState {...roles} onRetry={roles.reload}>
        {(list) => {
          const edited = list.filter((r) => !same(current(r), r.permissions));
          return (
            <>
              <div className="table-wrap card flush">
                <table className="table perm-table">
                  <thead>
                    <tr>
                      <th>{t('Permission')}</th>
                      {list.map((r) => (
                        <th key={r.role}>{t(roleLabels[r.role])}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(Object.keys(permissionLabels) as Permission[]).map((p) => (
                      <tr key={p}>
                        <td>{t(permissionLabels[p])}</td>
                        {list.map((r) => (
                          <td key={r.role}>
                            <input
                              type="checkbox"
                              aria-label={`${t(roleLabels[r.role])}: ${t(permissionLabels[p])}`}
                              checked={r.role === 'OWNER' || current(r).includes(p)}
                              disabled={r.role === 'OWNER'}
                              onChange={(e) => setChanges({ ...changes, [r.role]: e.target.checked ? [...current(r), p] : current(r).filter((x) => x !== p) })}
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="actions">
                <button className="btn btn-ghost" disabled={list.every((r) => r.role === 'OWNER' || same(current(r), r.defaults))} onClick={() => setChanges(Object.fromEntries(list.map((r) => [r.role, r.defaults])))}>
                  {t('Back to the usual permissions')}
                </button>
                <button
                  className="btn btn-primary"
                  disabled={save.busy || edited.length === 0}
                  onClick={() =>
                    save.run(async () => {
                      for (const r of edited) await api.put(`/api/roles/${r.role}`, { permissions: current(r) });
                      setChanges({});
                      toast(t('Permissions saved'));
                      roles.reload();
                    })
                  }
                >
                  {save.busy ? t('Saving…') : t('Save changes')}
                </button>
              </div>
            </>
          );
        }}
      </DataState>
    </div>
  );
}

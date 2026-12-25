import { useState } from 'react';
import { api } from '../../api/client';
import type { Branch } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import { DataState, DataTable, FormModal, StatusPill, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { useAsync } from '../../lib/useAsync';

export default function BranchesSection() {
  const t = useT();
  const toast = useToast();
  const { reloadBranches, uses } = useAuth();
  const list = useAsync(() => api.get<Branch[]>('/api/branches', { all: true }), []);
  const [editing, setEditing] = useState<Branch | 'new' | null>(null);
  const branch = editing === 'new' ? null : editing;
  return (
    <div>
      <div className="card-head">
        <div>
          <h2>{t('Branches and warehouses')}</h2>
          <p className="muted">{t('Each location has its own stock, sales and staff.')}</p>
        </div>
        {uses('BRANCHES') && (
          <button className="btn btn-primary" onClick={() => setEditing('new')}>
            <Icon name="plus" size={16} /> {t('Add location')}
          </button>
        )}
      </div>
      {!uses('BRANCHES') && <p className="muted">{t('Turn on the “Branches and warehouses” module to add more locations.')}</p>}
      <DataState {...list} onRetry={list.reload}>
        {(d) => (
          <DataTable
            rows={d}
            rowKey={(b) => b.id}
            cols={[
              {
                head: t('Name'),
                main: true,
                cell: (b) => (
                  <>
                    {b.name} {b.isDefault && <span className="tag">{t('main')}</span>} {!b.active && <StatusPill tone="muted">{t('Closed')}</StatusPill>}
                    <span className="sub">{[b.address, b.phone].filter(Boolean).join(' · ')}</span>
                  </>
                ),
              },
              { head: t('Code'), cell: (b) => <span className="mono">{b.code}</span> },
              { head: t('Kind'), cell: (b) => (b.type === 'STORE' ? t('Shop') : t('Warehouse')), bare: true },
              { head: t('Users'), cell: (b) => b.staffCount ?? 0, num: true },
              {
                head: '',
                actions: true,
                cell: (b) => (
                  <button className="btn btn-small" onClick={() => setEditing(b)}>
                    {t('Edit')}
                  </button>
                ),
              },
            ]}
          />
        )}
      </DataState>
      {editing && (
        <FormModal
          title={branch ? t('Edit location') : t('Add location')}
          initial={{ name: branch?.name ?? '', code: branch?.code ?? '', type: branch?.type ?? 'STORE', address: branch?.address ?? '', phone: branch?.phone ?? '', active: branch?.active ?? true }}
          fields={[
            { name: 'name', label: t('Name'), required: true, maxLength: 120 },
            { name: 'type', label: t('Kind'), type: 'select', half: true, options: [['STORE', t('Shop')], ['WAREHOUSE', t('Warehouse')]] },
            { name: 'code', label: t('Short code'), required: true, half: true, maxLength: 12, hint: t('For example CBD or MSA') },
            { name: 'address', label: t('Address'), maxLength: 300 },
            { name: 'phone', label: t('Phone'), type: 'tel', maxLength: 50 },
            ...(branch && !branch.isDefault ? [{ name: 'active', label: t('Open'), type: 'check' as const, hint: t('Move its stock out before you close a location.') }] : []),
          ]}
          onClose={() => setEditing(null)}
          onSubmit={async (v) => {
            if (branch) await api.put(`/api/branches/${branch.id}`, v);
            else await api.post('/api/branches', v);
            setEditing(null);
            toast(t('Saved'));
            list.reload();
            reloadBranches();
          }}
        />
      )}
    </div>
  );
}

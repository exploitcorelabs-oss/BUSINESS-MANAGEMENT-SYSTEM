import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import { useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import { DataState, DataTable, FormModal, PageHead, StatusPill, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import type { Account } from '../../lib/accounts';
import { money } from '../../lib/format';
import { accountTypes, optionsOf } from '../../lib/labels';
import { useAsync } from '../../lib/useAsync';

export default function AccountsPage() {
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const fmt = money(useBusiness());
  const list = useAsync(() => api.get<Account[]>('/api/accounting/accounts'), []);
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const account = editing !== 'new' ? editing : null;
  return (
    <div>
      <PageHead title={t('Chart of accounts')} text={t('Where every amount is filed. Accounts marked “automatic” are used by sales, stock and payments.')}>
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          <Icon name="plus" size={16} /> {t('Add account')}
        </button>
      </PageHead>
      <DataState {...list} onRetry={list.reload}>
        {(accounts) => (
          <div className="stack">
            {Object.entries(accountTypes).map(([type, label]) => (
              <section key={type}>
                <h2 style={{ marginBottom: '0.5rem' }}>{t(label)}</h2>
                <DataTable
                  rows={accounts.filter((a) => a.type === type)}
                  rowKey={(a) => a.id}
                  onRow={(a) => navigate(`/accounting/accounts/${a.id}`)}
                  cols={[
                    { head: t('Code'), cell: (a) => <span className="mono muted">{a.code}</span> },
                    {
                      head: t('Account'),
                      main: true,
                      cell: (a) => (
                        <>
                          {t(a.name)} {a.systemKey && <span className="tag">{t('automatic')}</span>} {a.isMoney && !a.systemKey && <span className="tag">{t('holds money')}</span>} {!a.active && <StatusPill tone="muted">{t('Closed')}</StatusPill>}
                        </>
                      ),
                    },
                    { head: t('Balance'), cell: (a) => fmt(a.balance), num: true, side: true },
                    {
                      head: '',
                      actions: true,
                      cell: (a) =>
                        !a.systemKey && (
                          <button className="btn btn-small" onClick={() => setEditing(a)}>
                            {t('Edit')}
                          </button>
                        ),
                    },
                  ]}
                />
              </section>
            ))}
          </div>
        )}
      </DataState>
      {editing && (
        <FormModal
          title={account ? t('Edit account') : t('Add account')}
          initial={account ? { code: account.code, name: account.name, type: account.type, money: account.isMoney, active: account.active } : { type: 'EXPENSE', active: true }}
          fields={[
            { name: 'code', label: t('Code'), required: true, half: true, maxLength: 6, hint: t('3 to 6 digits, used for sorting') },
            { name: 'type', label: t('Kind'), type: 'select', options: optionsOf(accountTypes, t), half: true },
            { name: 'name', label: t('Name'), required: true, maxLength: 100 },
            { name: 'money', label: t('Holds money, such as a second bank account'), type: 'check', show: (v) => v.type === 'ASSET' },
            ...(account ? [{ name: 'active', label: t('In use'), type: 'check' as const }] : []),
          ]}
          onClose={() => setEditing(null)}
          onSubmit={async (v) => {
            if (account) await api.put(`/api/accounting/accounts/${account.id}`, v);
            else await api.post('/api/accounting/accounts', v);
            setEditing(null);
            toast(t('Saved'));
            list.reload();
          }}
        />
      )}
    </div>
  );
}

import { api } from '../api/client';
import { useBusiness } from '../auth/AuthContext';
import { useT } from '../i18n/I18nProvider';
import { money } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { FormModal, useToast } from './ui';
import { inputAmount } from '../lib/money';

export default function PaySupplierModal({ supplierId, name, owed, amount, onClose, onDone }: { supplierId: number; name: string; owed: number; amount?: number; onClose: () => void; onDone: () => void }) {
  const t = useT();
  const toast = useToast();
  const fmt = money(useBusiness());
  const accounts = useAsync(() => api.get<{ id: number; name: string }[]>('/api/accounting/money-accounts'), []);
  if (!accounts.data) return null;
  return (
    <FormModal
      title={t('Pay {name}', { name })}
      intro={t('You owe {amount}. The payment settles the oldest invoices first.', { amount: fmt(owed) })}
      submitLabel={t('Record payment')}
      initial={{ amount: inputAmount(amount ?? owed) }}
      fields={[
        { name: 'accountId', label: t('Paid from'), type: 'select', half: true, required: true, options: accounts.data.map((a) => [String(a.id), t(a.name)]) },
        { name: 'amount', label: t('Amount'), type: 'money', min: '0.01', required: true, half: true },
        { name: 'reference', label: t('Reference'), maxLength: 100, hint: t('Cheque number or transaction code') },
        { name: 'note', label: t('Note'), maxLength: 500 },
      ]}
      onClose={onClose}
      onSubmit={async (v) => {
        await api.post(`/api/suppliers/${supplierId}/payments`, { ...v, accountId: Number(v.accountId) });
        toast(t('Payment recorded'));
        onDone();
      }}
    />
  );
}

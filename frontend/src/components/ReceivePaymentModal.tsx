import { api } from '../api/client';
import type { PaymentMethod } from '../api/types';
import { useBusiness } from '../auth/AuthContext';
import { useT } from '../i18n/I18nProvider';
import { money, moneyMethods, paymentLabels } from '../lib/format';
import { FormModal, useToast } from './ui';
import { inputAmount } from '../lib/money';

/** Takes money a customer owes. It settles their oldest unpaid sales first. */
export default function ReceivePaymentModal({ customerId, name, owed, onClose, onDone }: { customerId: number; name: string; owed: number; onClose: () => void; onDone: () => void }) {
  const t = useT();
  const toast = useToast();
  const business = useBusiness();
  const fmt = money(business);
  return (
    <FormModal
      title={t('Payment from {name}', { name })}
      intro={t('Owes {amount}. The payment settles the oldest unpaid sales first.', { amount: fmt(owed) })}
      submitLabel={t('Record payment')}
      initial={{ amount: inputAmount(owed) }}
      fields={[
        { name: 'method', label: t('Paid by'), type: 'select', half: true, options: moneyMethods(business).map((m: PaymentMethod) => [m, t(paymentLabels[m])]) },
        { name: 'amount', label: t('Amount'), type: 'money', min: '0.01', required: true, half: true },
        { name: 'reference', label: t('Reference'), maxLength: 100, hint: t('For example the M-Pesa confirmation code'), show: (v) => v.method !== 'CASH' },
        { name: 'note', label: t('Note') },
      ]}
      onClose={onClose}
      onSubmit={async (v) => {
        await api.post(`/api/customers/${customerId}/payments`, v);
        toast(t('Payment recorded'));
        onDone();
      }}
    />
  );
}

import { api } from '../api/client';
import type { Supplier } from '../api/types';
import { useT } from '../i18n/I18nProvider';
import { FormModal } from './ui';

export default function SupplierForm({ supplier, onClose, onSaved }: { supplier?: Supplier; onClose: () => void; onSaved: (s: Supplier) => void }) {
  const t = useT();
  return (
    <FormModal
      title={supplier ? t('Edit supplier') : t('Add supplier')}
      initial={{
        name: supplier?.name ?? '',
        contactPerson: supplier?.contactPerson ?? '',
        phone: supplier?.phone ?? '',
        email: supplier?.email ?? '',
        paymentDays: String(supplier?.paymentDays ?? 30),
        address: supplier?.address ?? '',
        notes: supplier?.notes ?? '',
      }}
      fields={[
        { name: 'name', label: t('Name'), required: true, maxLength: 150 },
        { name: 'contactPerson', label: t('Contact person'), half: true, maxLength: 150 },
        { name: 'phone', label: t('Phone'), type: 'tel', half: true, maxLength: 50 },
        { name: 'email', label: t('Email'), type: 'email', half: true, maxLength: 254 },
        { name: 'paymentDays', label: t('Days to pay their invoices'), type: 'number', min: 0, max: 365, required: true, half: true },
        { name: 'address', label: t('Address'), maxLength: 300 },
        { name: 'notes', label: t('Notes'), type: 'textarea', maxLength: 500 },
      ]}
      onClose={onClose}
      onSubmit={async (v) => {
        const body = { ...v, paymentDays: Number(v.paymentDays), active: supplier?.active ?? true };
        onSaved(supplier ? await api.put<Supplier>(`/api/suppliers/${supplier.id}`, body) : await api.post<Supplier>('/api/suppliers', body));
      }}
    />
  );
}

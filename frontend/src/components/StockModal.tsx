import { api } from '../api/client';
import type { Product } from '../api/types';
import { useT } from '../i18n/I18nProvider';
import { FormModal, useToast, type FieldDef, type FormValues } from './ui';

/** Adds stock that arrived, or corrects the count. Every change is kept in the movement history. */
export default function StockModal({ kind, product, onClose, onDone }: { kind: 'receive' | 'adjust'; product: Product; onClose: () => void; onDone: () => void }) {
  const t = useT();
  const toast = useToast();
  const receive = kind === 'receive';
  const stock = product.branchStock ?? product.stockQuantity;
  const change = (v: FormValues) => Math.floor(Number(v.quantity || 0)) * (receive || v.direction === 'add' ? 1 : -1);
  const fields: FieldDef[] = [
    ...(receive ? [] : [{ name: 'direction', label: t('What happened'), type: 'select' as const, options: [['remove', t('Remove (damaged, lost, count correction)')], ['add', t('Add (found, count correction)')]] as [string, string][] }]),
    { name: 'quantity', label: t('Quantity'), type: 'number', min: 1, required: true, half: receive && product.trackBatches },
    ...(receive && product.trackBatches
      ? [
          { name: 'batchNumber', label: t('Batch number'), half: true, maxLength: 60 },
          { name: 'expiryDate', label: t('Expiry date'), type: 'date' as const, half: true },
        ]
      : []),
    { name: 'reason', label: t('Reason'), required: true, maxLength: 500, hint: receive ? t('e.g. supplier and invoice number') : t('e.g. damaged in storage') },
  ];
  return (
    <FormModal
      title={(receive ? t('Receive stock') : t('Adjust stock')) + ': ' + product.name}
      fields={fields}
      onClose={onClose}
      onSubmit={async (v, raw) => {
        if (receive) {
          await api.post('/api/inventory/receive', { productId: product.id, quantity: change(raw), reason: v.reason, batchNumber: v.batchNumber ?? null, expiryDate: v.expiryDate ?? null });
        } else {
          await api.post('/api/inventory/adjust', { productId: product.id, quantityChange: change(raw), reason: v.reason });
        }
        toast(t('Stock updated'));
        onDone();
      }}
    >
      {(v) => (
        <p>
          {t('Current stock:')} <strong>{stock}</strong>
          {Number(v.quantity) > 0 && (
            <>
              {' → '}
              <strong className={stock + change(v) < 0 ? 'text-bad' : ''}>{stock + change(v)}</strong>
            </>
          )}
        </p>
      )}
    </FormModal>
  );
}

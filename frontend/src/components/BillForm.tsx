import { api } from '../api/client';
import type { PurchaseOrder, Supplier } from '../api/types';
import { useBusiness } from '../auth/AuthContext';
import { useT } from '../i18n/I18nProvider';
import { money, todayIn } from '../lib/format';
import { fromCents, inputAmount, toCents } from '../lib/money';
import { useAsync } from '../lib/useAsync';
import { FormModal } from './ui';

/** Records an invoice from a supplier: for goods already taken into stock, for a cost, or an old debt. */
export default function BillForm({ supplierId, order, onClose, onSaved }: { supplierId?: number; order?: PurchaseOrder; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const business = useBusiness();
  const fmt = money(business);
  const suppliers = useAsync(() => (supplierId ? Promise.resolve([]) : api.get<Supplier[]>('/api/suppliers')), [supplierId]);
  const categories = useAsync(() => (order ? Promise.resolve([]) : api.get<string[]>('/api/expenses/categories').catch(() => [])), [order]);
  if (!suppliers.data) return null;
  return (
    <FormModal
      title={t('Record supplier invoice')}
      initial={{ billDate: todayIn(business.timezone), netAmount: order ? inputAmount(order.receivedCost) : '', kind: 'GOODS' }}
      intro={order ? t('For goods received on {number}. Change the amount if the paper invoice says otherwise.', { number: order.poNumber }) : undefined}
      fields={[
        ...(supplierId ? [] : [{ name: 'supplierId', label: t('Supplier'), type: 'select' as const, required: true, options: suppliers.data.map((s) => [String(s.id), s.name] as [string, string]) }]),
        ...(order
          ? []
          : [
              {
                name: 'kind',
                label: t('What is it for?'),
                type: 'select' as const,
                options: [
                  ['GOODS', t('Goods taken into stock')],
                  ['COST', t('A cost, such as rent or transport')],
                  ['OPENING', t('A debt from before you used BMS')],
                ] as [string, string][],
              },
              { name: 'expenseCategory', label: t('Kind of cost'), type: 'combo' as const, suggestions: categories.data ?? [], required: true, maxLength: 60, show: (v: Record<string, unknown>) => v.kind === 'COST' },
            ]),
        { name: 'supplierRef', label: t('Number on their invoice'), maxLength: 100 },
        { name: 'billDate', label: t('Invoice date'), type: 'date', required: true, half: true },
        { name: 'dueDate', label: t('Pay before'), type: 'date', half: true, hint: t('Leave empty to use the days agreed with this supplier.') },
        { name: 'netAmount', label: t('Amount before tax'), type: 'money', min: '0', required: true, half: true },
        { name: 'taxAmount', label: t('{tax} you can claim back', { tax: t(business.taxLabel) }), type: 'money', min: '0', half: true },
        { name: 'note', label: t('Note'), maxLength: 500 },
      ]}
      onClose={onClose}
      onSubmit={async (v) => {
        const { kind, ...rest } = v;
        await api.post('/api/bills', {
          ...rest,
          supplierId: supplierId ?? Number(v.supplierId),
          purchaseOrderId: order?.id ?? null,
          expenseCategory: kind === 'COST' ? v.expenseCategory : null,
          openingBalance: kind === 'OPENING',
        });
        onSaved();
      }}
    >
      {(v) => (
        <p>
          {t('You will owe')} <strong>{fmt(fromCents(toCents(String(v.netAmount || 0)) + toCents(String(v.taxAmount || 0))))}</strong>
        </p>
      )}
    </FormModal>
  );
}

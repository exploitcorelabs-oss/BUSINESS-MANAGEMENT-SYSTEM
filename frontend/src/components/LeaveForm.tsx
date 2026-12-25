import { api } from '../api/client';
import { useT } from '../i18n/I18nProvider';
import { leaveTypes, optionsOf } from '../lib/labels';
import { FormModal } from './ui';

export default function LeaveForm({ path, title, onClose, onSaved }: { path: string; title: string; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  return (
    <FormModal
      title={title}
      submitLabel={t('Ask for leave')}
      fields={[
        { name: 'type', label: t('Kind'), type: 'select', options: optionsOf(leaveTypes, t) },
        { name: 'fromDate', label: t('First day'), type: 'date', required: true, half: true },
        { name: 'toDate', label: t('Last day'), type: 'date', required: true, half: true },
        { name: 'reason', label: t('Reason'), maxLength: 500 },
      ]}
      onClose={onClose}
      onSubmit={async (v) => {
        await api.post(path, v);
        onSaved();
      }}
    />
  );
}

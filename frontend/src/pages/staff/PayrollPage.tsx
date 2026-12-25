import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import { useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import { DataState, DataTable, Empty, FormModal, PageHead, StatusPill } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDay, formatMonth, money, todayIn } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';

interface Run {
  id: number;
  period: string;
  status: 'DRAFT' | 'PAID';
  paidAt?: string;
  accountName?: string;
  employees: number;
  gross: number;
  deductions: number;
  net: number;
}

export default function PayrollPage() {
  const t = useT();
  const navigate = useNavigate();
  const business = useBusiness();
  const fmt = money(business);
  const list = useAsync(() => api.get<Run[]>('/api/hr/payroll'), []);
  const [adding, setAdding] = useState(false);
  return (
    <div>
      <PageHead title={t('Payroll')} text={t('Prepare each month’s salaries, check them, then record the payment in the books.')}>
        <button className="btn btn-primary" onClick={() => setAdding(true)}>
          <Icon name="plus" size={16} /> {t('Prepare a month')}
        </button>
      </PageHead>
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.length === 0} empty={<Empty icon="wallet" title={t('No payroll yet')}>{t('Give employees a monthly salary first; preparing a month then fills in the payslips.')}</Empty>}>
        {(d) => (
          <DataTable
            rows={d}
            rowKey={(r) => r.id}
            to={(r) => `/payroll/${r.id}`}
            cols={[
              { head: t('Month'), cell: (r) => formatMonth(r.period), main: true },
              { head: t('Status'), cell: (r) => <StatusPill tone={r.status === 'PAID' ? 'ok' : 'warn'}>{r.status === 'PAID' ? t('Paid') : t('Draft')}</StatusPill>, bare: true },
              { head: t('Paid on'), cell: (r) => r.paidAt && formatDay(r.paidAt, business.timezone) },
              { head: t('Paid from'), cell: (r) => r.accountName && t(r.accountName) },
              { head: t('Employees'), cell: (r) => r.employees, num: true },
              { head: t('Before deductions'), cell: (r) => fmt(r.gross), num: true },
              { head: t('Deductions'), cell: (r) => fmt(r.deductions), num: true },
              { head: t('To pay out'), cell: (r) => fmt(r.net), num: true, side: true },
            ]}
          />
        )}
      </DataState>
      {adding && (
        <FormModal
          title={t('Prepare a month')}
          initial={{ month: todayIn(business.timezone).slice(0, 7) }}
          submitLabel={t('Prepare')}
          fields={[{ name: 'month', label: t('Month'), type: 'month', required: true, hint: t('Makes one payslip for everyone who works here now.') }]}
          onClose={() => setAdding(false)}
          onSubmit={async (v) => {
            const run = await api.post<{ id: number }>('/api/hr/payroll', v);
            navigate(`/payroll/${run.id}`);
          }}
        />
      )}
    </div>
  );
}

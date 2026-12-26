import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api/client';
import { useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import { ConfirmModal, DataState, DataTable, Figure, Figures, FormModal, Modal, PageHead, StatusPill, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDay, formatMonth, money } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { inputAmount } from '../../lib/money';

interface Slip {
  id: number;
  fullName: string;
  employeeNumber: string;
  jobTitle?: string;
  base: number;
  allowances: number;
  deductions: number;
  net: number;
  note?: string;
}
interface Run {
  id: number;
  period: string;
  status: 'DRAFT' | 'PAID';
  paidAt?: string;
  slips: Slip[];
}

export default function PayrollRunPage() {
  const { id } = useParams();
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const business = useBusiness();
  const fmt = money(business);
  const data = useAsync(() => api.get<Run>(`/api/hr/payroll/${id}`), [id]);
  const accounts = useAsync(() => api.get<{ id: number; name: string }[]>('/api/accounting/money-accounts'), []);
  const [editing, setEditing] = useState<Slip | null>(null);
  const [showing, setShowing] = useState<Slip | null>(null);
  const [dialog, setDialog] = useState<'pay' | 'delete' | null>(null);
  const done = (message: string) => {
    setEditing(null);
    setDialog(null);
    data.reload();
    toast(message);
  };
  return (
    <DataState {...data} onRetry={data.reload}>
      {(r) => {
        const draft = r.status === 'DRAFT';
        const sum = (f: (s: Slip) => number) => r.slips.reduce((x, s) => x + f(s), 0);
        return (
          <div>
            <PageHead crumbs={[['/payroll', t('Payroll')]]} title={formatMonth(r.period)} pill={<StatusPill tone={draft ? 'warn' : 'ok'}>{draft ? t('Draft') : t('Paid')}</StatusPill>} text={r.paidAt && t('Paid on {date}', { date: formatDay(r.paidAt, business.timezone) })}>
              <button className="btn" onClick={() => window.print()}>
                <Icon name="print" size={16} /> {t('Print')}
              </button>
              {draft && (
                <>
                  <button className="btn btn-ghost" onClick={() => setDialog('delete')}>
                    {t('Delete draft')}
                  </button>
                  <button className="btn btn-primary" disabled={r.slips.length === 0} onClick={() => setDialog('pay')}>
                    {t('Record payment')}
                  </button>
                </>
              )}
            </PageHead>
            <Figures>
              <Figure label={t('Employees')} value={r.slips.length} />
              <Figure label={t('Before deductions')} value={fmt(sum((s) => s.base + s.allowances))} />
              <Figure label={t('Deductions')} value={fmt(sum((s) => s.deductions))} note={t('such as tax and advances')} />
              <Figure label={t('To pay out')} value={fmt(sum((s) => s.net))} />
            </Figures>
            <DataTable
              rows={r.slips}
              rowKey={(s) => s.id}
              onRow={draft ? setEditing : setShowing}
              cols={[
                {
                  head: t('Name'),
                  main: true,
                  cell: (s) => (
                    <>
                      {s.fullName}
                      <span className="sub">{[s.jobTitle, s.note].filter(Boolean).join(' · ')}</span>
                    </>
                  ),
                },
                { head: t('Salary'), cell: (s) => fmt(s.base), num: true },
                { head: t('Allowances'), cell: (s) => (s.allowances ? fmt(s.allowances) : ''), num: true },
                { head: t('Deductions'), cell: (s) => (s.deductions ? fmt(s.deductions) : ''), num: true },
                { head: t('To pay out'), cell: (s) => <span className="strong">{fmt(s.net)}</span>, num: true, side: true },
                {
                  head: '',
                  actions: true,
                  cell: (s) => (
                    <>
                      {draft && (
                        <button className="btn btn-small" onClick={() => setEditing(s)}>
                          {t('Edit')}
                        </button>
                      )}
                      <button className="btn btn-small btn-ghost" onClick={() => setShowing(s)}>
                        {t('Payslip')}
                      </button>
                    </>
                  ),
                },
              ]}
            />
            {editing && (
              <FormModal
                title={editing.fullName}
                initial={{ base: inputAmount(editing.base), allowances: inputAmount(editing.allowances), deductions: inputAmount(editing.deductions), note: editing.note ?? '' }}
                fields={[
                  { name: 'base', label: t('Salary'), type: 'money', min: '0', required: true },
                  { name: 'allowances', label: t('Allowances and overtime'), type: 'money', min: '0', required: true, half: true },
                  { name: 'deductions', label: t('Deductions'), type: 'money', min: '0', required: true, half: true, hint: t('BMS does not calculate income tax or social security; enter the amounts here.') },
                  { name: 'note', label: t('Note on the payslip'), maxLength: 300 },
                ]}
                onClose={() => setEditing(null)}
                onSubmit={async (v) => {
                  await api.put(`/api/hr/payroll/${id}/slips/${editing.id}`, v);
                  done(t('Saved'));
                }}
              >
                {(v) => (
                  <p>
                    {t('To pay out')} <strong>{fmt(Number(v.base || 0) + Number(v.allowances || 0) - Number(v.deductions || 0))}</strong>{' '}
                    <button
                      type="button"
                      className="btn btn-small btn-ghost"
                      onClick={() => api.delete(`/api/hr/payroll/${id}/slips/${editing.id}`).then(() => done(t('Taken out of this month')), data.reload)}
                    >
                      {t('Take out of this month')}
                    </button>
                  </p>
                )}
              </FormModal>
            )}
            {showing && (
              <Modal title={t('Payslip')} onClose={() => setShowing(null)}>
                <div className="print-sheet">
                  <h3>{business.name}</h3>
                  <p className="muted">{formatMonth(r.period)}</p>
                  <dl className="kv" style={{ margin: '0.9rem 0' }}>
                    <dt>{t('Name')}</dt>
                    <dd>{showing.fullName}</dd>
                    <dt>{t('Number')}</dt>
                    <dd className="mono">{showing.employeeNumber}</dd>
                    {showing.jobTitle && (
                      <>
                        <dt>{t('Job title')}</dt>
                        <dd>{showing.jobTitle}</dd>
                      </>
                    )}
                  </dl>
                  <dl className="totals">
                    <div>
                      <dt>{t('Salary')}</dt>
                      <dd>{fmt(showing.base)}</dd>
                    </div>
                    <div>
                      <dt>{t('Allowances')}</dt>
                      <dd>{fmt(showing.allowances)}</dd>
                    </div>
                    <div>
                      <dt>{t('Deductions')}</dt>
                      <dd>−{fmt(showing.deductions)}</dd>
                    </div>
                    <div className="grand">
                      <dt>{draft ? t('To pay out') : t('Paid out')}</dt>
                      <dd>{fmt(showing.net)}</dd>
                    </div>
                  </dl>
                  {showing.note && <p>{showing.note}</p>}
                  {draft && <p className="muted">{t('Draft, not paid yet.')}</p>}
                </div>
                <div className="actions no-print">
                  <button className="btn btn-primary" onClick={() => window.print()}>
                    <Icon name="print" size={16} /> {t('Print payslip')}
                  </button>
                </div>
              </Modal>
            )}
            {dialog === 'pay' && (
              <FormModal
                title={t('Record salary payment')}
                intro={t('Books {amount} as paid and locks this month. BMS does not send the money; pay it from your bank or mobile money first.', { amount: fmt(sum((s) => s.net)) })}
                submitLabel={t('Record payment')}
                fields={[{ name: 'accountId', label: t('Paid from'), type: 'select', required: true, options: (accounts.data ?? []).map((a) => [String(a.id), t(a.name)]) }]}
                onClose={() => setDialog(null)}
                onSubmit={async (v) => {
                  await api.post(`/api/hr/payroll/${id}/pay`, { accountId: Number(v.accountId) });
                  done(t('Payroll recorded as paid'));
                }}
              />
            )}
            {dialog === 'delete' && (
              <ConfirmModal
                title={t('Delete this draft?')}
                text={t('The payslips of this month are removed. You can prepare the month again.')}
                confirmLabel={t('Delete draft')}
                onClose={() => setDialog(null)}
                onConfirm={async () => {
                  await api.delete(`/api/hr/payroll/${id}`);
                  navigate('/payroll');
                }}
              />
            )}
          </div>
        );
      }}
    </DataState>
  );
}

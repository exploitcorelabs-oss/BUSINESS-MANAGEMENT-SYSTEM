import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import type { Page } from '../../api/types';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import EmployeeForm, { type Department, type Employee } from '../../components/EmployeeForm';
import Icon from '../../components/Icon';
import { DataState, DataTable, Empty, ErrorBanner, FormModal, Modal, PageHead, Pagination, SearchBox, StatusPill, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { money } from '../../lib/format';
import { employmentTypes } from '../../lib/labels';
import { useAsync, useDebounced } from '../../lib/useAsync';

export default function EmployeesPage() {
  const t = useT();
  const navigate = useNavigate();
  const { branches, has } = useAuth();
  const fmt = money(useBusiness());
  const [q, setQ] = useState('');
  const [department, setDepartment] = useState('');
  const [inactive, setInactive] = useState(false);
  const [page, setPage] = useState(0);
  const [dialog, setDialog] = useState<'add' | 'departments' | null>(null);
  const dq = useDebounced(q);
  const departments = useAsync(() => api.get<Department[]>('/api/hr/departments'), []);
  const list = useAsync(() => api.get<Page<Employee>>('/api/hr/employees', { q: dq, departmentId: department, includeInactive: inactive, page, size: 25 }), [dq, department, inactive, page]);
  return (
    <div>
      <PageHead title={t('Employees')}>
        <button className="btn" onClick={() => setDialog('departments')}>
          {t('Departments')}
        </button>
        <button className="btn btn-primary" onClick={() => setDialog('add')}>
          <Icon name="plus" size={16} /> {t('Add employee')}
        </button>
      </PageHead>
      <div className="toolbar">
        <SearchBox value={q} onChange={(v) => (setQ(v), setPage(0))} placeholder={t('Search by name, number or phone')} />
        {(departments.data ?? []).length > 0 && (
          <select value={department} aria-label={t('Department')} onChange={(e) => (setDepartment(e.target.value), setPage(0))}>
            <option value="">{t('Every department')}</option>
            {departments.data!.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        )}
        <label className="check">
          <input type="checkbox" checked={inactive} onChange={(e) => (setInactive(e.target.checked), setPage(0))} /> {t('Show people who left')}
        </label>
      </div>
      <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.content.length === 0} empty={<Empty icon="badge" title={t('No employees here')}>{t('Add the people who work for you, whether or not they use BMS themselves.')}</Empty>}>
        {(d) => (
          <>
            <DataTable
              rows={d.content}
              rowKey={(e) => e.id}
              to={(e) => `/staff/${e.id}`}
              cols={[
                {
                  head: t('Name'),
                  main: true,
                  cell: (e) => (
                    <>
                      {e.fullName} {!e.active && <StatusPill tone="muted">{t('Left')}</StatusPill>}
                      <span className="sub mono">{e.employeeNumber}</span>
                    </>
                  ),
                },
                { head: t('Job title'), cell: (e) => e.jobTitle, bare: true },
                { head: t('Department'), cell: (e) => e.departmentName, bare: true },
                branches.length > 1 && { head: t('Branch'), cell: (e) => e.branchName, bare: true },
                { head: t('Employment'), cell: (e) => t(employmentTypes[e.employmentType]) },
                { head: t('Phone'), cell: (e) => e.phone && <a href={`tel:${e.phone}`}>{e.phone}</a>, bare: true },
                has('PAYROLL') && { head: t('Salary'), cell: (e) => (e.baseSalary != null ? fmt(e.baseSalary) : ''), num: true, side: true },
              ]}
            />
            <Pagination page={d} onPage={setPage} />
          </>
        )}
      </DataState>
      {dialog === 'add' && <EmployeeForm onClose={() => setDialog(null)} onSaved={(e) => navigate(`/staff/${e.id}`)} />}
      {dialog === 'departments' && <Departments list={departments.data ?? []} onChange={departments.reload} onClose={() => (setDialog(null), list.reload())} />}
    </div>
  );
}

function Departments({ list, onChange, onClose }: { list: Department[]; onChange: () => void; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const save = useSave();
  const [adding, setAdding] = useState(false);
  if (adding) {
    return (
      <FormModal
        title={t('Add department')}
        fields={[{ name: 'name', label: t('Name'), required: true, maxLength: 100 }]}
        onClose={() => setAdding(false)}
        onSubmit={async (v) => {
          await api.post('/api/hr/departments', v);
          setAdding(false);
          toast(t('Department added'));
          onChange();
        }}
      />
    );
  }
  return (
    <Modal title={t('Departments')} onClose={onClose}>
      <ErrorBanner message={save.message} />
      {list.length === 0 && <Empty compact>{t('Group people by the work they do, for example Sales or Kitchen.')}</Empty>}
      <ul className="plain-list">
        {list.map((d) => (
          <li key={d.id}>
            <span>
              {d.name} <span className="muted small">{t('{n} people', { n: d.employees })}</span>
            </span>
            <button
              className="icon-btn"
              aria-label={t('Remove {name}', { name: d.name })}
              disabled={save.busy}
              onClick={() =>
                save.run(async () => {
                  await api.delete(`/api/hr/departments/${d.id}`);
                  onChange();
                })
              }
            >
              <Icon name="trash" size={16} />
            </button>
          </li>
        ))}
      </ul>
      <div className="actions">
        <button className="btn btn-primary" onClick={() => setAdding(true)}>
          <Icon name="plus" size={16} /> {t('Add department')}
        </button>
      </div>
    </Modal>
  );
}

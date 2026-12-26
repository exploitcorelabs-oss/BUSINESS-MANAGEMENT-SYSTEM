import { api } from '../api/client';
import type { Branch } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import { useT } from '../i18n/I18nProvider';
import { todayIn } from '../lib/format';
import { employmentTypes, optionsOf } from '../lib/labels';
import { useAsync } from '../lib/useAsync';
import { FormModal } from './ui';
import { inputAmount } from '../lib/money';

export interface Employee {
  id: number;
  employeeNumber: string;
  fullName: string;
  phone?: string;
  email?: string;
  jobTitle?: string;
  departmentId?: number;
  departmentName?: string;
  branchId?: number;
  branchName?: string;
  userId?: number;
  userEmail?: string;
  employmentType: string;
  hireDate?: string;
  leaveDays: number;
  active: boolean;
  baseSalary?: number;
}
export interface Department {
  id: number;
  name: string;
  employees: number;
}

export default function EmployeeForm({ employee, onClose, onSaved }: { employee?: Employee; onClose: () => void; onSaved: (e: Employee) => void }) {
  const t = useT();
  const { has } = useAuth();
  const today = todayIn(useBusiness().timezone);
  const lists = useAsync(
    () =>
      Promise.all([
        api.get<Department[]>('/api/hr/departments'),
        api.get<Branch[]>('/api/branches', { all: true }),
        api.get<{ id: number; fullName: string; active: boolean }[]>('/api/staff'),
      ]),
    [],
  );
  if (!lists.data) return null;
  const [departments, branches, logins] = lists.data;
  const none: [string, string] = ['', t('None')];
  return (
    <FormModal
      title={employee ? t('Edit employee') : t('Add employee')}
      wide
      initial={{
        fullName: employee?.fullName ?? '',
        jobTitle: employee?.jobTitle ?? '',
        phone: employee?.phone ?? '',
        email: employee?.email ?? '',
        departmentId: String(employee?.departmentId ?? ''),
        branchId: String(employee?.branchId ?? ''),
        userId: String(employee?.userId ?? ''),
        employmentType: employee?.employmentType ?? 'FULL_TIME',
        hireDate: employee ? (employee.hireDate ?? '') : today,
        baseSalary: employee?.baseSalary != null ? inputAmount(employee.baseSalary) : '',
        leaveDays: String(employee?.leaveDays ?? 21),
        active: employee?.active ?? true,
      }}
      fields={[
        { name: 'fullName', label: t('Full name'), required: true, maxLength: 150, half: true },
        { name: 'jobTitle', label: t('Job title'), maxLength: 100, half: true },
        { name: 'phone', label: t('Phone'), type: 'tel', maxLength: 50, half: true },
        { name: 'email', label: t('Email'), type: 'email', maxLength: 254, half: true },
        { name: 'departmentId', label: t('Department'), type: 'select', half: true, options: [none, ...departments.map((d) => [String(d.id), d.name] as [string, string])] },
        ...(branches.length > 1 ? [{ name: 'branchId', label: t('Works at'), type: 'select' as const, half: true, options: [none, ...branches.map((b) => [String(b.id), b.name] as [string, string])] }] : []),
        { name: 'employmentType', label: t('Employment'), type: 'select', options: optionsOf(employmentTypes, t), half: true },
        { name: 'hireDate', label: t('Started on'), type: 'date', half: true },
        ...(has('PAYROLL') ? [{ name: 'baseSalary', label: t('Monthly salary'), type: 'money' as const, min: '0', half: true }] : []),
        { name: 'leaveDays', label: t('Annual leave days'), type: 'number', min: 0, max: 365, required: true, half: true },
        {
          name: 'userId',
          label: t('BMS sign-in'),
          type: 'select',
          options: [none, ...logins.filter((u) => u.active || u.id === employee?.userId).map((u) => [String(u.id), u.fullName] as [string, string])],
          hint: t('Link it so this person can clock in, ask for leave and have their sales counted.'),
        },
        ...(employee ? [{ name: 'active', label: t('Works here now'), type: 'check' as const }] : []),
      ]}
      onClose={onClose}
      onSubmit={async (v) => {
        const id = (x: unknown) => (x ? Number(x) : null);
        const body = { ...v, departmentId: id(v.departmentId), branchId: id(v.branchId), userId: id(v.userId), leaveDays: Number(v.leaveDays) };
        onSaved(employee ? await api.put<Employee>(`/api/hr/employees/${employee.id}`, body) : await api.post<Employee>('/api/hr/employees', body));
      }}
    />
  );
}

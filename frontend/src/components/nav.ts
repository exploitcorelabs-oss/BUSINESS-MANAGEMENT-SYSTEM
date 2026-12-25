import type { ModuleKey, Permission } from '../api/types';
import type { IconName } from './Icon';

export interface NavLinkDef {
  to: string;
  label: string;
  needs?: Permission[];
  module?: ModuleKey;
}
export interface NavGroup extends NavLinkDef {
  icon: IconName;
  children?: NavLinkDef[];
}

// Labels are English; shown through t(). Grouped by the job people do, in the order goods and money move.
export const navigation: NavGroup[] = [
  { to: '/', label: 'Dashboard', icon: 'dashboard', needs: ['DASHBOARD'] },
  { to: '/my-day', label: 'My day', icon: 'day' },
  { to: '/checkout', label: 'New sale', icon: 'register', needs: ['SALES_CREATE'], module: 'POS' },
  {
    to: '/sales',
    label: 'Sales',
    icon: 'receipt',
    children: [
      { to: '/sales', label: 'Sales history', needs: ['SALES_CREATE', 'SALES_VIEW_ALL', 'SALES_REFUND'] },
      { to: '/quotes', label: 'Quotations', needs: ['SALES_DOCUMENTS'], module: 'INVOICING' },
      { to: '/orders', label: 'Customer orders', needs: ['SALES_DOCUMENTS'], module: 'INVOICING' },
      { to: '/invoices', label: 'Invoices', needs: ['SALES_DOCUMENTS', 'ACCOUNTING'], module: 'INVOICING' },
      { to: '/cash-drawer', label: 'Cash drawer', needs: ['SALES_CREATE', 'SHIFTS_MANAGE'], module: 'POS' },
    ],
  },
  {
    to: '/customers',
    label: 'Customers',
    icon: 'people',
    children: [
      { to: '/customers', label: 'All customers' },
      { to: '/debtors', label: 'Who owes money', needs: ['CUSTOMERS_MANAGE'] },
      { to: '/follow-ups', label: 'Follow-ups', needs: ['CUSTOMERS_MANAGE'], module: 'CRM' },
    ],
  },
  {
    to: '/products',
    label: 'Stock',
    icon: 'box',
    children: [
      { to: '/products', label: 'Products' },
      { to: '/inventory', label: 'Stock levels', needs: ['INVENTORY_MANAGE'], module: 'INVENTORY' },
      { to: '/inventory/count', label: 'Stock count', needs: ['INVENTORY_MANAGE'], module: 'INVENTORY' },
      { to: '/transfers', label: 'Transfers', needs: ['INVENTORY_MANAGE'], module: 'BRANCHES' },
      { to: '/inventory/batches', label: 'Batches and expiry', needs: ['INVENTORY_MANAGE'], module: 'INVENTORY' },
      { to: '/inventory/movements', label: 'Movement history', needs: ['INVENTORY_MANAGE'], module: 'INVENTORY' },
    ],
  },
  {
    to: '/purchasing',
    label: 'Purchasing',
    icon: 'truck',
    module: 'PURCHASING',
    children: [
      { to: '/purchasing', label: 'Purchase orders', needs: ['PURCHASING'] },
      { to: '/purchasing/reorder', label: 'What to reorder', needs: ['PURCHASING'] },
      { to: '/goods', label: 'Goods in and returns', needs: ['PURCHASING', 'SUPPLIER_PAYMENTS'] },
      { to: '/bills', label: 'Supplier invoices', needs: ['SUPPLIER_PAYMENTS'] },
      { to: '/suppliers', label: 'Suppliers', needs: ['PURCHASING', 'SUPPLIER_PAYMENTS'] },
    ],
  },
  {
    to: '/accounting',
    label: 'Money',
    icon: 'wallet',
    children: [
      { to: '/expenses', label: 'Expenses', needs: ['EXPENSES'], module: 'EXPENSES' },
      { to: '/accounting', label: 'Financial statements', needs: ['ACCOUNTING'], module: 'ACCOUNTING' },
      { to: '/accounting/accounts', label: 'Chart of accounts', needs: ['ACCOUNTING'], module: 'ACCOUNTING' },
      { to: '/accounting/journal', label: 'Journal', needs: ['ACCOUNTING'], module: 'ACCOUNTING' },
      { to: '/accounting/reconcile', label: 'Bank reconciliation', needs: ['ACCOUNTING'], module: 'ACCOUNTING' },
    ],
  },
  {
    to: '/staff',
    label: 'Staff',
    icon: 'badge',
    module: 'HR',
    children: [
      { to: '/staff', label: 'Employees', needs: ['HR'] },
      { to: '/attendance', label: 'Attendance', needs: ['HR'] },
      { to: '/leave', label: 'Leave', needs: ['HR'] },
      { to: '/payroll', label: 'Payroll', needs: ['PAYROLL'] },
    ],
  },
  { to: '/reports', label: 'Reports', icon: 'chart', needs: ['REPORTS'] },
];

export function allowed(l: NavLinkDef, has: (...p: Permission[]) => boolean, uses: (m: ModuleKey) => boolean) {
  return (!l.needs || has(...l.needs)) && (!l.module || uses(l.module));
}

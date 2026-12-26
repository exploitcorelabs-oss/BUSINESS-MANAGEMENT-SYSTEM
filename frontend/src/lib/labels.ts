import type { ModuleKey, Permission, Role } from '../api/types';

// Labels are English; show them through t(), which translates them.
export const roleLabels: Record<Role, string> = {
  OWNER: 'Owner',
  MANAGER: 'Manager',
  CASHIER: 'Cashier',
  SALESPERSON: 'Salesperson',
  STOCK_KEEPER: 'Stock keeper',
  ACCOUNTANT: 'Accountant',
};

export const roleTexts: Record<Role, string> = {
  OWNER: 'Full access, including settings, users and the audit log.',
  MANAGER: 'Runs the business day to day: sales, stock, purchasing, staff and reports.',
  CASHIER: 'Makes sales and takes payments; sees only their own sales.',
  SALESPERSON: 'Quotations, orders, invoices and customers.',
  STOCK_KEEPER: 'Products, stock counts, transfers and goods received.',
  ACCOUNTANT: 'Books, invoices, expenses, supplier payments, payroll and reports.',
};

export const permissionLabels: Record<Permission, string> = {
  DASHBOARD: 'See the dashboard',
  SALES_CREATE: 'Sell at the point of sale',
  SALES_VIEW_ALL: 'See the sales of everyone',
  SALES_REFUND: 'Refund sales',
  SALES_DOCUMENTS: 'Make quotations, orders and invoices',
  PRODUCTS_MANAGE: 'Add and change products and prices',
  COSTS_VIEW: 'See cost prices and profit',
  INVENTORY_MANAGE: 'Receive, adjust, count and transfer stock',
  PURCHASING: 'Order from suppliers and receive goods',
  SUPPLIER_PAYMENTS: 'Record supplier invoices and pay them',
  CUSTOMERS_MANAGE: 'Change customers and credit limits',
  EXPENSES: 'Record expenses',
  ACCOUNTING: 'Use the accounts and financial statements',
  REPORTS: 'Open reports',
  HR: 'Manage employees, attendance and leave',
  PAYROLL: 'See salaries and run payroll',
  SHIFTS_MANAGE: 'See and close the shifts of everyone',
  AUDIT: 'Read the audit log',
};

export const moduleLabels: Record<ModuleKey, string> = {
  POS: 'Point of sale',
  INVOICING: 'Quotations and invoices',
  INVENTORY: 'Inventory',
  PURCHASING: 'Purchasing',
  CRM: 'Customer follow-up',
  EXPENSES: 'Expenses',
  ACCOUNTING: 'Accounting',
  HR: 'Staff and payroll',
  BRANCHES: 'Branches and warehouses',
};

export const moduleTexts: Record<ModuleKey, string> = {
  POS: 'Sell at the counter, print receipts and count the cash drawer.',
  INVOICING: 'Quote, take orders and invoice customers who pay later.',
  INVENTORY: 'Track stock, count it, and move it between locations.',
  PURCHASING: 'Order from suppliers, receive goods and pay what you owe.',
  CRM: 'Contacts, call notes and follow-ups for each customer.',
  EXPENSES: 'Record rent, transport and other costs.',
  ACCOUNTING: 'Ledger, bank reconciliation and financial statements.',
  HR: 'Employees, attendance, leave and payroll.',
  BRANCHES: 'More than one shop or store, each with its own stock.',
};

export const businessTypes: Record<string, string> = {
  RETAIL: 'Retail shop',
  SUPERMARKET: 'Supermarket',
  WHOLESALE: 'Wholesale',
  RESTAURANT: 'Restaurant or café',
  PHARMACY: 'Pharmacy',
  FASHION: 'Fashion',
  ELECTRONICS: 'Electronics',
  HARDWARE: 'Hardware',
  SALON: 'Salon or spa',
  SERVICES: 'Services',
  MANUFACTURING: 'Manufacturing',
  OTHER: 'Something else',
};

export const businessSizes: Record<string, string> = {
  SOLO: 'Only me',
  SMALL: '2 to 10 people',
  MEDIUM: '11 to 50 people',
  LARGE: 'More than 50 people',
};

export const accountTypes: Record<string, string> = {
  ASSET: 'Assets',
  LIABILITY: 'Liabilities',
  EQUITY: 'Equity',
  INCOME: 'Income',
  EXPENSE: 'Expenses',
};

export const leaveTypes: Record<string, string> = {
  ANNUAL: 'Annual leave',
  SICK: 'Sick leave',
  PARENTAL: 'Parental leave',
  UNPAID: 'Unpaid leave',
  OTHER: 'Other leave',
};

export const leaveStatuses: Record<string, string> = {
  PENDING: 'Waiting for a decision',
  APPROVED: 'Approved',
  REJECTED: 'Declined',
};

export const attendanceStatuses: Record<string, string> = {
  PRESENT: 'Present',
  LATE: 'Late',
  ABSENT: 'Absent',
  LEAVE: 'On leave',
};

export const employmentTypes: Record<string, string> = {
  FULL_TIME: 'Full time',
  PART_TIME: 'Part time',
  CONTRACT: 'Contract',
  CASUAL: 'Casual',
};

export const activityTypes: Record<string, string> = {
  CALL: 'Call',
  MESSAGE: 'Message',
  EMAIL: 'Email',
  MEETING: 'Meeting',
  NOTE: 'Note',
  TASK: 'Task',
};

export const billStates: Record<string, string> = {
  OPEN: 'Unpaid',
  OVERDUE: 'Overdue',
  PAID: 'Paid',
  VOID: 'Voided',
};

export const documentStatuses: Record<string, string> = {
  DRAFT: 'Draft',
  SENT: 'Sent',
  ACCEPTED: 'Accepted',
  DECLINED: 'Declined',
  CONFIRMED: 'Confirmed',
  CONVERTED: 'Completed',
  CANCELLED: 'Cancelled',
};

export const transferStatuses: Record<string, string> = {
  IN_TRANSIT: 'On the way',
  RECEIVED: 'Received',
  CANCELLED: 'Cancelled',
};

export const toneOf = (status: string): 'ok' | 'warn' | 'bad' | 'muted' =>
  ['PAID', 'APPROVED', 'PRESENT', 'RECEIVED', 'ACCEPTED', 'COMPLETED', 'CONVERTED', 'ACTIVE'].includes(status)
    ? 'ok'
    : ['OVERDUE', 'REJECTED', 'ABSENT', 'DECLINED', 'REFUNDED'].includes(status)
      ? 'bad'
      : ['VOID', 'CANCELLED', 'DRAFT', 'EXPIRED', 'LEAVE'].includes(status)
        ? 'muted'
        : 'warn';

/** Options for a select, translated. */
export const optionsOf = (labels: Record<string, string>, t: (s: string) => string): [string, string][] => Object.entries(labels).map(([k, v]) => [k, t(v)]);

export const purchaseStatuses: Record<string, string> = {
  ORDERED: 'Ordered',
  PARTIALLY_RECEIVED: 'Partly received',
  RECEIVED: 'Received',
  CANCELLED: 'Cancelled',
};

/** Where a ledger entry came from. */
export const sourceLabels: Record<string, string> = {
  SALE: 'Sale',
  REFUND: 'Refund',
  CUSTOMER_PAYMENT: 'Customer payment',
  CUSTOMER_OPENING: 'Customer opening balance',
  EXPENSE: 'Expense',
  EXPENSE_VOID: 'Expense voided',
  STOCK_INITIAL: 'Opening stock',
  STOCK_RECEIVE: 'Stock received',
  STOCK_ADJUSTMENT: 'Stock correction',
  STOCK_TRANSFER_OUT: 'Transfer sent',
  STOCK_TRANSFER_IN: 'Transfer received',
  COST_CHANGE: 'Cost price changed',
  SHIFT: 'Cash drawer count',
  BILL: 'Supplier invoice',
  BILL_VOID: 'Supplier invoice voided',
  SUPPLIER_PAYMENT: 'Supplier payment',
  PURCHASE_RETURN: 'Return to supplier',
  PAYROLL: 'Payroll',
  OPENING: 'Opening balance',
  MANUAL: 'Manual entry',
  TRANSFER: 'Money moved',
  INCOME: 'Money in',
  REVERSAL: 'Reversal',
};
/** Entries people make themselves, which may be reversed. */
export const manualSources = ['MANUAL', 'TRANSFER', 'INCOME', 'OPENING'];

/** Names for the details the audit log keeps with each action. */
export const detailLabels = new Map<string, string>([
  ['name', 'Name'],
  ['number', 'Number'],
  ['total', 'Total'],
  ['amount', 'Amount'],
  ['reason', 'Reason'],
  ['supplier', 'Supplier'],
  ['customer', 'Customer'],
  ['role', 'Role'],
  ['product', 'Product'],
  ['items', 'Items'],
  ['from', 'From'],
  ['to', 'To'],
  ['receiptNumber', 'Receipt'],
  ['refundNumber', 'Refund'],
  ['poNumber', 'Order'],
  ['billNumber', 'Supplier invoice'],
  ['transferNumber', 'Transfer'],
  ['returnNumber', 'Return'],
  ['month', 'Month'],
  ['period', 'Month'],
  ['method', 'Payment method'],
  ['lines', 'Lines'],
  ['date', 'Date'],
  ['before', 'Before'],
  ['after', 'After'],
  ['active', 'Active'],
  ['unitCost', 'Unit cost'],
  ['totalCost', 'Total cost'],
  ['type', 'Type'],
  ['status', 'Status'],
  ['quantity', 'Quantity'],
  ['change', 'Change'],
  ['entry', 'Entry'],
  ['entries', 'Entries'],
  ['entryNumber', 'Entry'],
  ['employees', 'Employees'],
  ['products', 'Products'],
  ['email', 'Email'],
  ['fullName', 'Full name'],
  ['code', 'Code'],
  ['category', 'Category'],
  ['balance', 'Balance'],
  ['balanceAfter', 'Balance after'],
  ['sku', 'Item code'],
  ['barcode', 'Barcode'],
  ['sellingPrice', 'Selling price'],
  ['costPrice', 'Cost price'],
  ['costBefore', 'Cost before'],
  ['costAfter', 'Cost after'],
  ['taxRate', 'Tax rate'],
  ['lowStockThreshold', 'Low-stock alert at'],
  ['trackStock', 'Keep count of stock'],
  ['creditLimit', 'Credit limit'],
  ['creditLimitBefore', 'Credit limit before'],
  ['creditLimitAfter', 'Credit limit after'],
  ['openingFloat', 'Opening cash'],
  ['expectedCash', 'Expected cash'],
  ['countedCash', 'Counted cash'],
  ['variance', 'Difference'],
  ['currency', 'Currency'],
  ['timezone', 'Timezone'],
  ['defaultTaxRate', 'Usual tax rate'],
  ['receiptPrefix', 'Receipt prefix'],
  ['pricesIncludeTax', 'Prices include tax'],
  ['allowNegativeStock', 'Allow selling more than the recorded stock'],
  ['discountsEnabled', 'Allow discounts at checkout'],
  ['requireOpenShift', 'Require an open cash drawer'],
  ['invoiceTermsDays', 'Days to pay an invoice'],
  ['paymentMethods', 'Payment methods'],
  ['permissions', 'Permissions'],
  ['memo', 'Description'],
  ['note', 'Note'],
  ['restockedItems', 'Put back in stock'],
  ['payments', 'Payments'],
  ['voided', 'Voided'],
  ['account', 'Account'],
  ['branchId', 'Branch'],
]);

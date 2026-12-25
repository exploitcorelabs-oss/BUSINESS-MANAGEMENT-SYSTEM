import type { Lang } from '../i18n/core';
export type Role = 'OWNER' | 'MANAGER' | 'CASHIER' | 'SALESPERSON' | 'STOCK_KEEPER' | 'ACCOUNTANT';
export type Permission =
  | 'DASHBOARD' | 'SALES_CREATE' | 'SALES_VIEW_ALL' | 'SALES_REFUND' | 'SALES_DOCUMENTS' | 'PRODUCTS_MANAGE' | 'COSTS_VIEW'
  | 'INVENTORY_MANAGE' | 'PURCHASING' | 'SUPPLIER_PAYMENTS' | 'CUSTOMERS_MANAGE' | 'EXPENSES' | 'ACCOUNTING' | 'REPORTS'
  | 'HR' | 'PAYROLL' | 'SHIFTS_MANAGE' | 'AUDIT';
export type ModuleKey = 'POS' | 'INVOICING' | 'INVENTORY' | 'PURCHASING' | 'CRM' | 'EXPENSES' | 'ACCOUNTING' | 'HR' | 'BRANCHES';
export type PaymentMethod = 'CASH' | 'CARD' | 'MOBILE_MONEY' | 'BANK' | 'CREDIT';
export type SaleStatus = 'COMPLETED' | 'PARTIALLY_REFUNDED' | 'REFUNDED';
export type MovementType = 'INITIAL' | 'SALE' | 'REFUND' | 'RECEIVE' | 'ADJUSTMENT' | 'TRANSFER_OUT' | 'TRANSFER_IN' | 'PURCHASE_RETURN';

// Money arrives as JSON numbers with two decimals; it is converted to integer cents for any arithmetic.
export type Amount = number;

export interface Page<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface Business {
  id: number;
  name: string;
  currency: string;
  timezone: string;
  pricesIncludeTax: boolean;
  defaultTaxRate: number;
  taxLabel: string;
  taxNumber?: string;
  allowNegativeStock: boolean;
  discountsEnabled: boolean;
  receiptPrefix: string;
  address?: string;
  phone?: string;
  receiptFooter?: string;
  requireOpenShift: boolean;
  businessType: string;
  businessSize: string;
  email?: string;
  /** A data URL. */
  logo?: string;
  modules: ModuleKey[];
  paymentMethods: PaymentMethod[];
  receiptShowLogo: boolean;
  receiptShowTax: boolean;
  invoiceTermsDays: number;
  onboardingCompleted: boolean;
}

export interface Branch {
  id: number;
  name: string;
  code: string;
  type: 'STORE' | 'WAREHOUSE';
  address?: string;
  phone?: string;
  isDefault: boolean;
  active: boolean;
  staffCount?: number;
}

export interface User {
  id: number;
  email: string;
  fullName: string;
  role: Role;
  active: boolean;
  lastLoginAt?: string;
  /** Interface language the user picked; absent until they pick one. */
  language?: Lang;
  createdAt: string;
  username?: string;
  /** Set when the user works in one branch only. */
  branchId?: number;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  mutedNotifications: string[];
}

export interface LoginResponse {
  token: string;
  expiresAt: string;
  user: User;
  business: Business;
  permissions: Permission[];
}

export interface Product {
  id: number;
  name: string;
  barcode?: string;
  category?: string;
  sellingPrice: Amount;
  costPrice?: Amount;
  stockQuantity: number;
  lowStockThreshold: number;
  taxRate: number;
  active: boolean;
  lowStock: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  sku?: string;
  unit?: string;
  description?: string;
  trackStock: boolean;
  trackBatches: boolean;
  familyId?: number;
  variantLabel?: string;
  /** Stock in the branch being worked in; stockQuantity covers every branch. */
  branchStock?: number;
}

export interface Customer {
  id: number;
  name: string;
  phone?: string;
  email?: string;
  notes?: string;
  /** Absent: the customer cannot buy on credit. */
  creditLimit?: Amount;
  /** What the customer owes; negative means the business owes them. */
  balance: Amount;
  createdAt: string;
  company?: string;
  address?: string;
  taxNumber?: string;
  segment?: string;
}

export interface SaleSummary {
  id: number;
  receiptNumber: string;
  createdAt: string;
  cashierId: number;
  cashierName: string;
  customerId?: number;
  customerName?: string;
  status: SaleStatus;
  total: Amount;
  refundedTotal: Amount;
  paymentMethods: PaymentMethod[];
  kind: 'COUNTER' | 'INVOICE';
}

export interface SaleItem {
  id: number;
  lineNo: number;
  productId: number;
  productName: string;
  barcode?: string;
  unitPrice: Amount;
  quantity: number;
  discountAmount: Amount;
  taxRate: number;
  taxAmount: Amount;
  lineTotal: Amount;
  refundedQuantity: number;
}

export interface Payment {
  id: number;
  method: PaymentMethod;
  amount: Amount;
  amountTendered: Amount;
  reference?: string;
}

export interface RefundItem {
  id: number;
  saleItemId: number;
  productName: string;
  quantity: number;
  amount: Amount;
  taxAmount: Amount;
  restocked: boolean;
}

export interface Refund {
  id: number;
  refundNumber: string;
  saleId: number;
  receiptNumber: string;
  userId: number;
  userName: string;
  reason: string;
  method: PaymentMethod;
  total: Amount;
  taxTotal: Amount;
  createdAt: string;
  items: RefundItem[];
}

export interface SaleDetail {
  id: number;
  receiptNumber: string;
  createdAt: string;
  cashierId: number;
  cashierName: string;
  customerId?: number;
  customerName?: string;
  status: SaleStatus;
  pricesIncludeTax: boolean;
  subtotal: Amount;
  discountTotal: Amount;
  taxTotal: Amount;
  total: Amount;
  amountPaid: Amount;
  amountTendered: Amount;
  changeDue: Amount;
  refundedTotal: Amount;
  note?: string;
  items: SaleItem[];
  payments: Payment[];
  refunds: Refund[];
  business: Business;
  kind: 'COUNTER' | 'INVOICE';
  dueDate?: string;
  branch?: { name: string; address?: string; phone?: string };
  customer?: { name: string; company?: string; address?: string; phone?: string; email?: string; taxNumber?: string };
}

export interface Movement {
  id: number;
  productId: number;
  productName?: string;
  productBarcode?: string;
  quantityChange: number;
  quantityAfter: number;
  type: MovementType;
  reason?: string;
  userId: number;
  userName?: string;
  saleId?: number;
  receiptNumber?: string;
  refundId?: number;
  createdAt: string;
}

export interface MethodTotal {
  method: PaymentMethod;
  count: number;
  amount: Amount;
}

export interface ReportSummary {
  currency: string;
  salesCount: number;
  subtotal: Amount;
  discountTotal: Amount;
  taxTotal: Amount;
  salesTotal: Amount;
  refundCount: number;
  refundTotal: Amount;
  refundTaxTotal: Amount;
  netSales: Amount;
  paymentsByMethod: MethodTotal[];
  refundsByMethod: MethodTotal[];
  netByMethod: MethodTotal[];
  profit: { estimatedGrossProfit: Amount; revenueWithCost: Amount; revenueWithoutCost: Amount; note: string };
  lowStockCount: number;
  expensesTotal: Amount;
  expensesByCategory: { category: string; amount: Amount }[];
  estimatedNetProfit: Amount;
  creditCollected: Amount;
  outstandingCredit: Amount;
}

export interface ProductSales {
  productId: number;
  productName: string;
  barcode?: string;
  category?: string;
  quantitySold: number;
  quantityRefunded: number;
  salesAmount: Amount;
  refundedAmount: Amount;
  netAmount: Amount;
}

export interface DailyTotal {
  day: string;
  salesCount: number;
  salesTotal: Amount;
  refundTotal: Amount;
}

export interface StockRow {
  productId: number;
  name: string;
  barcode?: string;
  category?: string;
  stockQuantity: number;
  lowStockThreshold: number;
  lowStock: boolean;
  sellingPrice: Amount;
  costPrice?: Amount;
  stockCostValue?: Amount;
}

export interface AuditEntry {
  id: number;
  userId?: number;
  userName?: string;
  action: string;
  entityType: string;
  entityId?: number;
  details?: string;
  createdAt: string;
}

export interface ApiErrorBody {
  status: number;
  code: string;
  message: string;
  fieldErrors?: { field: string; message: string }[];
  details?: { product?: Product };
}

// Customer accounts (credit)
export type LedgerType = 'CREDIT_SALE' | 'PAYMENT' | 'REFUND' | 'OPENING';

export interface LedgerEntry {
  id: number;
  type: LedgerType;
  amount: Amount;
  balanceAfter: Amount;
  method?: PaymentMethod;
  reference?: string;
  note?: string;
  saleId?: number;
  receiptNumber?: string;
  refundId?: number;
  userName: string;
  createdAt: string;
}

export interface CustomerStatement {
  customerId: number;
  customerName: string;
  phone?: string;
  creditLimit?: Amount;
  balance: Amount;
  entries: LedgerEntry[];
}

export interface Debtor {
  customerId: number;
  name: string;
  phone?: string;
  creditLimit?: Amount;
  balance: Amount;
  current: Amount;
  days31to60: Amount;
  days61to90: Amount;
  over90: Amount;
  oldestUnpaidDate?: string;
  lastPaymentAt?: string;
}

export interface DebtorsReport {
  currency: string;
  totalOwed: Amount;
  current: Amount;
  days31to60: Amount;
  days61to90: Amount;
  over90: Amount;
  debtors: Debtor[];
}

// Expenses
export type ExpenseMethod = 'CASH' | 'CARD' | 'MOBILE_MONEY' | 'BANK';

export interface Expense {
  id: number;
  expenseDate: string;
  category: string;
  description?: string;
  amount: Amount;
  method: ExpenseMethod;
  reference?: string;
  paidTo?: string;
  userName: string;
  voided: boolean;
  voidReason?: string;
  voidedByName?: string;
  voidedAt?: string;
  createdAt: string;
}

export interface ExpenseList extends Page<Expense> {
  total: Amount;
  byCategory: { category: string; count: number; amount: Amount }[];
}

// Purchasing
export type PurchaseOrderStatus = 'ORDERED' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'CANCELLED';

export interface Supplier {
  id: number;
  name: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  active: boolean;
  openOrders: number;
  balance: Amount;
  paymentDays: number;
  createdAt: string;
}

export interface PurchaseOrderLine {
  id: number;
  productId: number;
  productName: string;
  barcode?: string;
  quantityOrdered: number;
  quantityReceived: number;
  unitCost: Amount;
  lineTotal: Amount;
  currentStock: number;
}

export interface PurchaseOrder {
  id: number;
  poNumber: string;
  supplierId: number;
  supplierName: string;
  supplierPhone?: string;
  branchName?: string;
  status: PurchaseOrderStatus;
  expectedDate?: string;
  note?: string;
  totalCost: Amount;
  receivedCost: Amount;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  items: PurchaseOrderLine[];
}

export interface ReorderSuggestion {
  productId: number;
  name: string;
  barcode?: string;
  category?: string;
  stock: number;
  lowStockThreshold: number;
  onOrder: number;
  averageDailySales: number;
  daysOfStockLeft?: number;
  suggestedQuantity: number;
  lastUnitCost?: Amount;
}

// Cash drawer shifts
export interface ShiftMovement {
  id: number;
  type: 'PAY_IN' | 'PAY_OUT';
  amount: Amount;
  reason: string;
  userName: string;
  createdAt: string;
}

export interface Shift {
  id: number;
  userId: number;
  userName: string;
  status: 'OPEN' | 'CLOSED';
  openingFloat: Amount;
  openedAt: string;
  closedAt?: string;
  expectedCash: Amount;
  countedCash?: Amount;
  variance?: Amount;
  closingNote?: string;
  closedByName?: string;
  takings: {
    salesCount: number;
    cashSales: Amount;
    cardSales: Amount;
    mobileMoneySales: Amount;
    bankSales: Amount;
    creditSales: Amount;
    cashRefunds: Amount;
    cashDebtRepayments: Amount;
    payIns: Amount;
    payOuts: Amount;
  };
  movements: ShiftMovement[];
}

import type { Lang } from '../i18n/core';
export type Role = 'OWNER' | 'MANAGER' | 'CASHIER';
export type PaymentMethod = 'CASH' | 'CARD' | 'MOBILE_MONEY';
export type SaleStatus = 'COMPLETED' | 'PARTIALLY_REFUNDED' | 'REFUNDED';
export type MovementType = 'INITIAL' | 'SALE' | 'REFUND' | 'RECEIVE' | 'ADJUSTMENT';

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
}

export interface LoginResponse {
  token: string;
  expiresAt: string;
  user: User;
  business: Business;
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
}

export interface Customer {
  id: number;
  name: string;
  phone?: string;
  email?: string;
  notes?: string;
  createdAt: string;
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

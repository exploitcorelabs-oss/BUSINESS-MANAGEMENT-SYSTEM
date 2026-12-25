// Names of the reports and their columns. English text; shown through t().
export interface ReportInfo {
  title: string;
  text: string;
  /** The report shows how things stand now, so a period makes no difference. */
  now?: boolean;
}

export const reportGroups: { title: string; keys: string[] }[] = [
  { title: 'Sales', keys: ['sales-by-day', 'sales-by-month', 'sales-by-product', 'sales-by-category', 'sales-by-customer', 'sales-by-staff', 'sales-by-branch', 'sales-by-hour', 'payment-methods', 'discounts'] },
  { title: 'Stock', keys: ['stock-valuation', 'stock-by-category', 'low-stock', 'stock-movements', 'slow-stock'] },
  { title: 'Purchasing', keys: ['purchases-by-supplier', 'purchases-by-product', 'supplier-balances'] },
  { title: 'Money', keys: ['profit-loss', 'cash-flow', 'expenses-by-category', 'expenses-by-month', 'customer-balances', 'tax-on-sales', 'tax-summary'] },
  { title: 'Staff', keys: ['attendance', 'payroll'] },
];

export const reportInfo: Record<string, ReportInfo> = {
  'sales-by-day': { title: 'Sales by day', text: 'What came in each day, after returns.' },
  'sales-by-month': { title: 'Sales by month', text: 'Compare months over a longer period.' },
  'sales-by-product': { title: 'Sales by product', text: 'What sells, and what earns the most.' },
  'sales-by-category': { title: 'Sales by category', text: 'The same, grouped by category.' },
  'sales-by-customer': { title: 'Sales by customer', text: 'Who buys the most from you.' },
  'sales-by-staff': { title: 'Sales by employee', text: 'What each person sold.' },
  'sales-by-branch': { title: 'Sales by branch', text: 'How your locations compare.' },
  'sales-by-hour': { title: 'Sales by time of day', text: 'Find the busy hours and plan staff.' },
  'payment-methods': { title: 'Payment methods', text: 'Cash, card, mobile money and credit.' },
  discounts: { title: 'Discounts given', text: 'Each sale with a discount and who gave it.' },
  'stock-valuation': { title: 'Stock value', text: 'What your stock cost and what it can sell for.', now: true },
  'stock-by-category': { title: 'Stock by category', text: 'Where your money sits on the shelf.', now: true },
  'low-stock': { title: 'Low stock', text: 'Products at or below their alert level.', now: true },
  'stock-movements': { title: 'Stock movement summary', text: 'Opening stock, what moved, and closing stock.' },
  'slow-stock': { title: 'Stock that does not sell', text: 'In stock, but not sold in the period.' },
  'purchases-by-supplier': { title: 'Purchases by supplier', text: 'Received, invoiced, returned and paid.' },
  'purchases-by-product': { title: 'Purchases by product', text: 'How much you bought and at what cost.' },
  'supplier-balances': { title: 'What you owe suppliers', text: 'Unpaid supplier invoices.', now: true },
  'profit-loss': { title: 'Profit and loss', text: 'Income, costs and what is left.' },
  'cash-flow': { title: 'Cash flow', text: 'Where money came from and where it went.' },
  'expenses-by-category': { title: 'Expenses by category', text: 'What running the business costs.' },
  'expenses-by-month': { title: 'Expenses by month', text: 'How running costs develop.' },
  'customer-balances': { title: 'What customers owe', text: 'Unpaid sales by age.', now: true },
  'tax-on-sales': { title: 'Tax by rate', text: 'Sales and tax for each tax rate.' },
  'tax-summary': { title: 'Tax summary', text: 'Tax collected, tax paid and what is due.' },
  attendance: { title: 'Attendance', text: 'Days and hours worked by each person.' },
  payroll: { title: 'Payroll', text: 'Salaries paid each month.' },
};

export const reportColumns: Record<string, string> = {
  date: 'Date', month: 'Month', product: 'Product', category: 'Category', customer: 'Customer', employee: 'Employee', branch: 'Branch', hour: 'Hour',
  method: 'Payment method', receipt: 'Receipt', supplier: 'Supplier', phone: 'Phone', section: 'Section', account: 'Account',
  saleCount: 'Number of sales', quantity: 'Quantity', sales: 'Sales', returns: 'Returns', netSales: 'Net sales', tax: 'Tax', grossProfit: 'Gross profit', margin: 'Margin',
  received: 'Received', refunded: 'Refunded', net: 'Net', total: 'Total', discount: 'Discount', deliveries: 'Deliveries', invoiced: 'Invoiced', returned: 'Returned', paid: 'Paid', owed: 'Owed',
  cost: 'Cost', averageCost: 'Average cost', stock: 'Stock', costPrice: 'Cost price', costValue: 'Value at cost', sellingPrice: 'Selling price', retailValue: 'Value at selling price', products: 'Products',
  alertLevel: 'Alert at', opening: 'Opening', sold: 'Sold', transfers: 'Transfers', corrections: 'Corrections', closing: 'Closing', lastSold: 'Last sold',
  entries: 'Entries', amount: 'Amount', days0: '0–30 days', days31: '31–60 days', days61: '61–90 days', days91: 'Over 90 days', notDue: 'Not due yet', overdue: 'Overdue',
  present: 'Present', late: 'Late', absent: 'Absent', leave: 'On leave', hours: 'Hours', employees: 'Employees', gross: 'Before deductions', deductions: 'Deductions',
  taxRate: 'Tax rate', taxCollected: 'Tax collected', taxPaid: 'Tax paid', taxDue: 'Tax due',
};

export const reportCodes: Record<string, string> = {
  CASH: 'Cash', CARD: 'Card', MOBILE_MONEY: 'Mobile money', BANK: 'Bank transfer', CREDIT: 'On credit',
  INCOME: 'Income', TOTAL_INCOME: 'Total income', COST_OF_SALES: 'Cost of what you sold', GROSS_PROFIT: 'Gross profit', EXPENSE: 'Expenses', TOTAL_EXPENSES: 'Total expenses', NET_PROFIT: 'Net profit',
  OPENING_CASH: 'Money at the start', CUSTOMERS: 'From selling', SUPPLIERS: 'For stock', EXPENSES: 'Running costs', OTHER_OPERATING: 'Other day-to-day', INVESTING: 'Equipment and investments',
  FINANCING: 'Owner and loans', OPENING: 'Opening balances', NET_CASH: 'Change in money', CLOSING_CASH: 'Money at the end',
};

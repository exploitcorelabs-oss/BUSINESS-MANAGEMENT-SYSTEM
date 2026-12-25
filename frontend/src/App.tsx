import { lazy, Suspense, type ReactElement } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { ModuleKey, Permission } from './api/types';
import { useAuth } from './auth/AuthContext';
import Layout from './components/Layout';
import { Empty, Spinner } from './components/ui';
import { useT } from './i18n/I18nProvider';
import LoginPage from './pages/auth/LoginPage';

// Each area loads when it is first opened, so the till starts fast on a slow connection.
const RegisterPage = lazy(() => import('./pages/auth/RegisterPage'));
const ForgotPasswordPage = lazy(() => import('./pages/auth/PasswordPages').then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import('./pages/auth/PasswordPages').then((m) => ({ default: m.ResetPasswordPage })));
const VerifyEmailPage = lazy(() => import('./pages/auth/PasswordPages').then((m) => ({ default: m.VerifyEmailPage })));
const OnboardingPage = lazy(() => import('./pages/OnboardingPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const MyDayPage = lazy(() => import('./pages/MyDayPage'));
const CheckoutPage = lazy(() => import('./pages/CheckoutPage'));
const SalesPage = lazy(() => import('./pages/sales/SalesPage'));
const SaleDetailPage = lazy(() => import('./pages/sales/SaleDetailPage'));
const DocumentsPage = lazy(() => import('./pages/sales/DocumentsPage'));
const DocumentPage = lazy(() => import('./pages/sales/DocumentPage'));
const DocumentEditor = lazy(() => import('./pages/sales/DocumentEditor'));
const InvoicesPage = lazy(() => import('./pages/sales/InvoicesPage'));
const ShiftPage = lazy(() => import('./pages/sales/ShiftPage'));
const CustomersPage = lazy(() => import('./pages/customers/CustomersPage'));
const CustomerPage = lazy(() => import('./pages/customers/CustomerPage'));
const DebtorsPage = lazy(() => import('./pages/customers/DebtorsPage'));
const FollowUpsPage = lazy(() => import('./pages/customers/FollowUpsPage'));
const ProductsPage = lazy(() => import('./pages/stock/ProductsPage'));
const ProductPage = lazy(() => import('./pages/stock/ProductPage'));
const ImportPage = lazy(() => import('./pages/stock/ImportPage'));
const StockLevelsPage = lazy(() => import('./pages/stock/StockLevelsPage'));
const StockCountPage = lazy(() => import('./pages/stock/StockCountPage'));
const MovementsPage = lazy(() => import('./pages/stock/MovementsPage'));
const BatchesPage = lazy(() => import('./pages/stock/BatchesPage'));
const TransfersPage = lazy(() => import('./pages/stock/TransfersPage'));
const TransferPage = lazy(() => import('./pages/stock/TransferPage'));
const OrdersPage = lazy(() => import('./pages/purchasing/OrdersPage'));
const OrderPage = lazy(() => import('./pages/purchasing/OrderPage'));
const OrderEditor = lazy(() => import('./pages/purchasing/OrderEditor'));
const ReorderPage = lazy(() => import('./pages/purchasing/ReorderPage'));
const GoodsPage = lazy(() => import('./pages/purchasing/GoodsPage'));
const BillsPage = lazy(() => import('./pages/purchasing/BillsPage'));
const SuppliersPage = lazy(() => import('./pages/purchasing/SuppliersPage'));
const SupplierPage = lazy(() => import('./pages/purchasing/SupplierPage'));
const ExpensesPage = lazy(() => import('./pages/money/ExpensesPage'));
const StatementsPage = lazy(() => import('./pages/money/StatementsPage'));
const AccountsPage = lazy(() => import('./pages/money/AccountsPage'));
const LedgerPage = lazy(() => import('./pages/money/LedgerPage'));
const JournalPage = lazy(() => import('./pages/money/JournalPage'));
const ReconcilePage = lazy(() => import('./pages/money/ReconcilePage'));
const EmployeesPage = lazy(() => import('./pages/staff/EmployeesPage'));
const EmployeePage = lazy(() => import('./pages/staff/EmployeePage'));
const AttendancePage = lazy(() => import('./pages/staff/AttendancePage'));
const LeavePage = lazy(() => import('./pages/staff/LeavePage'));
const PayrollPage = lazy(() => import('./pages/staff/PayrollPage'));
const PayrollRunPage = lazy(() => import('./pages/staff/PayrollRunPage'));
const ReportsPage = lazy(() => import('./pages/reports/ReportsPage'));
const ReportPage = lazy(() => import('./pages/reports/ReportPage'));
const SettingsPage = lazy(() => import('./pages/settings/SettingsPage'));
const AccountPage = lazy(() => import('./pages/AccountPage'));

/** Explains why a page is closed to this person. The server enforces the same rules on every request. */
function Allow({ any, module, children }: { any?: Permission[]; module?: ModuleKey; children: ReactElement }) {
  const { has, uses, user } = useAuth();
  const t = useT();
  if (module && !uses(module)) {
    return (
      <Empty icon="gear" title={t('This part is switched off')}>
        {user?.role === 'OWNER' ? t('Turn it on under Settings, Modules.') : t('The owner can turn it on in Settings.')}
      </Empty>
    );
  }
  if (any && !has(...any)) {
    return (
      <Empty icon="shield" title={t('Your role does not have access to this page.')}>
        {t('Ask the owner if you need it for your work.')}
      </Empty>
    );
  }
  return children;
}

export default function App() {
  const { user, business, loading, has } = useAuth();
  const t = useT();
  const { pathname } = useLocation();
  if (loading) return <Spinner label={t('Loading your business…')} />;

  const always = (
    <>
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
    </>
  );
  if (!user) {
    return (
      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          {always}
          <Route path="*" element={<LoginPage />} />
        </Routes>
      </Suspense>
    );
  }
  if (user.role === 'OWNER' && !business?.onboardingCompleted && !['/reset-password', '/verify-email'].includes(pathname)) {
    return (
      <Suspense fallback={<Spinner />}>
        <OnboardingPage />
      </Suspense>
    );
  }
  const page = (element: ReactElement, any?: Permission[], module?: ModuleKey) => (any || module ? <Allow any={any} module={module}>{element}</Allow> : element);
  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        {always}
        <Route element={<Layout />}>
          <Route index element={has('DASHBOARD') ? <DashboardPage /> : <Navigate to="/my-day" replace />} />
          <Route path="my-day" element={<MyDayPage />} />
          <Route path="checkout" element={page(<CheckoutPage />, ['SALES_CREATE'], 'POS')} />

          <Route path="sales" element={<SalesPage />} />
          <Route path="sales/:id" element={<SaleDetailPage />} />
          <Route path="cash-drawer" element={page(<ShiftPage />, ['SALES_CREATE', 'SHIFTS_MANAGE'], 'POS')} />
          <Route path="invoices" element={page(<InvoicesPage />, ['SALES_DOCUMENTS', 'ACCOUNTING'], 'INVOICING')} />
          <Route path="invoices/new" element={page(<DocumentEditor kind="INVOICE" />, ['SALES_DOCUMENTS'], 'INVOICING')} />
          {(['QUOTE', 'ORDER'] as const).map((kind) => {
            const path = kind === 'QUOTE' ? 'quotes' : 'orders';
            return (
              <Route key={kind} path={path}>
                <Route index element={page(<DocumentsPage key={kind} kind={kind} />, ['SALES_DOCUMENTS'], 'INVOICING')} />
                <Route path="new" element={page(<DocumentEditor key={kind} kind={kind} />, ['SALES_DOCUMENTS'], 'INVOICING')} />
                <Route path=":id" element={page(<DocumentPage />, ['SALES_DOCUMENTS', 'SALES_VIEW_ALL'], 'INVOICING')} />
                <Route path=":id/edit" element={page(<DocumentEditor key={kind} kind={kind} />, ['SALES_DOCUMENTS'], 'INVOICING')} />
              </Route>
            );
          })}

          <Route path="customers" element={<CustomersPage />} />
          <Route path="customers/:id" element={<CustomerPage />} />
          <Route path="debtors" element={page(<DebtorsPage />, ['CUSTOMERS_MANAGE'])} />
          <Route path="follow-ups" element={page(<FollowUpsPage />, ['CUSTOMERS_MANAGE'], 'CRM')} />

          <Route path="products" element={<ProductsPage />} />
          <Route path="products/import" element={page(<ImportPage />, ['PRODUCTS_MANAGE'])} />
          <Route path="products/:id" element={<ProductPage />} />
          <Route path="inventory" element={page(<StockLevelsPage />, ['INVENTORY_MANAGE'], 'INVENTORY')} />
          <Route path="inventory/count" element={page(<StockCountPage />, ['INVENTORY_MANAGE'], 'INVENTORY')} />
          <Route path="inventory/movements" element={page(<MovementsPage />, ['INVENTORY_MANAGE'], 'INVENTORY')} />
          <Route path="inventory/batches" element={page(<BatchesPage />, ['INVENTORY_MANAGE'], 'INVENTORY')} />
          <Route path="transfers" element={page(<TransfersPage />, ['INVENTORY_MANAGE'], 'BRANCHES')} />
          <Route path="transfers/:id" element={page(<TransferPage />, ['INVENTORY_MANAGE'], 'BRANCHES')} />

          <Route path="purchasing" element={page(<OrdersPage />, ['PURCHASING'], 'PURCHASING')} />
          <Route path="purchasing/new" element={page(<OrderEditor />, ['PURCHASING'], 'PURCHASING')} />
          <Route path="purchasing/reorder" element={page(<ReorderPage />, ['PURCHASING'], 'PURCHASING')} />
          <Route path="purchasing/:id" element={page(<OrderPage />, ['PURCHASING'], 'PURCHASING')} />
          <Route path="goods" element={page(<GoodsPage />, ['PURCHASING', 'SUPPLIER_PAYMENTS'], 'PURCHASING')} />
          <Route path="bills" element={page(<BillsPage />, ['SUPPLIER_PAYMENTS'], 'PURCHASING')} />
          <Route path="suppliers" element={page(<SuppliersPage />, ['PURCHASING', 'SUPPLIER_PAYMENTS'], 'PURCHASING')} />
          <Route path="suppliers/:id" element={page(<SupplierPage />, ['PURCHASING', 'SUPPLIER_PAYMENTS'], 'PURCHASING')} />

          <Route path="expenses" element={page(<ExpensesPage />, ['EXPENSES'], 'EXPENSES')} />
          <Route path="accounting" element={page(<StatementsPage />, ['ACCOUNTING'], 'ACCOUNTING')} />
          <Route path="accounting/accounts" element={page(<AccountsPage />, ['ACCOUNTING'], 'ACCOUNTING')} />
          <Route path="accounting/accounts/:id" element={page(<LedgerPage />, ['ACCOUNTING'], 'ACCOUNTING')} />
          <Route path="accounting/journal" element={page(<JournalPage />, ['ACCOUNTING'], 'ACCOUNTING')} />
          <Route path="accounting/reconcile" element={page(<ReconcilePage />, ['ACCOUNTING'], 'ACCOUNTING')} />

          <Route path="staff" element={page(<EmployeesPage />, ['HR'], 'HR')} />
          <Route path="staff/:id" element={page(<EmployeePage />, ['HR'], 'HR')} />
          <Route path="attendance" element={page(<AttendancePage />, ['HR'], 'HR')} />
          <Route path="leave" element={page(<LeavePage />, ['HR'], 'HR')} />
          <Route path="payroll" element={page(<PayrollPage />, ['PAYROLL'], 'HR')} />
          <Route path="payroll/:id" element={page(<PayrollRunPage />, ['PAYROLL'], 'HR')} />

          <Route path="reports" element={page(<ReportsPage />, ['REPORTS'])} />
          <Route path="reports/:key" element={page(<ReportPage />, ['REPORTS'])} />
          <Route path="settings/*" element={<SettingsPage />} />
          <Route path="account/*" element={<AccountPage />} />
          <Route path="users" element={<Navigate to="/settings/users" replace />} />
          <Route path="audit" element={<Navigate to="/settings/audit" replace />} />
          <Route path="*" element={<Empty icon="search" title={t('There is no page here')}>{t('Use the menu or the search at the top to find what you need.')}</Empty>} />
        </Route>
      </Routes>
    </Suspense>
  );
}

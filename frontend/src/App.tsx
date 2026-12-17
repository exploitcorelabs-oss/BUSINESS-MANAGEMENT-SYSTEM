import { Navigate, Route, Routes } from 'react-router-dom';
import type { ReactElement } from 'react';
import type { Role } from './api/types';
import { useAuth } from './auth/AuthContext';
import Layout from './components/Layout';
import { useT } from './i18n/I18nProvider';
import { Spinner } from './components/ui';
import AccountPage from './pages/AccountPage';
import AuditPage from './pages/AuditPage';
import CheckoutPage from './pages/CheckoutPage';
import CustomersPage from './pages/CustomersPage';
import ExpensesPage from './pages/ExpensesPage';
import HomePage from './pages/HomePage';
import InventoryPage from './pages/InventoryPage';
import LoginPage from './pages/LoginPage';
import ProductsPage from './pages/ProductsPage';
import PurchasingPage from './pages/PurchasingPage';
import RegisterPage from './pages/RegisterPage';
import ReportsPage from './pages/ReportsPage';
import SaleDetailPage from './pages/SaleDetailPage';
import SalesPage from './pages/SalesPage';
import SettingsPage from './pages/SettingsPage';
import ShiftPage from './pages/ShiftPage';
import UsersPage from './pages/UsersPage';

/** Hides pages a role cannot use. The server enforces the same rules on every request. */
function Allow({ roles, children }: { roles: Role[]; children: ReactElement }) {
  const { can } = useAuth();
  const t = useT();
  return can(...roles) ? children : <div className="state empty">{t('Your role does not have access to this page.')}</div>;
}

export default function App() {
  const { user, loading } = useAuth();
  const t = useT();
  if (loading) return <Spinner label={t('Loading your business…')} />;
  if (!user) {
    return (
      <Routes>
        <Route path="/register" element={<RegisterPage />} />
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }
  const managers: Role[] = ['OWNER', 'MANAGER'];
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="checkout" element={<CheckoutPage />} />
        <Route path="sales" element={<SalesPage />} />
        <Route path="sales/:id" element={<SaleDetailPage />} />
        <Route path="products" element={<ProductsPage />} />
        <Route path="customers" element={<CustomersPage />} />
        <Route path="cash-drawer" element={<ShiftPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="inventory" element={<Allow roles={managers}><InventoryPage /></Allow>} />
        <Route path="purchasing" element={<Allow roles={managers}><PurchasingPage /></Allow>} />
        <Route path="expenses" element={<Allow roles={managers}><ExpensesPage /></Allow>} />
        <Route path="reports" element={<Allow roles={managers}><ReportsPage /></Allow>} />
        <Route path="users" element={<Allow roles={['OWNER']}><UsersPage /></Allow>} />
        <Route path="settings" element={<Allow roles={['OWNER']}><SettingsPage /></Allow>} />
        <Route path="audit" element={<Allow roles={['OWNER']}><AuditPage /></Allow>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

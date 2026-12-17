import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import type { Role } from '../api/types';
import { useState } from 'react';
import { useT } from '../i18n/I18nProvider';
import LanguageSwitch from './LanguageSwitch';

const links: { to: string; label: string; roles: Role[] }[] = [
  { to: '/', label: 'Home', roles: ['OWNER', 'MANAGER', 'CASHIER'] },
  { to: '/checkout', label: 'New sale', roles: ['OWNER', 'MANAGER', 'CASHIER'] },
  { to: '/sales', label: 'Sales', roles: ['OWNER', 'MANAGER', 'CASHIER'] },
  { to: '/cash-drawer', label: 'Cash drawer', roles: ['OWNER', 'MANAGER', 'CASHIER'] },
  { to: '/products', label: 'Products', roles: ['OWNER', 'MANAGER', 'CASHIER'] },
  { to: '/inventory', label: 'Inventory', roles: ['OWNER', 'MANAGER'] },
  { to: '/purchasing', label: 'Purchasing', roles: ['OWNER', 'MANAGER'] },
  { to: '/customers', label: 'Customers', roles: ['OWNER', 'MANAGER', 'CASHIER'] },
  { to: '/expenses', label: 'Expenses', roles: ['OWNER', 'MANAGER'] },
  { to: '/reports', label: 'Reports', roles: ['OWNER', 'MANAGER'] },
  { to: '/users', label: 'Users', roles: ['OWNER'] },
  { to: '/settings', label: 'Settings', roles: ['OWNER'] },
  { to: '/audit', label: 'Audit log', roles: ['OWNER'] },
];

const roleNames: Record<Role, string> = { OWNER: 'Owner', MANAGER: 'Manager', CASHIER: 'Cashier' };

export default function Layout() {
  const { user, business, signOut } = useAuth();
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!user) return null;
  return (
    <div className="shell">
      <header className="topbar no-print">
        <button className="btn btn-ghost menu-toggle" onClick={() => setOpen(!open)} aria-label={t('Menu')}>
          ☰
        </button>
        <div className="brand">{business?.name ?? 'BMS'}</div>
        <div className="topbar-user">
          <span className="muted">
            {user.fullName} · {t(roleNames[user.role])}
          </span>
          <LanguageSwitch />
          <NavLink to="/account" className="btn btn-small">{t('My account')}</NavLink>
          <button className="btn btn-small" onClick={signOut}>
            {t('Sign out')}
          </button>
        </div>
      </header>
      <nav className={'sidenav no-print' + (open ? ' open' : '')} onClick={() => setOpen(false)}>
        {links
          .filter((l) => l.roles.includes(user.role))
          .map((l) => (
            <NavLink key={l.to} to={l.to} end={l.to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
              {t(l.label)}
            </NavLink>
          ))}
      </nav>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}

import { Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth, useBusiness } from '../auth/AuthContext';
import { useT } from '../i18n/I18nProvider';
import { money } from '../lib/format';
import { roleLabels } from '../lib/labels';
import { useDebounced } from '../lib/useAsync';
import Icon, { Mark, type IconName } from './Icon';
import LanguageSwitch from './LanguageSwitch';
import { allowed, navigation, type NavGroup } from './nav';
import { NotificationBell } from './Notifications';
import { Skeleton, useDismiss } from './ui';

const matches = (path: string, to: string) => (to === '/' ? path === '/' : path === to || path.startsWith(to + '/'));

/** The nav entry for the current page: the longest path that covers it. */
function currentLink(path: string, groups: NavGroup[]): string {
  const links = groups.flatMap((g) => g.children ?? [g]).map((l) => l.to);
  return links.filter((to) => matches(path, to)).sort((a, b) => b.length - a.length)[0] ?? '';
}

export default function Layout() {
  const { user, business, has, uses, branchId } = useAuth();
  const t = useT();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [rail, setRail] = useState(localStorage.getItem('bms.rail') === '1');

  const groups = useMemo(
    () =>
      navigation
        .filter((g) => allowed(g, has, uses))
        .map((g) => ({ ...g, children: g.children?.filter((c) => allowed(c, has, uses)) }))
        .filter((g) => !g.children || g.children.length > 0),
    [has, uses],
  );
  const here = currentLink(pathname, groups);

  useEffect(() => {
    setOpen(false);
    if (pathname !== '/checkout') window.scrollTo(0, 0);
  }, [pathname]);
  useEffect(() => localStorage.setItem('bms.rail', rail ? '1' : '0'), [rail]);

  if (!user) return null;
  return (
    <div className={'shell' + (rail ? ' rail' : '')}>
      {open && <button className="nav-scrim" aria-label={t('Close')} onClick={() => setOpen(false)} />}
      <nav className={'sidenav no-print' + (open ? ' open' : '')} aria-label={t('Main menu')}>
        <div className="sidenav-brand">
          {business?.logo ? <img src={business.logo} alt="" /> : <Mark size={28} />}
          <span>{business?.name}</span>
        </div>
        <div className="sidenav-scroll">
          {groups.map((g) => (
            <Group key={g.to + g.label} group={g} here={here} rail={rail} />
          ))}
        </div>
        <div className="sidenav-foot">
          {(user.role === 'OWNER' || has('AUDIT')) && (
            <NavLink to="/settings" className="nav-item" title={rail ? t('Settings') : undefined}>
              <Icon name="gear" />
              <span>{t('Settings')}</span>
            </NavLink>
          )}
          <button className="nav-item rail-toggle" onClick={() => setRail(!rail)} aria-pressed={rail} title={rail ? t('Widen the menu') : undefined}>
            <Icon name="sidebar" />
            <span>{t('Narrow the menu')}</span>
          </button>
        </div>
      </nav>
      <div>
        <header className="topbar no-print">
          <button className="icon-btn menu-toggle" onClick={() => setOpen(true)} aria-label={t('Menu')}>
            <Icon name="menu" size={20} />
          </button>
          <BranchSwitch />
          <span className="spacer" />
          <GlobalSearch />
          <NotificationBell />
          <ProfileMenu />
        </header>
        {/* A new key per branch reloads whatever page is open with that branch's figures. */}
        <main className="content" key={branchId ?? 'all'}>
          <Suspense fallback={<Skeleton />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <TabBar onMenu={() => setOpen(true)} />
    </div>
  );
}

function Group({ group, here, rail }: { group: NavGroup; here: string; rail: boolean }) {
  const t = useT();
  const inside = !!group.children?.some((c) => c.to === here);
  const [open, setOpen] = useState(inside);
  useEffect(() => {
    if (inside) setOpen(true);
  }, [inside]);
  if (!group.children) {
    return (
      <Link to={group.to} className={'nav-item' + (group.to === here ? ' active' : '')} aria-current={group.to === here ? 'page' : undefined} title={rail ? t(group.label) : undefined}>
        <Icon name={group.icon} />
        <span>{t(group.label)}</span>
      </Link>
    );
  }
  // Collapsed to icons there is no room for a sub-menu, so the icon opens the group's first page.
  if (rail && window.matchMedia('(min-width: 961px)').matches) {
    return (
      <Link to={group.children[0].to} className={'nav-item' + (inside ? ' active' : '')} title={t(group.label)}>
        <Icon name={group.icon} />
        <span>{t(group.label)}</span>
      </Link>
    );
  }
  return (
    <div>
      <button className={'nav-item' + (inside && !open ? ' active' : '')} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={group.icon} />
        <span>{t(group.label)}</span>
        <span className="chevron">
          <Icon name="chevron" size={14} />
        </span>
      </button>
      {open && (
        <div className="nav-sub">
          {group.children.map((c) => (
            <Link key={c.to} to={c.to} className={'nav-item' + (c.to === here ? ' active' : '')} aria-current={c.to === here ? 'page' : undefined}>
              <span>{t(c.label)}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function BranchSwitch() {
  const { branches, branchId, setBranch, user, uses } = useAuth();
  const t = useT();
  if (!uses('BRANCHES') || branches.length === 0) return null;
  if (branches.length === 1) {
    return (
      <span className="branch-switch">
        <Icon name="store" /> {branches[0].name}
      </span>
    );
  }
  return (
    <label className="branch-switch">
      <Icon name="store" />
      <select value={branchId ?? ''} aria-label={t('Branch')} onChange={(e) => setBranch(e.target.value ? Number(e.target.value) : null)}>
        {!user?.branchId && <option value="">{t('All branches')}</option>}
        {branches.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
    </label>
  );
}

interface Hit {
  kind: string;
  id: number;
  title: string;
  detail?: string;
  amount?: number;
}

const hitKinds: Record<string, string> = {
  PRODUCT: 'Products',
  CUSTOMER: 'Customers',
  SALE: 'Sales',
  INVOICE: 'Invoices',
  QUOTE: 'Quotations',
  ORDER: 'Customer orders',
  SUPPLIER: 'Suppliers',
  PURCHASE_ORDER: 'Purchase orders',
  EMPLOYEE: 'Employees',
};
const hitPath: Record<string, string> = {
  PRODUCT: '/products/',
  CUSTOMER: '/customers/',
  SALE: '/sales/',
  INVOICE: '/sales/',
  QUOTE: '/quotes/',
  ORDER: '/orders/',
  SUPPLIER: '/suppliers/',
  PURCHASE_ORDER: '/purchasing/',
  EMPLOYEE: '/staff/',
};

function GlobalSearch() {
  const t = useT();
  const fmt = money(useBusiness());
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const dq = useDebounced(q.trim(), 220);
  const close = () => setOpen(false);
  const box = useDismiss(open, close);

  useEffect(() => {
    if (dq.length < 2) {
      setHits(null);
      return;
    }
    let live = true;
    api.get<Hit[]>('/api/search', { q: dq }).then(
      (r) => live && (setHits(r), setAt(0)),
      () => live && setHits([]),
    );
    return () => {
      live = false;
    };
  }, [dq]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
        setTimeout(() => input.current?.focus(), 0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const go = (h: Hit) => {
    setOpen(false);
    setQ('');
    navigate(hitPath[h.kind] + h.id);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (hits?.[at]) go(hits[at]);
  };

  return (
    <>
      <button className="icon-btn search-open" aria-label={t('Search')} onClick={() => (setOpen(true), setTimeout(() => input.current?.focus(), 0))}>
        <Icon name="search" size={20} />
      </button>
      <div className={'search' + (open ? ' open' : '')} ref={box}>
        <Icon name="search" size={16} />
        <input
          ref={input}
          value={q}
          role="combobox"
          aria-expanded={open && !!hits}
          aria-controls="search-results"
          aria-label={t('Search products, customers, receipts and more')}
          placeholder={t('Search products, customers, receipts…')}
          onFocus={() => setOpen(true)}
          onChange={(e) => (setQ(e.target.value), setOpen(true))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit(e);
            if (e.key === 'ArrowDown') (e.preventDefault(), setAt((i) => Math.min(i + 1, (hits?.length ?? 1) - 1)));
            if (e.key === 'ArrowUp') (e.preventDefault(), setAt((i) => Math.max(i - 1, 0)));
          }}
        />
        <span className="kbd">Ctrl K</span>
        <button className="icon-btn search-close" aria-label={t('Close')} onClick={close}>
          <Icon name="close" />
        </button>
        {open && hits && (
          <div className="popover" id="search-results" role="listbox">
            {hits.length === 0 && <div className="state compact">{t('Nothing found for “{q}”.', { q: dq })}</div>}
            {hits.map((h, i) => (
              <div key={h.kind + h.id}>
                {(i === 0 || hits[i - 1].kind !== h.kind) && <div className="search-kind">{t(hitKinds[h.kind])}</div>}
                <button className={'menu-item' + (i === at ? ' active' : '')} role="option" aria-selected={i === at} onClick={() => go(h)} onMouseMove={() => setAt(i)}>
                  <span>
                    {h.title} {h.detail && <span className="muted small">{h.detail}</span>}
                  </span>
                  {h.amount !== undefined && <span className="end">{fmt(h.amount)}</span>}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();

function ProfileMenu() {
  const { user, signOut } = useAuth();
  const t = useT();
  const [open, setOpen] = useState(false);
  const box = useDismiss(open, () => setOpen(false));
  if (!user) return null;
  const item = (to: string, icon: IconName, label: string) => (
    <Link className="menu-item" to={to} onClick={() => setOpen(false)}>
      <Icon name={icon} /> {label}
    </Link>
  );
  return (
    <div className="menu" ref={box}>
      <button className="profile-btn" aria-expanded={open} aria-label={t('My account')} onClick={() => setOpen(!open)}>
        <span className="avatar">{initials(user.fullName)}</span>
        <span>{user.fullName}</span>
      </button>
      {open && (
        <div className="popover">
          <div className="menu-head">
            <strong>{user.fullName}</strong>
            <div className="muted small">{t(roleLabels[user.role])}</div>
          </div>
          {item('/account', 'person', t('My account'))}
          {item('/account/security', 'shield', t('Password and security'))}
          {item('/account/notifications', 'bell', t('Notification preferences'))}
          <div className="menu-group">
            <div className="menu-item" style={{ cursor: 'default', background: 'none' }}>
              {t('Language')} <span className="end">{<LanguageSwitch />}</span>
            </div>
          </div>
          <div className="menu-group">
            <button className="menu-item" onClick={signOut}>
              <Icon name="logout" /> {t('Sign out')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The four things people open most on a phone, plus the full menu. */
function TabBar({ onMenu }: { onMenu: () => void }) {
  const { has, uses } = useAuth();
  const t = useT();
  const tabs: [string, IconName, string][] = [];
  if (has('DASHBOARD')) tabs.push(['/', 'dashboard', t('Dashboard')]);
  else tabs.push(['/my-day', 'day', t('My day')]);
  if (has('SALES_CREATE') && uses('POS')) tabs.push(['/checkout', 'register', t('Sell')]);
  if (has('SALES_CREATE', 'SALES_VIEW_ALL')) tabs.push(['/sales', 'receipt', t('Sales')]);
  tabs.push(['/products', 'box', t('Products')]);
  return (
    <nav className="tabbar no-print" aria-label={t('Quick menu')}>
      {tabs.slice(0, 4).map(([to, icon, label]) => (
        <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
          <Icon name={icon} size={20} />
          {label}
        </NavLink>
      ))}
      <button onClick={onMenu}>
        <Icon name="menu" size={20} />
        {t('Menu')}
      </button>
    </nav>
  );
}

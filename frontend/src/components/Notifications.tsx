import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth, useBusiness } from '../auth/AuthContext';
import { useT } from '../i18n/I18nProvider';
import { formatDate, money } from '../lib/format';
import { leaveTypes } from '../lib/labels';
import Icon, { type IconName } from './Icon';
import { Empty, useDismiss } from './ui';

export interface Notice {
  key: string;
  kind: string;
  id: number;
  title: string;
  detail?: string;
  value?: number;
  date?: string;
  read: boolean;
}

export const noticeKinds: Record<string, string> = {
  OUT_OF_STOCK: 'Products out of stock',
  LOW_STOCK: 'Products running low',
  EXPIRING: 'Batches close to expiry',
  TRANSFER_IN: 'Stock on its way to a branch',
  INVOICE_OVERDUE: 'Customer invoices past due',
  BILL_DUE: 'Supplier invoices to pay',
  FOLLOW_UP: 'Customer follow-ups',
  LEAVE_REQUEST: 'Leave requests',
};
const icons: Record<string, IconName> = {
  OUT_OF_STOCK: 'box',
  LOW_STOCK: 'box',
  EXPIRING: 'clock',
  TRANSFER_IN: 'swap',
  INVOICE_OVERDUE: 'invoice',
  BILL_DUE: 'truck',
  FOLLOW_UP: 'phone',
  LEAVE_REQUEST: 'calendar',
};

export function useNoticeText() {
  const t = useT();
  const fmt = money(useBusiness());
  return (n: Notice): string => {
    switch (n.kind) {
      case 'OUT_OF_STOCK':
        return t('Out of stock');
      case 'LOW_STOCK':
        return t('Only {n} left', { n: n.value ?? 0 });
      case 'EXPIRING':
        return n.key.endsWith(':expired')
          ? t('Batch {batch} expired {date}, {n} left', { batch: n.detail ?? '', date: formatDate(n.date), n: n.value ?? 0 })
          : t('Batch {batch} expires {date}, {n} left', { batch: n.detail ?? '', date: formatDate(n.date), n: n.value ?? 0 });
      case 'TRANSFER_IN':
        return t('On the way: {route}', { route: n.detail ?? '' });
      case 'INVOICE_OVERDUE':
        return t('{name} owes {amount}, due {date}', { name: n.detail ?? '', amount: fmt(n.value), date: formatDate(n.date) });
      case 'BILL_DUE':
        return t('Pay {name} {amount}, due {date}', { name: n.detail ?? '', amount: fmt(n.value), date: formatDate(n.date) });
      case 'FOLLOW_UP':
        return n.detail ?? '';
      case 'LEAVE_REQUEST':
        return t('{type}, {n} days from {date}', { type: t(leaveTypes[n.detail ?? ''] ?? ''), n: n.value ?? 0, date: formatDate(n.date) });
      default:
        return n.detail ?? '';
    }
  };
}

const pathOf = (n: Notice): string => {
  switch (n.kind) {
    case 'OUT_OF_STOCK':
    case 'LOW_STOCK':
      return `/products/${n.id}`;
    case 'EXPIRING':
      return '/inventory/batches';
    case 'TRANSFER_IN':
      return `/transfers/${n.id}`;
    case 'INVOICE_OVERDUE':
      return `/sales/${n.id}`;
    case 'BILL_DUE':
      return '/bills?state=OPEN';
    case 'FOLLOW_UP':
      return `/customers/${n.value}`;
    default:
      return '/leave';
  }
};

const isBad = (n: Notice) => n.kind === 'OUT_OF_STOCK' || n.kind === 'INVOICE_OVERDUE' || /:(expired|overdue)$/.test(n.key);

export function NotificationBell() {
  const t = useT();
  const { branchId, user } = useAuth();
  const navigate = useNavigate();
  const text = useNoticeText();
  const [data, setData] = useState<{ items: Notice[]; unread: number }>({ items: [], unread: 0 });
  const [open, setOpen] = useState(false);
  const box = useDismiss(open, () => setOpen(false));

  const load = useCallback(() => {
    api.get<{ items: Notice[]; unread: number }>('/api/notifications').then(setData, () => {});
  }, []);
  useEffect(() => {
    load();
    const timer = setInterval(() => document.visibilityState === 'visible' && load(), 120000);
    return () => clearInterval(timer);
  }, [load, branchId, user?.mutedNotifications]);

  const markRead = (keys: string[]) => {
    if (keys.length === 0) return;
    setData((d) => ({ items: d.items.map((n) => (keys.includes(n.key) ? { ...n, read: true } : n)), unread: Math.max(0, d.unread - keys.length) }));
    api.post('/api/notifications/read', { keys: keys.slice(0, 500) }).catch(load);
  };

  return (
    <div className="menu" ref={box}>
      <button className="icon-btn" aria-label={t('Notifications, {n} unread', { n: data.unread })} aria-expanded={open} onClick={() => (setOpen(!open), !open && load())}>
        <Icon name="bell" size={19} />
        {data.unread > 0 && <span className="badge">{data.unread > 99 ? '99+' : data.unread}</span>}
      </button>
      {open && (
        <div className="popover notices">
          <div className="menu-head card-head" style={{ margin: 0 }}>
            <h2>{t('Notifications')}</h2>
            {data.unread > 0 && (
              <button className="btn btn-small btn-ghost" onClick={() => markRead(data.items.filter((n) => !n.read).map((n) => n.key))}>
                {t('Mark all as read')}
              </button>
            )}
          </div>
          <div className="notices-list">
            {data.items.length === 0 && <Empty compact>{t('Nothing needs your attention.')}</Empty>}
            {data.items.map((n) => (
              <button
                key={n.key}
                className={'notice-row ' + (isBad(n) ? 'bad' : 'warn') + (n.read ? '' : ' unread')}
                onClick={() => {
                  if (!n.read) markRead([n.key]);
                  setOpen(false);
                  navigate(pathOf(n));
                }}
              >
                <Icon name={icons[n.kind] ?? 'bell'} />
                <strong>{n.title}</strong>
                <span className="small muted">{text(n)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

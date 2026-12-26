import { useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router-dom';
import { api } from '../../api/client';
import type { Business, ModuleKey, PaymentMethod } from '../../api/types';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import Icon, { type IconName } from '../../components/Icon';
import LogoPicker from '../../components/LogoPicker';
import { Alert, Empty, ErrorBanner, Field, PageHead, Switch, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { paymentLabels } from '../../lib/format';
import { businessSizes, businessTypes, optionsOf } from '../../lib/labels';
import { currencies, currencyName, timezones } from '../../lib/options';
import { ModuleSwitches } from '../OnboardingPage';
import AuditSection from './AuditSection';
import BranchesSection from './BranchesSection';
import RolesSection from './RolesSection';
import UsersSection from './UsersSection';

// Labels are English; shown through t().
export const settingSections: { path: string; label: string; icon: IconName }[] = [
  { path: 'company', label: 'Company profile', icon: 'store' },
  { path: 'selling', label: 'Tax and selling', icon: 'tag' },
  { path: 'receipts', label: 'Receipts and invoices', icon: 'receipt' },
  { path: 'payments', label: 'Payment methods', icon: 'card' },
  { path: 'modules', label: 'Modules', icon: 'grid' },
  { path: 'branches', label: 'Branches and warehouses', icon: 'truck' },
  { path: 'users', label: 'Users', icon: 'people' },
  { path: 'roles', label: 'Roles and permissions', icon: 'key' },
  { path: 'billing', label: 'Subscription', icon: 'wallet' },
  { path: 'audit', label: 'Audit log', icon: 'shield' },
];

export default function SettingsPage() {
  const t = useT();
  const { user, has } = useAuth();
  const owner = user?.role === 'OWNER';
  const sections = settingSections.filter((s) => owner || (s.path === 'audit' && has('AUDIT')));
  if (sections.length === 0) {
    return (
      <Empty icon="shield" title={t('Your role does not have access to this page.')}>
        {t('Only the owner can change settings.')}
      </Empty>
    );
  }
  const pages: Record<string, ReactNode> = {
    company: <Company />,
    selling: <Selling />,
    receipts: <Receipts />,
    payments: <Payments />,
    modules: <Modules />,
    branches: <BranchesSection />,
    users: <UsersSection />,
    roles: <RolesSection />,
    billing: <Billing />,
    audit: <AuditSection />,
  };
  return (
    <div>
      <PageHead title={t('Settings')} />
      <div className="settings">
        <nav className="setting-nav" aria-label={t('Settings')}>
          {sections.map((s) => (
            <NavLink key={s.path} to={`/settings/${s.path}`}>
              <Icon name={s.icon} size={17} /> {t(s.label)}
            </NavLink>
          ))}
        </nav>
        <div>
          <Routes>
            {sections.map((s) => (
              <Route key={s.path} path={s.path} element={pages[s.path]} />
            ))}
            <Route path="*" element={<Navigate to={`/settings/${sections[0].path}`} replace />} />
          </Routes>
        </div>
      </div>
    </div>
  );
}

type Form = Omit<Business, 'logo'>;

/** One part of the business settings. The server takes the whole set, so the rest is sent along unchanged. */
function Part({ title, text, children }: { title: string; text?: string; children: (form: Form, set: (patch: Partial<Form>) => void, error: (field: string) => string | undefined) => ReactNode }) {
  const t = useT();
  const toast = useToast();
  const business = useBusiness();
  const { setBusiness } = useAuth();
  const [changes, setChanges] = useState<Partial<Form>>({});
  const save = useSave();
  const form = { ...business, ...changes };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save.run(async () => {
      const { logo: _, ...body } = form as Business;
      setBusiness(await api.put<Business>('/api/business', body));
      setChanges({});
      toast(t('Settings saved.'));
    });
  };
  return (
    <form className="card form" onSubmit={submit}>
      <h2>{title}</h2>
      {text && <p className="muted">{text}</p>}
      <ErrorBanner message={save.message} />
      {children(form, (patch) => setChanges({ ...changes, ...patch }), save.field)}
      <div className="actions">
        <button className="btn btn-primary" disabled={save.busy || Object.keys(changes).length === 0}>
          {save.busy ? t('Saving…') : t('Save changes')}
        </button>
      </div>
    </form>
  );
}

function Company() {
  const t = useT();
  return (
    <div className="stack">
      <section className="card">
        <LogoPicker />
      </section>
      <Part title={t('Company profile')}>
        {(f, set, error) => (
          <>
            <Field label={t('Business name')} error={error('name')}>
              <input value={f.name} onChange={(e) => set({ name: e.target.value })} required maxLength={200} />
            </Field>
            <div className="grid-2">
              <Field label={t('Kind of business')}>
                <select value={f.businessType} onChange={(e) => set({ businessType: e.target.value })}>
                  {optionsOf(businessTypes, t).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('Size')}>
                <select value={f.businessSize} onChange={(e) => set({ businessSize: e.target.value })}>
                  {optionsOf(businessSizes, t).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('Phone')} optional error={error('phone')}>
                <input type="tel" value={f.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} maxLength={50} />
              </Field>
              <Field label={t('Email')} optional error={error('email')}>
                <input type="email" value={f.email ?? ''} onChange={(e) => set({ email: e.target.value })} maxLength={254} />
              </Field>
            </div>
            <Field label={t('Address')} optional error={error('address')}>
              <input value={f.address ?? ''} onChange={(e) => set({ address: e.target.value })} maxLength={300} />
            </Field>
            <div className="grid-2">
              <Field label={t('Currency')} error={error('currency')} hint={t('Changing it does not convert past amounts')}>
                <select value={f.currency} onChange={(e) => set({ currency: e.target.value })}>
                  {(currencies.includes(f.currency) ? currencies : [f.currency, ...currencies]).map((c) => (
                    <option key={c} value={c}>
                      {currencyName(c)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('Timezone')} error={error('timezone')} hint={t('Used for dates on screens, receipts and reports')}>
                <select value={f.timezone} onChange={(e) => set({ timezone: e.target.value })}>
                  {timezones().map((z) => (
                    <option key={z}>{z}</option>
                  ))}
                </select>
              </Field>
            </div>
          </>
        )}
      </Part>
    </div>
  );
}

function Selling() {
  const t = useT();
  return (
    <Part title={t('Tax and selling')}>
      {(f, set, error) => (
        <>
          <div className="grid-3">
            <Field label={t('Tax name')} error={error('taxLabel')} hint={t('“Tax” shows as “Kodi” in Swahili; other names are printed as typed.')}>
              <input value={f.taxLabel} onChange={(e) => set({ taxLabel: e.target.value })} required maxLength={30} />
            </Field>
            <Field label={t('Default rate % for new products')} error={error('defaultTaxRate')}>
              <input type="number" min={0} max={100} step="0.001" value={f.defaultTaxRate} onChange={(e) => set({ defaultTaxRate: e.target.value as unknown as number })} required />
            </Field>
            <Field label={t('Tax registration number')} optional error={error('taxNumber')}>
              <input value={f.taxNumber ?? ''} onChange={(e) => set({ taxNumber: e.target.value })} maxLength={60} />
            </Field>
          </div>
          <Switch label={t('Selling prices already include tax')} text={t('Turn this off to add tax on top at the till.')} checked={f.pricesIncludeTax} onChange={(pricesIncludeTax) => set({ pricesIncludeTax })} />
          <Switch label={t('Allow discounts at checkout')} checked={f.discountsEnabled} onChange={(discountsEnabled) => set({ discountsEnabled })} />
          <Switch label={t('Allow selling more than the recorded stock')} text={t('Stock can then go below zero until you correct it.')} checked={f.allowNegativeStock} onChange={(allowNegativeStock) => set({ allowNegativeStock })} />
          <Switch label={t('Staff must open a cash drawer shift before they can sell')} text={t('The drawer is counted at the end of each shift.')} checked={f.requireOpenShift} onChange={(requireOpenShift) => set({ requireOpenShift })} />
        </>
      )}
    </Part>
  );
}

function Receipts() {
  const t = useT();
  return (
    <Part title={t('Receipts and invoices')}>
      {(f, set, error) => (
        <>
          <div className="grid-2">
            <Field label={t('Receipt number prefix')} error={error('receiptPrefix')}>
              <input value={f.receiptPrefix} onChange={(e) => set({ receiptPrefix: e.target.value })} required maxLength={10} />
            </Field>
            <Field label={t('Days to pay an invoice')} error={error('invoiceTermsDays')} hint={t('Sets the due date on new invoices.')}>
              <input type="number" min={0} max={365} step={1} value={f.invoiceTermsDays} onChange={(e) => set({ invoiceTermsDays: e.target.value as unknown as number })} required />
            </Field>
          </div>
          <Field label={t('Message at the bottom')} optional error={error('receiptFooter')}>
            <input value={f.receiptFooter ?? ''} onChange={(e) => set({ receiptFooter: e.target.value })} maxLength={300} placeholder={t('e.g. Thank you. Goods can be returned within 7 days.')} />
          </Field>
          <Switch label={t('Print the logo on receipts')} checked={f.receiptShowLogo} onChange={(receiptShowLogo) => set({ receiptShowLogo })} />
          <Switch label={t('Print the tax on receipts')} checked={f.receiptShowTax} onChange={(receiptShowTax) => set({ receiptShowTax })} />
          <div className="receipt" style={{ margin: '1rem auto', border: '1px solid var(--border)' }} aria-label={t('Preview')}>
            <div className="receipt-head">
              {f.receiptShowLogo && (f as Business).logo && <img className="receipt-logo" src={(f as Business).logo} alt="" />}
              <strong className="receipt-title">{f.name}</strong>
              {f.address && <div>{f.address}</div>}
              {f.phone && <div>{f.phone}</div>}
            </div>
            <div className="receipt-meta">
              <div>
                {t('Receipt')} <strong>{f.receiptPrefix}-000123</strong>
              </div>
              <div className="muted">{t('Items and totals are printed here')}</div>
              {f.receiptShowTax && <div className="muted">{t('Tax lines are printed here')}</div>}
            </div>
            {f.receiptFooter && <div className="receipt-foot">{f.receiptFooter}</div>}
          </div>
        </>
      )}
    </Part>
  );
}

const methods: PaymentMethod[] = ['CASH', 'CARD', 'MOBILE_MONEY', 'BANK'];

function Payments() {
  const t = useT();
  return (
    <Part title={t('Payment methods')} text={t('Which ways to pay appear at the till. Selling on credit is set for each customer.')}>
      {(f, set) => (
        <>
          {methods.map((m) => (
            <Switch
              key={m}
              label={t(paymentLabels[m])}
              checked={f.paymentMethods.includes(m)}
              disabled={f.paymentMethods.length === 1 && f.paymentMethods.includes(m)}
              onChange={(on) => set({ paymentMethods: on ? methods.filter((x) => x === m || f.paymentMethods.includes(x)) : f.paymentMethods.filter((x) => x !== m) })}
            />
          ))}
          <Alert tone="info">{t('BMS records how a customer paid. It is not connected to a card terminal, M-Pesa or a bank, so take the payment there first.')}</Alert>
        </>
      )}
    </Part>
  );
}

function Modules() {
  const t = useT();
  const toast = useToast();
  const business = useBusiness();
  const { setBusiness } = useAuth();
  const [modules, setModules] = useState<ModuleKey[]>(business.modules);
  const save = useSave();
  return (
    <section className="card">
      <h2>{t('Modules')}</h2>
      <p className="muted">{t('Turn off what you do not need to keep the menu short. Nothing is deleted, and you can turn it back on.')}</p>
      <ErrorBanner message={save.message} />
      <ModuleSwitches value={modules} onChange={setModules} />
      <div className="actions">
        <button
          className="btn btn-primary"
          disabled={save.busy || [...modules].sort().join() === [...business.modules].sort().join()}
          onClick={() =>
            save.run(async () => {
              setBusiness(await api.put<Business>('/api/business/modules', { modules }));
              toast(t('Settings saved.'));
            })
          }
        >
          {save.busy ? t('Saving…') : t('Save changes')}
        </button>
      </div>
    </section>
  );
}

function Billing() {
  const t = useT();
  return (
    <section className="card">
      <h2>{t('Subscription')}</h2>
      <Alert tone="info">
        <strong>{t('Not connected yet.')}</strong> {t('This installation of BMS has no plans, limits or payments. Nothing is charged, and every module is available.')}
      </Alert>
      <p className="muted">{t('Subscriptions need a payment provider, such as Stripe or Flutterwave, before they can be offered here.')}</p>
    </section>
  );
}

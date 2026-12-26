import { useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../api/client';
import type { Business, ModuleKey, PaymentMethod, Role } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import Icon, { Mark } from '../components/Icon';
import LanguageSwitch from '../components/LanguageSwitch';
import LogoPicker from '../components/LogoPicker';
import { Alert, ErrorBanner, Field, Switch, useSave } from '../components/ui';
import { useT } from '../i18n/I18nProvider';
import { paymentLabels, todayIn } from '../lib/format';
import { businessSizes, businessTypes, moduleLabels, moduleTexts, roleLabels } from '../lib/labels';
import { currencyName } from '../lib/options';
import { suggestedModules } from '../lib/setup';

const stepNames = ['Your business', 'Type and size', 'Money and tax', 'What you need', 'Your team', 'Products and balances'];
const methods: PaymentMethod[] = ['CASH', 'CARD', 'MOBILE_MONEY', 'BANK'];

/** Walks a new owner through setup. Each step saves on its own, so leaving halfway loses nothing. */
export default function OnboardingPage() {
  const business = useBusiness();
  const { setBusiness, signOut } = useAuth();
  const t = useT();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({
    ...business,
    address: business.address ?? '',
    phone: business.phone ?? '',
    email: business.email ?? '',
    taxNumber: business.taxNumber ?? '',
    defaultTaxRate: String(business.defaultTaxRate),
  });
  const [modules, setModules] = useState<ModuleKey[]>(business.modules);
  const save = useSave();
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const saveBusiness = async () => setBusiness(await api.put<Business>('/api/business', { ...form, paymentMethods: form.paymentMethods }));
  const next = (e?: FormEvent) => {
    e?.preventDefault();
    void save.run(async () => {
      if (step <= 2) await saveBusiness();
      if (step === 1) setModules(suggestedModules(form.businessType, form.businessSize));
      if (step === 3) setBusiness(await api.put<Business>('/api/business/modules', { modules }));
      setStep(step + 1);
      window.scrollTo(0, 0);
    });
  };
  const finish = () => save.run(async () => setBusiness(await api.put<Business>('/api/business/onboarding-completed', {})));

  const frame = (title: string, lead: string, children: ReactNode, form_ = true, nextLabel = t('Continue')) => {
    const body = (
      <>
        <h1>{title}</h1>
        <p className="lead">{lead}</p>
        <ErrorBanner message={save.message} />
        {children}
        {form_ && (
          <div className="onboard-actions">
            {step > 0 && (
              <button type="button" className="btn" onClick={() => setStep(step - 1)}>
                {t('Back')}
              </button>
            )}
            <button className="btn btn-primary" disabled={save.busy}>
              {save.busy ? t('Saving…') : nextLabel}
            </button>
          </div>
        )}
      </>
    );
    return form_ ? (
      <form className="form" onSubmit={next}>
        {body}
      </form>
    ) : (
      <div className="form">{body}</div>
    );
  };

  return (
    <div className="onboard">
      <aside className="onboard-side">
        <span className="auth-logo">
          <Mark size={30} /> BMS
        </span>
        <ol className="steps">
          {stepNames.map((s, i) => (
            <li key={s} className={i < step ? 'done' : i === step ? 'now' : ''} aria-current={i === step ? 'step' : undefined}>
              <span className="dot">{i < step ? <Icon name="check" size={13} /> : i + 1}</span>
              <span>{t(s)}</span>
            </li>
          ))}
        </ol>
      </aside>
      <main className="onboard-main">
        <div className="auth-top" style={{ marginBottom: '1.6rem' }}>
          <LanguageSwitch />
          <span className="btn-row">
            <button className="btn btn-ghost btn-small" onClick={() => void finish()}>
              {t('Skip setup')}
            </button>
            <button className="btn btn-ghost btn-small" onClick={signOut}>
              {t('Sign out')}
            </button>
          </span>
        </div>

        {step === 0 &&
          frame(
            t('Tell customers who you are'),
            t('These details appear on receipts and invoices.'),
            <>
              <LogoPicker />
              <div className="grid-2">
                <Field label={t('Business name')} error={save.field('name')} span>
                  <input value={form.name} onChange={(e) => set({ name: e.target.value })} required maxLength={200} />
                </Field>
                <Field label={t('Phone')} optional error={save.field('phone')}>
                  <input type="tel" value={form.phone} onChange={(e) => set({ phone: e.target.value })} maxLength={50} />
                </Field>
                <Field label={t('Business email')} optional error={save.field('email')}>
                  <input type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} maxLength={254} />
                </Field>
                <Field label={t('Address')} optional error={save.field('address')} span>
                  <input value={form.address} onChange={(e) => set({ address: e.target.value })} maxLength={300} />
                </Field>
              </div>
            </>,
          )}

        {step === 1 &&
          frame(
            t('What kind of business is it?'),
            t('This picks the parts of the system you start with. You can change them on a later step.'),
            <>
              <fieldset className="radio-cards cols">
                <legend>{t('Type')}</legend>
                {Object.entries(businessTypes).map(([k, label]) => (
                  <label key={k} className={'radio-card' + (form.businessType === k ? ' selected' : '')}>
                    <input type="radio" name="type" checked={form.businessType === k} onChange={() => set({ businessType: k })} />
                    <strong>{t(label)}</strong>
                  </label>
                ))}
              </fieldset>
              <fieldset className="radio-cards cols">
                <legend>{t('How many people work there?')}</legend>
                {Object.entries(businessSizes).map(([k, label]) => (
                  <label key={k} className={'radio-card' + (form.businessSize === k ? ' selected' : '')}>
                    <input type="radio" name="size" checked={form.businessSize === k} onChange={() => set({ businessSize: k })} />
                    <strong>{t(label)}</strong>
                  </label>
                ))}
              </fieldset>
            </>,
          )}

        {step === 2 &&
          frame(
            t('How do you charge?'),
            t('Amounts are kept in {currency}. If you do not charge tax, leave the rate at 0.', { currency: currencyName(form.currency) }),
            <>
              <div className="grid-3">
                <Field label={t('Tax name')} error={save.field('taxLabel')} hint={t('For example VAT')}>
                  <input value={form.taxLabel} onChange={(e) => set({ taxLabel: e.target.value })} required maxLength={30} />
                </Field>
                <Field label={t('Usual rate %')} error={save.field('defaultTaxRate')}>
                  <input type="number" min={0} max={100} step="0.001" value={form.defaultTaxRate} onChange={(e) => set({ defaultTaxRate: e.target.value })} required />
                </Field>
                <Field label={t('Tax registration number')} optional error={save.field('taxNumber')}>
                  <input value={form.taxNumber} onChange={(e) => set({ taxNumber: e.target.value })} maxLength={60} />
                </Field>
              </div>
              <Switch label={t('Selling prices already include tax')} checked={form.pricesIncludeTax} onChange={(v) => set({ pricesIncludeTax: v })} />
              <h2>{t('Ways customers can pay')}</h2>
              {methods.map((m) => (
                <Switch
                  key={m}
                  label={t(paymentLabels[m])}
                  checked={form.paymentMethods.includes(m)}
                  disabled={form.paymentMethods.length === 1 && form.paymentMethods.includes(m)}
                  onChange={(v) => set({ paymentMethods: v ? [...form.paymentMethods, m] : form.paymentMethods.filter((x) => x !== m) })}
                />
              ))}
            </>,
          )}

        {step === 3 &&
          frame(
            t('Pick what you need'),
            t('We switched on what a business like yours usually starts with. Anything off stays out of the menu until you want it.'),
            <ModuleSwitches value={modules} onChange={setModules} />,
          )}

        {step === 4 && frame(t('Who works with you?'), t('Give each person their own sign-in. Their role decides what they can see. You can also do this later.'), <Team onDone={() => setStep(5)} onBack={() => setStep(3)} />, false)}

        {step === 5 &&
          frame(
            t('What do you sell?'),
            t('Add a few products to start with. Later you can import a whole list from a spreadsheet.'),
            <Opening onDone={finish} onBack={() => setStep(4)} />,
            false,
          )}
      </main>
    </div>
  );
}

export function ModuleSwitches({ value, onChange }: { value: ModuleKey[]; onChange: (m: ModuleKey[]) => void }) {
  const t = useT();
  return (
    <div>
      {(Object.keys(moduleLabels) as ModuleKey[]).map((m) => (
        <Switch key={m} label={t(moduleLabels[m])} text={t(moduleTexts[m])} checked={value.includes(m)} onChange={(v) => onChange(v ? [...value, m] : value.filter((x) => x !== m))} />
      ))}
    </div>
  );
}

function Team({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const t = useT();
  const [people, setPeople] = useState([{ fullName: '', email: '', role: 'CASHIER' as Role, password: '' }]);
  const [added, setAdded] = useState<string[]>([]);
  const save = useSave();
  const edit = (i: number, patch: Partial<(typeof people)[0]>) => setPeople(people.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const filled = people.filter((p) => p.fullName || p.email || p.password);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save.run(async () => {
          // Added one at a time; whoever was added leaves the form, so a retry never adds them twice.
          for (const p of filled) {
            await api.post('/api/users', p);
            setAdded((a) => [...a, p.fullName]);
            setPeople((all) => all.filter((x) => x !== p));
          }
          onDone();
        });
      }}
    >
      <ErrorBanner message={save.message} />
      {added.length > 0 && <Alert tone="ok">{t('Added: {names}', { names: added.join(', ') })}</Alert>}
      {people.map((p, i) => (
        <div key={i} className="card" style={{ marginBottom: '0.8rem' }}>
          <div className="grid-2">
            <Field label={t('Full name')}>
              <input value={p.fullName} onChange={(e) => edit(i, { fullName: e.target.value })} required={filled.includes(p)} maxLength={150} />
            </Field>
            <Field label={t('Role')}>
              <select value={p.role} onChange={(e) => edit(i, { role: e.target.value as Role })}>
                {(Object.keys(roleLabels) as Role[]).map((r) => (
                  <option key={r} value={r}>
                    {t(roleLabels[r])}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('Email')}>
              <input type="email" value={p.email} onChange={(e) => edit(i, { email: e.target.value })} required={filled.includes(p)} />
            </Field>
            <Field label={t('Temporary password')} hint={t('At least 8 characters. Share it privately.')}>
              <input value={p.password} onChange={(e) => edit(i, { password: e.target.value })} required={filled.includes(p)} minLength={8} maxLength={72} autoComplete="off" />
            </Field>
          </div>
        </div>
      ))}
      <button type="button" className="btn" onClick={() => setPeople([...people, { fullName: '', email: '', role: 'CASHIER', password: '' }])}>
        <Icon name="plus" size={16} /> {t('Add another person')}
      </button>
      <div className="onboard-actions">
        <button type="button" className="btn" onClick={onBack}>
          {t('Back')}
        </button>
        <button className="btn btn-primary" disabled={save.busy}>
          {save.busy ? t('Saving…') : filled.length > 0 ? t('Add and continue') : t('Continue without a team')}
        </button>
      </div>
    </form>
  );
}

function Opening({ onDone, onBack }: { onDone: () => Promise<boolean>; onBack: () => void }) {
  const t = useT();
  const business = useBusiness();
  const { uses } = useAuth();
  const blank = { name: '', sellingPrice: '', costPrice: '', initialStock: '' };
  const [rows, setRows] = useState([blank, blank, blank]);
  const [money, setMoney] = useState({ CASH: '', BANK: '', MOBILE_MONEY: '' });
  const [saved, setSaved] = useState({ products: false, money: false });
  const save = useSave();
  const stock = uses('INVENTORY');
  const edit = (i: number, patch: Partial<typeof blank>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const filled = rows.filter((r) => r.name.trim());
  const amounts = Object.entries(money).filter(([, v]) => Number(v) > 0);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save.run(async () => {
      if (filled.length > 0 && !saved.products) {
        await api.post('/api/products/import', {
          products: filled.map((r) => ({
            name: r.name.trim(),
            sellingPrice: r.sellingPrice,
            costPrice: r.costPrice || null,
            initialStock: stock ? Number(r.initialStock || 0) : 0,
            lowStockThreshold: 0,
            trackStock: stock,
          })),
        });
        setSaved((s) => ({ ...s, products: true }));
      }
      if (amounts.length > 0 && !saved.money) {
        const accounts = await api.get<{ id: number; systemKey?: string }[]>('/api/accounting/accounts');
        const id = (key: string) => accounts.find((a) => a.systemKey === key)!.id;
        const total = amounts.reduce((n, [, v]) => n + Math.round(Number(v) * 100), 0) / 100;
        await api.post('/api/accounting/journal', {
          date: todayIn(business.timezone),
          memo: t('Opening balances'),
          kind: 'OPENING',
          lines: [...amounts.map(([k, v]) => ({ accountId: id(k), debit: v })), { accountId: id('OPENING_EQUITY'), credit: total.toFixed(2) }],
        });
        setSaved((s) => ({ ...s, money: true }));
      }
      await onDone();
    });
  };

  return (
    <form onSubmit={submit}>
      <ErrorBanner message={save.message} />
      <div className="table-wrap" style={{ marginBottom: '0.8rem' }}>
        <table className="table">
          <thead>
            <tr>
              <th>{t('Product or service')}</th>
              <th className="num">{t('Price')}</th>
              <th className="num">{t('Cost')}</th>
              {stock && <th className="num">{t('In stock')}</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>
                  <input style={{ width: '100%', minWidth: 130 }} value={r.name} onChange={(e) => edit(i, { name: e.target.value })} maxLength={200} aria-label={t('Product or service')} />
                </td>
                <td className="num">
                  <input className="disc-input" type="number" min={0} step="0.01" inputMode="decimal" value={r.sellingPrice} required={!!r.name.trim()} onChange={(e) => edit(i, { sellingPrice: e.target.value })} aria-label={t('Price')} />
                </td>
                <td className="num">
                  <input className="disc-input" type="number" min={0} step="0.01" inputMode="decimal" value={r.costPrice} onChange={(e) => edit(i, { costPrice: e.target.value })} aria-label={t('Cost')} />
                </td>
                {stock && (
                  <td className="num">
                    <input className="qty-input" type="number" min={0} step={1} inputMode="numeric" value={r.initialStock} onChange={(e) => edit(i, { initialStock: e.target.value })} aria-label={t('In stock')} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn btn-small" onClick={() => setRows([...rows, blank])}>
        <Icon name="plus" size={16} /> {t('Add a row')}
      </button>
      {uses('ACCOUNTING') && (
        <>
          <h2 style={{ marginTop: '1.4rem' }}>{t('Money you have today')}</h2>
          <p className="muted" style={{ marginBottom: '0.7rem' }}>{t('Your books start from these amounts. Leave them empty if you are not sure; you can add them later under Money, Journal.')}</p>
          <div className="grid-3">
            {(['CASH', 'BANK', 'MOBILE_MONEY'] as const).map((k) => (
              <Field key={k} label={k === 'CASH' ? t('Cash on hand') : k === 'BANK' ? t('Bank account') : t('Mobile money')} optional>
                <input type="number" min={0} step="0.01" inputMode="decimal" value={money[k]} onChange={(e) => setMoney({ ...money, [k]: e.target.value })} />
              </Field>
            ))}
          </div>
        </>
      )}
      <div className="onboard-actions">
        <button type="button" className="btn" onClick={onBack}>
          {t('Back')}
        </button>
        <button className="btn btn-primary" disabled={save.busy}>
          {save.busy ? t('Saving…') : t('Start using BMS')}
        </button>
      </div>
    </form>
  );
}

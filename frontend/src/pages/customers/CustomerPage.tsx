import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { Customer, Page, SaleSummary } from '../../api/types';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import { BarList } from '../../components/charts';
import { NewCustomerModal } from '../../components/CustomerPicker';
import Icon, { type IconName } from '../../components/Icon';
import ReceivePaymentModal from '../../components/ReceivePaymentModal';
import Statement from '../../components/Statement';
import { DataState, DataTable, Empty, Figure, Figures, FormModal, PageHead, Pagination, StatusPill, Tabs, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDate, formatDateTime, formatDay, money, statusLabels, todayIn } from '../../lib/format';
import { activityTypes, optionsOf, toneOf } from '../../lib/labels';
import { useAsync } from '../../lib/useAsync';

interface Activity {
  id: number;
  type: string;
  body: string;
  dueDate?: string;
  doneAt?: string;
  createdAt: string;
  userName: string;
}
interface Profile {
  saleCount: number;
  spent: number;
  lastSaleAt?: string;
  firstSaleAt?: string;
  contacts: { id: number; name: string; jobTitle?: string; phone?: string; email?: string }[];
  activities: Activity[];
  topProducts: { name: string; quantity: number }[];
  openInvoices: { id: number; number: string; createdAt: string; dueDate?: string; openAmount: number }[];
}

const activityIcons: Record<string, IconName> = { CALL: 'phone', MESSAGE: 'message', EMAIL: 'mail', MEETING: 'people', NOTE: 'note', TASK: 'task' };
type Tab = 'overview' | 'purchases' | 'statement';
type Dialog = 'edit' | 'pay' | 'activity' | 'contact' | 'opening' | null;

export default function CustomerPage() {
  const id = Number(useParams().id);
  const t = useT();
  const business = useBusiness();
  const fmt = money(business);
  const toast = useToast();
  const { has, uses } = useAuth();
  const manage = has('CUSTOMERS_MANAGE');
  const [tab, setTab] = useState<Tab>(manage ? 'overview' : 'purchases');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [version, setVersion] = useState(0);
  const customer = useAsync(() => api.get<Customer>(`/api/customers/${id}`), [id, version]);
  const profile = useAsync(() => (manage ? api.get<Profile>(`/api/customers/${id}/profile`) : Promise.resolve(null)), [id, manage, version]);
  const done = (message: string) => {
    setDialog(null);
    setVersion((v) => v + 1);
    toast(message);
  };
  const today = todayIn(business.timezone);

  return (
    <DataState {...customer} onRetry={customer.reload}>
      {(c) => (
        <div>
          <PageHead crumbs={[['/customers', t('Customers')]]} title={c.name} pill={c.segment && <span className="tag">{c.segment}</span>} text={[c.company, c.phone, c.email].filter(Boolean).join(' · ')}>
            {manage && (
              <button className="btn" onClick={() => setDialog('edit')}>
                <Icon name="edit" size={16} /> {t('Edit')}
              </button>
            )}
            {has('SALES_DOCUMENTS') && uses('INVOICING') && (
              <Link className="btn" to={`/invoices/new?customer=${id}`}>
                {t('New invoice')}
              </Link>
            )}
            {c.balance > 0 && (
              <button className="btn btn-primary" onClick={() => setDialog('pay')}>
                {t('Take payment')}
              </button>
            )}
          </PageHead>
          <Figures>
            <Figure label={c.balance < 0 ? t('In credit with you') : t('Owes you')} value={fmt(Math.abs(c.balance))} tone={c.creditLimit != null && c.balance > c.creditLimit ? 'bad' : undefined} note={c.creditLimit != null ? t('limit {amount}', { amount: fmt(c.creditLimit) }) : t('not allowed credit')} />
            {profile.data && (
              <>
                <Figure label={t('Spent in total')} value={fmt(profile.data.spent)} note={t('{n} sales', { n: profile.data.saleCount })} />
                <Figure label={t('Last purchase')} value={profile.data.lastSaleAt ? formatDay(profile.data.lastSaleAt, business.timezone) : '–'} note={profile.data.firstSaleAt && t('customer since {date}', { date: formatDay(profile.data.firstSaleAt, business.timezone) })} />
              </>
            )}
          </Figures>
          <Tabs
            value={tab}
            onChange={setTab}
            items={[...(manage ? [{ key: 'overview' as Tab, label: t('Overview') }] : []), { key: 'purchases', label: t('Purchases') }, { key: 'statement', label: t('Account statement') }]}
          />
          {tab === 'purchases' && <Purchases id={id} />}
          {tab === 'statement' && (
            <section className="card">
              <Statement customerId={id} version={version} />
              {manage && (
                <button className="btn btn-small btn-ghost no-print" onClick={() => setDialog('opening')}>
                  {t('Add what they owed before you used BMS')}
                </button>
              )}
            </section>
          )}
          {tab === 'overview' && (
            <DataState {...profile} onRetry={profile.reload}>
              {(p) => (
                <div className="split wide-side">
                  <div className="stack">
                    {p!.openInvoices.length > 0 && (
                      <section className="card">
                        <h2>{t('Not yet paid')}</h2>
                        <DataTable
                          rows={p!.openInvoices}
                          rowKey={(i) => i.id}
                          to={(i) => `/sales/${i.id}`}
                          cols={[
                            { head: t('Number'), cell: (i) => i.number, main: true },
                            { head: t('Date'), cell: (i) => formatDay(i.createdAt, business.timezone), bare: true },
                            { head: t('Due'), cell: (i) => i.dueDate && <span className={i.dueDate < today ? 'text-bad' : ''}>{formatDate(i.dueDate)}</span> },
                            { head: t('Still to pay'), cell: (i) => fmt(i.openAmount), num: true, side: true },
                          ]}
                        />
                      </section>
                    )}
                    <section className="card">
                      <div className="card-head">
                        <h2>{t('History with this customer')}</h2>
                        {uses('CRM') && (
                          <button className="btn btn-small" onClick={() => setDialog('activity')}>
                            <Icon name="plus" size={15} /> {t('Add note or follow-up')}
                          </button>
                        )}
                      </div>
                      {p!.activities.length === 0 ? (
                        <Empty compact>{t('Write down calls and promises, so anyone who picks up the phone knows what was said.')}</Empty>
                      ) : (
                        <ul className="feed">
                          {p!.activities.map((a) => (
                            <li key={a.id}>
                              <Icon name={activityIcons[a.type]} />
                              <span>
                                <span className="pre-line">{a.body}</span>
                                <span className="muted small" style={{ display: 'block' }}>
                                  {t(activityTypes[a.type])} · {a.userName} · {formatDateTime(a.createdAt, business.timezone)}
                                </span>
                              </span>
                              {a.dueDate && (
                                <span style={{ textAlign: 'right' }}>
                                  {a.doneAt ? (
                                    <StatusPill tone="ok">{t('Done')}</StatusPill>
                                  ) : (
                                    <>
                                      <span className={'small ' + (a.dueDate < today ? 'text-bad' : 'muted')} style={{ display: 'block' }}>
                                        {t('Follow up {date}', { date: formatDate(a.dueDate) })}
                                      </span>
                                      <button className="btn btn-small" onClick={() => api.post(`/api/activities/${a.id}/done`).then(() => done(t('Marked as done')), profile.reload)}>
                                        {t('Mark as done')}
                                      </button>
                                    </>
                                  )}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  </div>
                  <div className="stack" style={{ alignContent: 'start' }}>
                    <section className="card">
                      <div className="card-head">
                        <h2>{t('Contacts')}</h2>
                        <button className="btn btn-small" onClick={() => setDialog('contact')}>
                          <Icon name="plus" size={15} /> {t('Add')}
                        </button>
                      </div>
                      {p!.contacts.length === 0 && <p className="muted">{t('Add the people you deal with at this customer.')}</p>}
                      <ul className="plain-list">
                        {p!.contacts.map((k) => (
                          <li key={k.id}>
                            <span>
                              <strong className="strong">{k.name}</strong> {k.jobTitle && <span className="muted">{k.jobTitle}</span>}
                              <span className="small" style={{ display: 'block' }}>
                                {k.phone && <a href={`tel:${k.phone}`}>{k.phone}</a>} {k.email && <a href={`mailto:${k.email}`}>{k.email}</a>}
                              </span>
                            </span>
                            <button className="icon-btn" aria-label={t('Remove {name}', { name: k.name })} onClick={() => api.delete(`/api/customers/${id}/contacts/${k.id}`).then(() => done(t('Contact removed')), profile.reload)}>
                              <Icon name="trash" size={16} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                    <section className="card">
                      <h2>{t('Buys most often')}</h2>
                      <BarList rows={p!.topProducts.map((x) => ({ key: x.name, name: x.name, value: x.quantity }))} format={(n) => String(n)} empty={t('No purchases yet.')} />
                    </section>
                    {(c.address || c.taxNumber || c.notes) && (
                      <section className="card">
                        <h2>{t('Details')}</h2>
                        <dl className="kv">
                          {c.address && (<><dt>{t('Address')}</dt><dd>{c.address}</dd></>)}
                          {c.taxNumber && (<><dt>{t('Tax number')}</dt><dd>{c.taxNumber}</dd></>)}
                          {c.notes && (<><dt>{t('Notes')}</dt><dd>{c.notes}</dd></>)}
                        </dl>
                      </section>
                    )}
                  </div>
                </div>
              )}
            </DataState>
          )}

          {dialog === 'edit' && <NewCustomerModal customer={c} onClose={() => setDialog(null)} onCreated={() => done(t('Saved'))} />}
          {dialog === 'pay' && <ReceivePaymentModal customerId={id} name={c.name} owed={c.balance} onClose={() => setDialog(null)} onDone={() => done(t('Payment recorded'))} />}
          {dialog === 'contact' && (
            <FormModal
              title={t('Add contact')}
              fields={[
                { name: 'name', label: t('Name'), required: true, half: true },
                { name: 'jobTitle', label: t('Job title'), half: true, maxLength: 100 },
                { name: 'phone', label: t('Phone'), type: 'tel', half: true, maxLength: 50 },
                { name: 'email', label: t('Email'), type: 'email', half: true, maxLength: 254 },
              ]}
              onClose={() => setDialog(null)}
              onSubmit={async (v) => {
                await api.post(`/api/customers/${id}/contacts`, v);
                done(t('Contact added'));
              }}
            />
          )}
          {dialog === 'activity' && (
            <FormModal
              title={t('Note or follow-up')}
              fields={[
                { name: 'type', label: t('Kind'), type: 'select', options: optionsOf(activityTypes, t), half: true },
                { name: 'dueDate', label: t('Follow up on'), type: 'date', half: true, hint: t('Set a date to be reminded.') },
                { name: 'body', label: t('What was said or needs doing'), type: 'textarea', required: true, maxLength: 1000 },
              ]}
              onClose={() => setDialog(null)}
              onSubmit={async (v) => {
                await api.post(`/api/activities/${id}`, v);
                done(t('Saved'));
              }}
            />
          )}
          {dialog === 'opening' && (
            <FormModal
              title={t('Opening balance of {name}', { name: c.name })}
              intro={t('Adds a debt from before you used BMS. It does not count as a sale.')}
              fields={[{ name: 'amount', label: t('Amount they owed'), type: 'money', min: '0.01', required: true }]}
              onClose={() => setDialog(null)}
              onSubmit={async (v) => {
                await api.post(`/api/customers/${id}/opening-balance`, v);
                done(t('Saved'));
              }}
            />
          )}
        </div>
      )}
    </DataState>
  );
}

function Purchases({ id }: { id: number }) {
  const business = useBusiness();
  const t = useT();
  const fmt = money(business);
  const [page, setPage] = useState(0);
  const sales = useAsync(() => api.get<Page<SaleSummary>>('/api/sales', { customerId: id, page, size: 20 }), [id, page]);
  return (
    <DataState {...sales} onRetry={sales.reload} isEmpty={(d) => d.content.length === 0} empty={<Empty icon="receipt">{t('No purchases you can see.')}</Empty>}>
      {(d) => (
        <>
          <DataTable
            rows={d.content}
            rowKey={(s) => s.id}
            to={(s) => `/sales/${s.id}`}
            cols={[
              { head: t('Receipt'), cell: (s) => <span className="mono">{s.receiptNumber}</span>, main: true },
              { head: t('Date'), cell: (s) => formatDateTime(s.createdAt, business.timezone), bare: true },
              { head: t('Status'), cell: (s) => <StatusPill tone={toneOf(s.status)}>{t(statusLabels[s.status])}</StatusPill>, bare: true },
              { head: t('Refunded'), cell: (s) => (s.refundedTotal > 0 ? fmt(s.refundedTotal) : ''), num: true },
              { head: t('Total'), cell: (s) => fmt(s.total), num: true, side: true },
            ]}
          />
          <Pagination page={d} onPage={setPage} />
        </>
      )}
    </DataState>
  );
}

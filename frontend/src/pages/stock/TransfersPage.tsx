import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { Branch, Page, Product } from '../../api/types';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import Icon from '../../components/Icon';
import ProductSearch from '../../components/ProductSearch';
import { DataState, DataTable, Empty, ErrorBanner, Field, Modal, PageHead, Pagination, StatusPill, useSave, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDateTime } from '../../lib/format';
import { optionsOf, toneOf, transferStatuses } from '../../lib/labels';
import { useAsync } from '../../lib/useAsync';

interface TransferRow {
  id: number;
  transferNumber: string;
  status: string;
  createdAt: string;
  fromBranch: string;
  toBranch: string;
  sentByName: string;
  lineCount: number;
  totalQuantity: number;
}

export default function TransfersPage() {
  const t = useT();
  const business = useBusiness();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(0);
  const places = useAsync(() => api.get<Branch[]>('/api/branches', { all: true }), []);
  const list = useAsync(() => api.get<Page<TransferRow>>('/api/transfers', { status, page, size: 25 }), [status, page]);
  const active = (places.data ?? []).filter((b) => b.active);
  const adding = params.get('new') === '1' && active.length > 1;
  return (
    <div>
      <PageHead title={t('Transfers')} text={t('Stock sent from one place to another. It arrives when someone there confirms it.')}>
        {active.length > 1 && (
          <button className="btn btn-primary" onClick={() => setParams({ new: '1' })}>
            <Icon name="swap" size={16} /> {t('Move stock')}
          </button>
        )}
      </PageHead>
      {places.data && active.length < 2 ? (
        <Empty icon="store" title={t('You have one location')} action={user?.role === 'OWNER' && <Link className="btn btn-primary" to="/settings/branches">{t('Add a branch or warehouse')}</Link>}>
          {t('Add a second shop or warehouse to move stock between them.')}
        </Empty>
      ) : (
        <>
          <div className="toolbar">
            <select value={status} aria-label={t('Status')} onChange={(e) => (setStatus(e.target.value), setPage(0))}>
              <option value="">{t('Any status')}</option>
              {optionsOf(transferStatuses, t).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </div>
          <DataState {...list} onRetry={list.reload} isEmpty={(d) => d.content.length === 0} empty={<Empty icon="swap" title={t('No transfers here')} />}>
            {(d) => (
              <>
                <DataTable
                  rows={d.content}
                  rowKey={(r) => r.id}
                  to={(r) => `/transfers/${r.id}`}
                  cols={[
                    { head: t('Number'), cell: (r) => <span className="mono">{r.transferNumber}</span>, main: true },
                    { head: t('From'), cell: (r) => r.fromBranch },
                    { head: t('To'), cell: (r) => r.toBranch },
                    { head: t('Sent'), cell: (r) => formatDateTime(r.createdAt, business.timezone), bare: true },
                    { head: t('By'), cell: (r) => r.sentByName },
                    { head: t('Units'), cell: (r) => t('{units} of {n} products', { units: r.totalQuantity, n: r.lineCount }), num: true, bare: true },
                    { head: t('Status'), cell: (r) => <StatusPill tone={toneOf(r.status)}>{t(transferStatuses[r.status])}</StatusPill>, side: true },
                  ]}
                />
                <Pagination page={d} onPage={setPage} />
              </>
            )}
          </DataState>
        </>
      )}
      {adding && <NewTransfer places={active} onClose={() => setParams({})} />}
    </div>
  );
}

function NewTransfer({ places, onClose }: { places: Branch[]; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const { branches, branchId } = useAuth();
  const [from, setFrom] = useState(branchId ?? branches[0].id);
  const [to, setTo] = useState(places.find((b) => b.id !== from)!.id);
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<{ id: number; name: string; quantity: string }[]>([]);
  const [stock, setStock] = useState<Record<number, number>>({});
  const save = useSave();

  useEffect(() => {
    if (from === to) setTo(places.find((b) => b.id !== from)!.id);
  }, [from, to, places]);
  const add = (p: Product) => {
    setLines((all) => (all.some((l) => l.id === p.id) ? all : [...all, { id: p.id, name: p.name, quantity: '1' }]));
    api.get<{ branchId: number; quantity: number }[]>(`/api/products/${p.id}/stock`).then((s) => setStock((x) => ({ ...x, ...Object.fromEntries(s.map((b) => [p.id * 1e6 + b.branchId, b.quantity])) })), () => {});
  };
  const here = (id: number) => stock[id * 1e6 + from];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save.run(async () => {
      const r = await api.post<{ id: number; transferNumber: string }>('/api/transfers', { fromBranchId: from, toBranchId: to, note: note.trim() || null, items: lines.map((l) => ({ productId: l.id, quantity: Number(l.quantity) })) });
      toast(t('Transfer sent'));
      navigate(`/transfers/${r.id}`);
    });
  };
  return (
    <Modal title={t('Move stock')} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <ErrorBanner message={save.message} />
        <div className="grid-2">
          <Field label={t('From')}>
            <select value={from} onChange={(e) => setFrom(Number(e.target.value))}>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('To')}>
            <select value={to} onChange={(e) => setTo(Number(e.target.value))}>
              {places
                .filter((b) => b.id !== from)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
            </select>
          </Field>
        </div>
        <ProductSearch onPick={add} stockOnly />
        <div style={{ margin: '0.8rem 0' }}>
          {lines.length === 0 ? (
            <Empty compact>{t('Search for a product above to add it.')}</Empty>
          ) : (
            <DataTable
              rows={lines}
              rowKey={(l) => l.id}
              cols={[
                { head: t('Product'), cell: (l) => l.name, main: true },
                { head: t('There now'), cell: (l) => here(l.id) ?? '…', num: true },
                {
                  head: t('Send'),
                  num: true,
                  side: true,
                  cell: (l) => <input className="qty-input" type="number" min={1} step={1} required value={l.quantity} onChange={(e) => setLines(lines.map((x) => (x.id === l.id ? { ...x, quantity: e.target.value } : x)))} aria-label={t('Quantity of {name}', { name: l.name })} />,
                },
                { head: '', actions: true, cell: (l) => <button type="button" className="icon-btn" aria-label={t('Remove {name}', { name: l.name })} onClick={() => setLines(lines.filter((x) => x.id !== l.id))}><Icon name="trash" size={16} /></button> },
              ]}
            />
          )}
        </div>
        <Field label={t('Note')} optional>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </Field>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn btn-primary" disabled={save.busy || lines.length === 0}>
            {save.busy ? t('Saving…') : t('Send stock')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

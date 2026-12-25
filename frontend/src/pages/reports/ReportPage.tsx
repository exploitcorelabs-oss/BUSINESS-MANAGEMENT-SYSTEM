import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, saveFile } from '../../api/client';
import { useAuth, useBusiness } from '../../auth/AuthContext';
import { BarList, Legend, TimeChart, type Series } from '../../components/charts';
import Icon from '../../components/Icon';
import { PeriodPicker, usePeriod } from '../../components/Period';
import { DataState, DataTable, Empty, PageHead } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { toCsv } from '../../lib/csv';
import { formatDate, formatMonth, formatNumber, money } from '../../lib/format';
import { reportCodes, reportColumns, reportGroups, reportInfo } from '../../lib/reports';
import { useAsync } from '../../lib/useAsync';

interface Column {
  key: string;
  type: 'TEXT' | 'DATE' | 'MONTH' | 'NUMBER' | 'MONEY' | 'PERCENT' | 'CODE';
}
type Row = Record<string, string | number | undefined>;
interface Report {
  key: string;
  from: string;
  to: string;
  columns: Column[];
  rows: Row[];
  totals: Record<string, number>;
  chart: { kind: 'LINE' | 'BAR' | 'NONE'; label?: string; values: string[] };
}
const numeric = ['NUMBER', 'MONEY', 'PERCENT'];
/** Lines that add up the lines above them. */
const sums = ['TOTAL_INCOME', 'GROSS_PROFIT', 'TOTAL_EXPENSES', 'NET_PROFIT', 'OPENING_CASH', 'NET_CASH', 'CLOSING_CASH'];
const PAGE = 100;

export default function ReportPage() {
  const { key = '' } = useParams();
  const info = reportInfo[key];
  const t = useT();
  const navigate = useNavigate();
  const business = useBusiness();
  const { branches, branchId } = useAuth();
  const fmt = money(business);
  const [period, setPeriod] = usePeriod(key.endsWith('by-month') || key === 'payroll' || key === 'tax-summary' ? 'year' : 'month');
  const [sort, setSort] = useState<{ key: string; up: boolean } | null>(null);
  const [shown, setShown] = useState(PAGE);
  const data = useAsync(() => (info ? api.get<Report>(`/api/reports/run/${key}`, { from: period.from, to: period.to }) : Promise.resolve(null)), [key, period, info]);
  const available = useAsync(() => api.get<string[]>('/api/reports/run'), []);

  const plain = (c: Column, v: string | number | undefined): string | number => (v === undefined || v === null ? '' : c.type === 'CODE' ? t(reportCodes[v] ?? String(v)) : c.key === 'account' ? t(String(v)) : c.type === 'MONTH' ? String(v).slice(0, 7) : v);
  const shownValue = (c: Column, v: string | number | undefined): string => {
    if (v === undefined || v === null || v === '') return c.key === 'category' ? t('No category') : '–';
    if (c.type === 'MONEY') return fmt(Number(v));
    if (c.type === 'NUMBER') return formatNumber(Number(v));
    if (c.type === 'PERCENT') return `${Number(v)}%`;
    if (c.type === 'DATE') return formatDate(String(v));
    if (c.type === 'MONTH') return formatMonth(String(v));
    return String(plain(c, v));
  };
  const rows = useMemo(() => {
    const list = data.data?.rows ?? [];
    if (!sort) return list;
    const dir = sort.up ? 1 : -1;
    return [...list].sort((a, b) => {
      const x = a[sort.key];
      const y = b[sort.key];
      if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * dir;
    });
  }, [data.data, sort]);

  if (!info) return <Empty icon="chart" title={t('There is no such report')} />;
  const place = branchId === null ? (branches.length > 1 ? t('All branches') : '') : (branches.find((b) => b.id === branchId)?.name ?? '');
  const range = info.now ? t('As it stands now') : `${formatDate(period.from)} – ${formatDate(period.to)}`;
  const heading = (c: Column) => t(reportColumns[c.key] ?? c.key);
  const statement = data.data?.columns.some((c) => c.key === 'section');

  const download = (d: Report) =>
    saveFile(
      new Blob([toCsv([d.columns.map(heading), ...rows.map((r) => d.columns.map((c) => plain(c, r[c.key])))])], { type: 'text/csv' }),
      `${key}${info.now ? '' : `-${period.from}-${period.to}`}.csv`,
    );

  const chart = (d: Report) => {
    if (d.chart.kind === 'NONE' || d.rows.length < 2 || !d.chart.label) return null;
    const label = d.columns.find((c) => c.key === d.chart.label)!;
    const time = label.type === 'DATE' || label.type === 'MONTH' || label.key === 'hour';
    if (!time) {
      const value = d.chart.values[0];
      const top = [...d.rows].sort((a, b) => Number(b[value] ?? 0) - Number(a[value] ?? 0)).filter((r) => Number(r[value] ?? 0) > 0).slice(0, 10);
      if (top.length < 2) return null;
      return (
        <section className="card no-print" style={{ marginBottom: '1rem' }}>
          <h2>{top.length < d.rows.length ? t('{what}, the top {n}', { what: t(reportColumns[value]), n: top.length }) : t(reportColumns[value])}</h2>
          <BarList rows={top.map((r, i) => ({ key: i, name: shownValue(label, r[label.key]), value: Number(r[value]) }))} format={fmt} />
        </section>
      );
    }
    const series: Series[] = d.chart.values.map((v, i) => ({ name: t(reportColumns[v]), color: `var(--series-${i + 1})`, values: d.rows.map((r) => Number(r[v] ?? 0)) }));
    return (
      <section className="card no-print" style={{ marginBottom: '1rem' }}>
        {series.length > 1 ? <Legend series={series} /> : <h2>{series[0].name}</h2>}
        <TimeChart
          kind={d.chart.kind === 'LINE' && d.rows.length > 2 ? 'line' : 'bar'}
          labels={d.rows.map((r) => (label.type === 'DATE' ? formatDate(String(r[label.key])).replace(/,? \d{4}$/, '') : label.type === 'MONTH' ? formatMonth(String(r[label.key])).slice(0, 3) : String(r[label.key]).slice(0, 5)))}
          tipLabels={d.rows.map((r) => shownValue(label, r[label.key]))}
          series={series}
          format={fmt}
          label={t(info.title)}
        />
      </section>
    );
  };

  return (
    <div>
      <PageHead crumbs={[['/reports', t('Reports')]]} title={t(info.title)} text={t(info.text)}>
        <button className="btn" disabled={!data.data?.rows.length} onClick={() => data.data && download(data.data)}>
          <Icon name="download" size={16} /> {t('Save as CSV')}
        </button>
        <button className="btn" disabled={!data.data?.rows.length} onClick={() => (setShown(Infinity), setTimeout(() => window.print(), 50))}>
          <Icon name="print" size={16} /> {t('Print')}
        </button>
      </PageHead>
      <div className="toolbar">
        <select
          className="report-pick"
          aria-label={t('Report')}
          value={key}
          onChange={(e) => {
            setSort(null);
            setShown(PAGE);
            navigate(`/reports/${e.target.value}`);
          }}
        >
          {reportGroups.map((g) => (
            <optgroup key={g.title} label={t(g.title)}>
              {g.keys
                .filter((k) => k === key || available.data?.includes(k))
                .map((k) => (
                  <option key={k} value={k}>
                    {t(reportInfo[k].title)}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        {!info.now && <PeriodPicker value={period} onChange={(p) => (setPeriod(p), setShown(PAGE))} keys={['today', 'week', 'month', 'quarter', 'year', 'custom']} />}
        {place && <span className="muted">{place}</span>}
      </div>
      <DataState {...data} onRetry={data.reload} isEmpty={(d) => !d || d.rows.length === 0} empty={<Empty icon="chart" title={info.now ? t('Nothing to show') : t('Nothing in this period')}>{info.now ? undefined : t('Try a longer period or another branch.')}</Empty>}>
        {(d) => (
          <div>
            {chart(d!)}
            <div className="print-sheet">
              <div className="print-only" style={{ marginBottom: '0.8rem' }}>
                <h1>{t(info.title)}</h1>
                <p>{[business.name, place, range].filter(Boolean).join(' · ')}</p>
              </div>
              {!statement && (
                <div className="toolbar no-print sort-bar">
                  <label className="inline">
                    {t('Sort by')}
                    <select value={sort ? `${sort.key}:${sort.up ? 1 : 0}` : ''} onChange={(e) => setSort(e.target.value ? { key: e.target.value.split(':')[0], up: e.target.value.endsWith(':1') } : null)}>
                      <option value="">{t('Usual order')}</option>
                      {d!.columns.map((c) => [
                        <option key={c.key + 1} value={`${c.key}:1`}>
                          {heading(c)} ↑
                        </option>,
                        <option key={c.key + 0} value={`${c.key}:0`}>
                          {heading(c)} ↓
                        </option>,
                      ])}
                    </select>
                  </label>
                  <span className="muted">{t('{n} rows', { n: d!.rows.length })}</span>
                </div>
              )}
              <DataTable
                rows={rows.slice(0, shown).map((r, i) => ({ ...r, i }) as Row & { i: number })}
                rowKey={(r) => r.i}
                rowClass={(r) => (statement && sums.includes(String(r.section)) ? 'strong sum-row' : '')}
                cols={d!.columns.map((c, i) => ({
                  head: heading(c),
                  main: i === 0,
                  num: numeric.includes(c.type),
                  side: i === d!.columns.length - 1,
                  cell: (r: Row) => (statement && c.key === 'account' && !r.account ? '' : shownValue(c, r[c.key])),
                }))}
                foot={
                  Object.keys(d!.totals).length > 0 && (
                    <tr>
                      {d!.columns.map((c, i) => (
                        <td key={c.key} className={numeric.includes(c.type) ? 'num' : ''} data-label={heading(c)}>
                          {d!.totals[c.key] !== undefined ? shownValue(c, d!.totals[c.key]) : i === 0 ? t('Total') : ''}
                        </td>
                      ))}
                    </tr>
                  )
                }
              />
              {rows.length > shown && (
                <p style={{ textAlign: 'center', marginTop: '0.8rem' }}>
                  <button className="btn" onClick={() => setShown(shown + PAGE * 5)}>
                    {t('Show more ({n} left)', { n: rows.length - shown })}
                  </button>
                </p>
              )}
              {d!.rows.length >= 5000 && <p className="muted">{t('Only the first 5,000 rows are shown. Choose a shorter period to see the rest.')}</p>}
            </div>
          </div>
        )}
      </DataState>
    </div>
  );
}

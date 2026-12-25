import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import Icon from '../../components/Icon';
import { DataState, PageHead } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { reportGroups, reportInfo } from '../../lib/reports';
import { useAsync } from '../../lib/useAsync';

export default function ReportsPage() {
  const t = useT();
  const available = useAsync(() => api.get<string[]>('/api/reports/run'), []);
  return (
    <div>
      <PageHead title={t('Reports')} text={t('Every report can be filtered by period and branch, printed, or saved for a spreadsheet.')} />
      <DataState {...available} onRetry={available.reload}>
        {(keys) => (
          <div className="report-groups">
            {reportGroups
              .map((g) => ({ ...g, keys: g.keys.filter((k) => keys.includes(k)) }))
              .filter((g) => g.keys.length > 0)
              .map((g) => (
                <section key={g.title}>
                  <h2>{t(g.title)}</h2>
                  <ul>
                    {g.keys.map((k) => (
                      <li key={k}>
                        <Link to={`/reports/${k}`}>
                          <span>
                            <strong>{t(reportInfo[k].title)}</strong>
                            <span>{t(reportInfo[k].text)}</span>
                          </span>
                          <Icon name="chevron" size={16} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
          </div>
        )}
      </DataState>
    </div>
  );
}

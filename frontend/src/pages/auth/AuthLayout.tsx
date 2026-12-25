import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Mark } from '../../components/Icon';
import LanguageSwitch from '../../components/LanguageSwitch';
import { useT } from '../../i18n/I18nProvider';

// A barcode read left to right: bars start level, like on a product, and end as the columns of a growing business.
const widths = [3, 1, 2, 4, 1, 1, 3, 2, 1, 4, 2, 1, 3, 1, 2, 2, 4, 1, 3, 1, 1, 2, 4, 3, 1, 2, 1, 3, 2, 4, 1, 2, 3, 1, 4, 2];
const swing = [0, 6, -4, 3, -8, 5, -2, 9, -6, 4, -9, 7, -3, 8, -5, 2, -7, 6, -10, 5, -4, 10, -6, 3, -8, 6, -2, 9, -7, 4, -5, 8, -9, 3, -2, 0];

function BarsArt() {
  let x = 0;
  const bars = widths.map((w, i) => {
    const p = i / (widths.length - 1);
    const h = 52 - 26 * Math.min(1, p * 3) + 72 * Math.max(0, p - 0.3) + swing[i] * Math.min(1, p * 2.2);
    const bar = { x, w: w * 2.1, h: Math.max(8, h) };
    x += w * 2.1 + 3.2;
    return bar;
  });
  return (
    <svg viewBox={`0 0 ${x - 3.2} 100`} preserveAspectRatio="none" aria-hidden="true">
      {bars.map((b, i) => (
        <rect key={i} x={b.x} y={100 - b.h} width={b.w} height={b.h} fill={i === 29 ? '#e9a23b' : i % 5 === 3 ? '#2f6f80' : '#1d4b59'} />
      ))}
    </svg>
  );
}

/** The page frame shared by every screen before sign-in. */
export default function AuthLayout({ title, lead, children, wide, foot }: { title: string; lead?: ReactNode; children: ReactNode; wide?: boolean; foot?: ReactNode }) {
  const t = useT();
  return (
    <div className="auth">
      <main className="auth-main">
        <div className="auth-top">
          <Link to="/" className="auth-logo">
            <Mark size={30} /> BMS
          </Link>
          <LanguageSwitch />
        </div>
        <div className={'auth-body' + (wide ? ' wide' : '')}>
          <h1>{title}</h1>
          <p className="lead">{lead}</p>
          {children}
          {foot && <p className="auth-foot">{foot}</p>}
        </div>
      </main>
      <aside className="auth-art">
        <div>
          <h2>{t('Every sale, every shilling, every shelf.')}</h2>
          <p>{t('Sell at the counter, know what is in stock, see who owes you, and close the month with books that balance.')}</p>
        </div>
        <BarsArt />
      </aside>
    </div>
  );
}

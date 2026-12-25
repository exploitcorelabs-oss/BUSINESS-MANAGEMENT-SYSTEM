import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { Page, Product } from '../api/types';
import { useBusiness } from '../auth/AuthContext';
import { useT } from '../i18n/I18nProvider';
import { money } from '../lib/format';
import { useDebounced } from '../lib/useAsync';
import CameraScanner, { CameraButton } from './CameraScanner';

/** Finds a product by name, code or barcode. A scanned barcode is picked at once. */
export default function ProductSearch({ onPick, stockOnly, showPrice, placeholder }: { onPick: (p: Product) => void; stockOnly?: boolean; showPrice?: boolean; placeholder?: string }) {
  const t = useT();
  const fmt = money(useBusiness());
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Product[] | null>(null);
  const [at, setAt] = useState(0);
  const [camera, setCamera] = useState(false);
  const [missing, setMissing] = useState<string | null>(null);
  const dq = useDebounced(q.trim(), 220);

  useEffect(() => {
    if (!dq) return setResults(null);
    let live = true;
    api.get<Page<Product>>('/api/products', { q: dq, size: 10 }).then(
      (p) => live && (setResults(p.content.filter((x) => !stockOnly || x.trackStock)), setAt(0)),
      () => live && setResults([]),
    );
    return () => {
      live = false;
    };
  }, [dq, stockOnly]);

  const pick = (p: Product) => {
    onPick(p);
    setQ('');
    setResults(null);
    setMissing(null);
  };
  const byCode = (code: string) =>
    api.get<Product>(`/api/products/barcode/${encodeURIComponent(code)}`).then(
      (p) => (stockOnly && !p.trackStock ? setMissing(code) : pick(p)),
      () => (results?.[at] ? pick(results[at]) : setMissing(code)),
    );

  return (
    <div>
      <div className="input-with-button">
        <div className="picker grow">
          <input
            value={q}
            placeholder={placeholder ?? t('Add a product by name or barcode')}
            aria-label={placeholder ?? t('Add a product by name or barcode')}
            role="combobox"
            aria-expanded={!!results}
            autoComplete="off"
            onChange={(e) => (setQ(e.target.value), setMissing(null))}
            onBlur={() => setTimeout(() => setResults(null), 180)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (q.trim()) void byCode(q.trim());
              }
              if (e.key === 'ArrowDown') (e.preventDefault(), setAt((i) => Math.min(i + 1, (results?.length ?? 1) - 1)));
              if (e.key === 'ArrowUp') (e.preventDefault(), setAt((i) => Math.max(i - 1, 0)));
            }}
          />
          {results && (
            <div className="dropdown" role="listbox">
              {results.length === 0 && <div className="dropdown-item muted">{t('No products match.')}</div>}
              {results.map((p, i) => (
                <button type="button" key={p.id} role="option" aria-selected={i === at} className={'dropdown-item' + (i === at ? ' active' : '')} onMouseDown={(e) => (e.preventDefault(), pick(p))}>
                  <span>
                    {p.name} {p.barcode && <span className="muted small mono">{p.barcode}</span>}
                  </span>
                  <span className="muted nowrap">
                    {showPrice && fmt(p.sellingPrice)}
                    {showPrice && p.trackStock && ' · '}
                    {p.trackStock && t('{n} in stock', { n: p.branchStock ?? p.stockQuantity })}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        <CameraButton onClick={() => setCamera(true)} />
      </div>
      {missing && <p className="field-error">{t('No product found for “{code}”.', { code: missing })}</p>}
      {camera && <CameraScanner onClose={() => setCamera(false)} onDetected={(c) => void byCode(c)} />}
    </div>
  );
}

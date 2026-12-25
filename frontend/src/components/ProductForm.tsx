import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage } from '../api/client';
import type { Product } from '../api/types';
import { useBusiness } from '../auth/AuthContext';
import { useT } from '../i18n/I18nProvider';
import { money } from '../lib/format';
import CameraScanner, { CameraButton } from './CameraScanner';
import { ErrorBanner, Field, Switch } from './ui';

interface Props {
  product?: Product | null;
  presetBarcode?: string;
  onSaved: (p: Product) => void;
  onCancel: () => void;
  /** Called when the barcode is already registered and the user chooses to open that product. */
  onOpenExisting?: (p: Product) => void;
}

const str = (v: number | undefined | null) => (v === undefined || v === null ? '' : String(v));

export default function ProductForm({ product, presetBarcode, onSaved, onCancel, onOpenExisting }: Props) {
  const business = useBusiness();
  const t = useT();
  const fmt = money(business);
  const editing = !!product;
  const [form, setForm] = useState({
    barcode: product?.barcode ?? presetBarcode ?? '',
    name: product?.name ?? '',
    category: product?.category ?? '',
    sellingPrice: str(product?.sellingPrice),
    costPrice: str(product?.costPrice),
    initialStock: '0',
    lowStockThreshold: str(product?.lowStockThreshold ?? 5),
    taxRate: str(product?.taxRate ?? business.defaultTaxRate),
    sku: product?.sku ?? '',
    unit: product?.unit ?? '',
    description: product?.description ?? '',
    trackStock: product?.trackStock ?? true,
    trackBatches: product?.trackBatches ?? false,
  });
  const [existing, setExisting] = useState<Product | null>(null);
  const [error, setError] = useState<ApiError | string | null>(null);
  const [busy, setBusy] = useState(false);
  const [categories, setCategories] = useState<string[]>([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const barcodeRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.get<string[]>('/api/products/categories').then(setCategories, () => {});
    if (presetBarcode) nameRef.current?.focus();
    else if (!editing) barcodeRef.current?.focus();
  }, [presetBarcode, editing]);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const fe = (f: string) => (error instanceof ApiError ? error.fieldError(f) : undefined);

  const checkBarcode = async (value = form.barcode) => {
    const code = value.trim();
    setExisting(null);
    if (!code || code === product?.barcode) return;
    try {
      const found = await api.get<Product>(`/api/products/barcode/${encodeURIComponent(code)}`);
      if (found.id !== product?.id) setExisting(found);
    } catch {
      /* not registered yet: fine */
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = {
      name: form.name,
      barcode: form.barcode.trim() || null,
      category: form.category || null,
      sellingPrice: form.sellingPrice,
      costPrice: form.costPrice === '' ? null : form.costPrice,
      initialStock: editing ? null : form.trackStock ? Number(form.initialStock || 0) : 0,
      lowStockThreshold: Number(form.lowStockThreshold || 0),
      taxRate: form.taxRate === '' ? null : form.taxRate,
      version: product?.version ?? null,
      sku: form.sku.trim() || null,
      unit: form.unit.trim() || null,
      description: form.description.trim() || null,
      trackStock: form.trackStock,
      trackBatches: form.trackStock && form.trackBatches,
    };
    try {
      const saved = editing
        ? await api.put<Product>(`/api/products/${product!.id}`, body)
        : await api.post<Product>('/api/products', body);
      onSaved(saved);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'BARCODE_EXISTS' && err.body?.details?.product) {
        setExisting(err.body.details.product);
      }
      setError(err instanceof ApiError ? err : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="form">
      <ErrorBanner message={error instanceof ApiError ? error.message : error} />
      <Field label={t('Barcode')} hint={t('Scan it with a USB scanner or the camera, or type it. Leave empty for items without a barcode.')} error={fe('barcode')}>
        <div className="input-with-button">
        <input
          ref={barcodeRef}
          value={form.barcode}
          onChange={set('barcode')}
          onBlur={() => checkBarcode()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault(); // scanners send Enter; move on instead of submitting
              checkBarcode();
              nameRef.current?.focus();
            }
          }}
          maxLength={64}
          autoComplete="off"
        />
          <CameraButton onClick={() => setCameraOpen(true)} />
        </div>
      </Field>
      {cameraOpen && (
        <CameraScanner
          title={t('Scan product barcode')}
          onClose={() => setCameraOpen(false)}
          onDetected={(code) => {
            setForm((f) => ({ ...f, barcode: code }));
            checkBarcode(code);
            setTimeout(() => nameRef.current?.focus(), 0);
          }}
        />
      )}
      {existing && (
        <div className="alert alert-warn">
          <div>
            {t('This barcode is already registered to')} <strong>{existing.name}</strong> ({fmt(existing.sellingPrice)},{' '}
            {t('{n} in stock', { n: existing.stockQuantity })}
            {existing.active ? '' : `, ${t('archived')}`}).
          </div>
          {onOpenExisting && (
            <button type="button" className="btn btn-small" onClick={() => onOpenExisting(existing)}>
              {t('Open existing product')}
            </button>
          )}
        </div>
      )}
      <Field label={t('Name')} error={fe('name')}>
        <input ref={nameRef} value={form.name} onChange={set('name')} required maxLength={200} />
      </Field>
      <div className="grid-2">
        <Field label={t('Selling price')} error={fe('sellingPrice')}>
          <input type="number" inputMode="decimal" min="0" step="0.01" value={form.sellingPrice} onChange={set('sellingPrice')} required />
        </Field>
        <Field label={t('Cost price (optional)')} error={fe('costPrice')} hint={t('Used for profit estimates')}>
          <input type="number" inputMode="decimal" min="0" step="0.01" value={form.costPrice} onChange={set('costPrice')} />
        </Field>
      </div>
      <div className="grid-3">
        {!editing && form.trackStock && (
          <Field label={t('Opening stock')} error={fe('initialStock')}>
            <input type="number" inputMode="numeric" min="0" step="1" value={form.initialStock} onChange={set('initialStock')} />
          </Field>
        )}
        {form.trackStock && (
        <Field label={t('Low-stock alert at')} error={fe('lowStockThreshold')}>
          <input type="number" inputMode="numeric" min="0" step="1" value={form.lowStockThreshold} onChange={set('lowStockThreshold')} required />
        </Field>
        )}
        <Field label={t('{tax} rate %', { tax: t(business.taxLabel) })} error={fe('taxRate')}>
          <input type="number" inputMode="decimal" min="0" max="100" step="0.001" value={form.taxRate} onChange={set('taxRate')} />
        </Field>
      </div>
      <div className="grid-3">
      <Field label={t('Category')} error={fe('category')}>
        <input value={form.category} onChange={set('category')} list="categories" maxLength={100} />
        <datalist id="categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </Field>
      <Field label={t('Item code (SKU)')} optional error={fe('sku')}>
        <input value={form.sku} onChange={set('sku')} maxLength={64} />
      </Field>
      <Field label={t('Sold by')} optional error={fe('unit')} hint={t('For example piece, kg or hour')}>
        <input value={form.unit} onChange={set('unit')} maxLength={20} />
      </Field>
      </div>
      <Field label={t('Description')} optional error={fe('description')}>
        <textarea value={form.description} onChange={set('description')} maxLength={1000} />
      </Field>
      <Switch label={t('Keep count of stock')} text={t('Turn this off for services and things you never run out of.')} checked={form.trackStock} onChange={(trackStock) => setForm({ ...form, trackStock })} />
      {form.trackStock && <Switch label={t('Track batches and expiry dates')} text={t('Oldest batches are sold first, and you are warned before they expire.')} checked={form.trackBatches} onChange={(trackBatches) => setForm({ ...form, trackBatches })} />}
      {editing && <p className="muted">{t('Stock is changed from Inventory (receive or adjust), so every change is recorded.')}</p>}
      <div className="actions">
        <button type="button" className="btn" onClick={onCancel}>
          {t('Cancel')}
        </button>
        <button className="btn btn-primary" disabled={busy}>
          {busy ? t('Saving…') : editing ? t('Save changes') : t('Add product')}
        </button>
      </div>
    </form>
  );
}

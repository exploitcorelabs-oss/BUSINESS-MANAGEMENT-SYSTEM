import { useRef } from 'react';
import { api } from '../api/client';
import type { Business } from '../api/types';
import { useAuth, useBusiness } from '../auth/AuthContext';
import { useT } from '../i18n/I18nProvider';
import Icon from './Icon';
import { ErrorBanner, useSave, useToast } from './ui';

/** Shrinks a picture to at most 512 px, so any photo of a logo fits and pages stay fast. */
async function toDataUrl(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 512 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const png = canvas.toDataURL('image/png');
  return png.length <= 270_000 ? png : canvas.toDataURL('image/webp', 0.85);
}

export default function LogoPicker() {
  const business = useBusiness();
  const { setBusiness } = useAuth();
  const t = useT();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const save = useSave();
  const send = (logo: string | null) =>
    save.run(async () => {
      setBusiness(await api.put<Business>('/api/business/logo', { logo }));
      toast(logo ? t('Logo saved') : t('Logo removed'));
    });
  return (
    <div className="field">
      <span className="field-label">{t('Logo')}</span>
      <div className="inline" style={{ gap: '0.9rem' }}>
        <span className="logo-box">{business.logo ? <img src={business.logo} alt={t('Logo')} /> : <Icon name="store" size={30} />}</span>
        <span className="btn-row">
          <button type="button" className="btn" disabled={save.busy} onClick={() => input.current?.click()}>
            <Icon name="upload" size={16} /> {save.busy ? t('Saving…') : t('Choose a picture')}
          </button>
          {business.logo && (
            <button type="button" className="btn btn-ghost" disabled={save.busy} onClick={() => send(null)}>
              {t('Remove')}
            </button>
          )}
        </span>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) {
            toDataUrl(file).then(send, () => save.setError(t('This file could not be read as a picture. Use PNG, JPEG or WebP.')));
          }
        }}
      />
      <span className="field-hint">{t('Shown in the menu, on receipts and on invoices.')}</span>
      <ErrorBanner message={save.message} />
    </div>
  );
}

import { useAuth } from '../auth/AuthContext';
import { languages } from '../i18n/core';
import { useI18n } from '../i18n/I18nProvider';

/** English / Kiswahili toggle. Each option is labelled in its own language so anyone can find theirs. */
export default function LanguageSwitch({ className = '' }: { className?: string }) {
  const { lang, t } = useI18n();
  const { setLanguage } = useAuth();
  return (
    <div className={'lang-switch ' + className} role="group" aria-label={t('Language')}>
      {languages.map((l) => (
        <button
          key={l.code}
          type="button"
          lang={l.code}
          className={'lang-option' + (lang === l.code ? ' active' : '')}
          aria-pressed={lang === l.code}
          title={l.label}
          onClick={() => setLanguage(l.code)}
        >
          {l.short}
        </button>
      ))}
    </div>
  );
}

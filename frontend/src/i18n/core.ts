// Translation core, free of React so plain modules (API client, formatters) and node tests can use it.
// English text is the key: t('Sign in') looks the text up in the Swahili dictionary and falls back to English.
import { sw } from './sw.ts';

export type Lang = 'en' | 'sw';
export type Params = Record<string, string | number>;

export const languages: { code: Lang; label: string; short: string }[] = [
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'sw', label: 'Kiswahili', short: 'SW' },
];

const STORAGE_KEY = 'bms.lang';
const dictionaries: Record<Lang, Record<string, string>> = { en: {}, sw };

export function isLang(v: unknown): v is Lang {
  return v === 'en' || v === 'sw';
}

function initialLang(): Lang {
  try {
    const saved = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (isLang(saved)) return saved;
  } catch {
    /* storage blocked */
  }
  const nav = globalThis.navigator?.language?.toLowerCase() ?? '';
  return nav.startsWith('sw') ? 'sw' : 'en';
}

let current: Lang = initialLang();

/** The language in use on this device: what the API client sends as Accept-Language. */
export function getLang(): Lang {
  return current;
}

/** Switches the language for this device and remembers it for the next visit, also before sign-in. */
export function storeLang(lang: Lang) {
  current = lang;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, lang);
  } catch {
    /* storage blocked: the choice lasts for this visit */
  }
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

/** Fills {name} placeholders. */
export function fill(text: string, params?: Params): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

const irregular: Record<string, string> = { people: 'person', entries: 'entry', deliveries: 'delivery' };

/** English counts are written in the plural; with one of something, "1 invoices" becomes "1 invoice". */
function singular(text: string): string {
  return text.replace(/\{n\} (\w+)/, (m, word: string) => (irregular[word] ? `{n} ${irregular[word]}` : /[^s]s$/.test(word) ? m.slice(0, -1) : m));
}

export function translate(lang: Lang, text: string, params?: Params): string {
  return fill(dictionaries[lang][text] ?? (params?.n === 1 ? singular(text) : text), params);
}

/** Translates into the current language; for code outside React components. */
export function tr(text: string, params?: Params): string {
  return translate(current, text, params);
}

/** Locale for Intl date formatting: Swahili month and day names in Swahili. */
export function dateLocale(lang: Lang = current): string | undefined {
  return lang === 'sw' ? 'sw' : undefined;
}

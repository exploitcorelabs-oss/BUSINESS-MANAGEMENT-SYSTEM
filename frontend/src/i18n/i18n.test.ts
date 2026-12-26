import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fill, translate } from './core.ts';
import { sw } from './sw.ts';

const srcDir = join(import.meta.dirname, '..');
const sources = (readdirSync(srcDir, { recursive: true }) as string[])
  .filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.test.ts') && !f.startsWith('i18n'))
  .map((f) => ({ file: f, text: readFileSync(join(srcDir, f), 'utf8') }));

/** Every English text the app translates: literal t('…') / tr('…') calls and the label maps shown through t(). */
function englishTexts(): Map<string, string> {
  const found = new Map<string, string>();
  for (const { file, text } of sources) {
    for (const m of text.matchAll(/\btr?\(\s*'((?:\\'|[^'])*)'/g)) found.set(m[1].replace(/\\'/g, "'"), file);
    for (const m of text.matchAll(/\btr?\(\s*"([^"]*)"/g)) found.set(m[1], file);
  }
  // Maps of labels that are shown through t(labels[key]).
  const labelFiles = ['lib/format.ts', 'lib/labels.ts', 'lib/reports.ts', 'components/Layout.tsx', 'components/nav.ts', 'components/Notifications.tsx', 'pages/AccountPage.tsx', 'pages/DashboardPage.tsx', 'pages/OnboardingPage.tsx', 'pages/money/ExpensesPage.tsx', 'pages/money/StatementsPage.tsx', 'pages/purchasing/SupplierPage.tsx', 'pages/settings/SettingsPage.tsx', 'components/Statement.tsx', 'pages/sales/ShiftPage.tsx', 'pages/sales/DocumentsPage.tsx'];
  for (const { file, text } of sources.filter((s) => labelFiles.includes(s.file.replace(/\\/g, '/')))) {
    for (const m of text.matchAll(/^\s+[A-Z_]+: '([A-Z0-9][^']*)',?$/gm)) found.set(m[1], file);
    for (const m of text.matchAll(/\b(?:label|text|title): '([^']*)'/g)) found.set(m[1], file);
    for (const m of text.matchAll(/^\s+\['\w+', '([^']*)'\],$/gm)) found.set(m[1], file);
  }
  const reports = sources.find((s) => s.file.endsWith('reports.ts'))!.text;
  for (const m of reports.slice(reports.indexOf('reportColumns')).matchAll(/\w+: '([^']*)'/g)) found.set(m[1], 'lib/reports.ts');
  const audit = sources.find((s) => s.file.endsWith('AuditSection.tsx'))!.text;
  for (const m of audit.slice(0, audit.indexOf('];')).matchAll(/'([A-Z_]+)'/g)) found.set(m[1].charAt(0) + m[1].slice(1).toLowerCase().replace(/_/g, ' '), 'AuditSection.tsx');
  // Names that come from the server: accounts every business starts with, and suggested kinds of expense.
  const server = join(srcDir, '../../backend/src/main/java/com/bms');
  for (const m of readFileSync(join(server, 'accounting/SystemAccount.java'), 'utf8').matchAll(/\("\d+", "([^"]+)"/g)) found.set(m[1], 'SystemAccount.java');
  const categories = readFileSync(join(server, 'expense/ExpenseDtos.java'), 'utf8').match(/DEFAULT_CATEGORIES = List\.of\(([^)]*)\)/)![1];
  for (const m of categories.matchAll(/"([^"]+)"/g)) found.set(m[1], 'ExpenseDtos.java');
  found.set('Received from customers', 'StatementService.java').set('Paid to suppliers', 'StatementService.java').set('Profit to date', 'StatementsPage.tsx');
  const money = sources.find((s) => s.file.endsWith('money.ts'))!.text;
  for (const m of money.matchAll(/error = '([^']*)'/g)) found.set(m[1], 'lib/money.ts');
  return found;
}

test('every translated English text has a Swahili entry', () => {
  const missing = [...englishTexts()].filter(([k]) => !(k in sw)).map(([k, f]) => `${f}: ${k}`);
  assert.deepEqual(missing, []);
});

test('Swahili entries keep the same placeholders as the English text', () => {
  const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  const wrong = Object.entries(sw).filter(([en, s]) => names(en) !== names(s)).map(([en]) => en);
  assert.deepEqual(wrong, []);
});

test('no template literals are passed to t(), since they could not be looked up', () => {
  const bad = sources.filter((s) => /\btr?\(\s*`/.test(s.text)).map((s) => s.file);
  assert.deepEqual(bad, []);
});

test('translate looks up Swahili, fills placeholders and falls back to English', () => {
  assert.equal(translate('sw', 'Sign in'), 'Ingia');
  assert.equal(translate('en', 'Sign in'), 'Sign in');
  assert.equal(translate('sw', 'Served by {name}', { name: 'Amina' }), 'Umehudumiwa na Amina');
  assert.equal(translate('sw', 'A text nobody translated'), 'A text nobody translated');
  assert.equal(fill('{a} and {b}', { a: 1 }), '1 and {b}');
});

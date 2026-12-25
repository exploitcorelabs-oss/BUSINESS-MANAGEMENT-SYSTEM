// CSV in and out. Kept free of React so it can be tested on its own.

/** A value as a CSV cell. Text a spreadsheet would run as a formula is defused with a leading apostrophe. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function toCsv(rows: unknown[][]): string {
  // The byte-order mark makes Excel read accents correctly.
  return '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Reads comma, semicolon or tab separated text, including quoted cells with line breaks. Blank lines are left out. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\ufeff/, '');
  const firstLine = src.slice(0, src.search(/[\r\n]|$/));
  const count = (c: string) => firstLine.split(c).length;
  const sep = ['\t', ';', ','].reduce((best, c) => (count(c) > count(best) ? c : best), ',');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endRow = () => {
    row.push(cell.trim());
    if (row.some((c) => c !== '')) rows.push(row);
    row = [];
    cell = '';
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') (cell += '"'), i++;
      else quoted = false;
    } else if (c === '"' && cell.trim() === '') (quoted = true), (cell = '');
    else if (c === sep) (row.push(cell.trim()), (cell = ''));
    else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  endRow();
  return rows;
}

export interface ImportedProduct {
  name: string;
  barcode: string | null;
  sku: string | null;
  category: string | null;
  sellingPrice: string;
  costPrice: string | null;
  initialStock: number;
  lowStockThreshold: number;
  unit: string | null;
}

const headers: Record<keyof ImportedProduct, string[]> = {
  name: ['name', 'product', 'item', 'description', 'jina', 'bidhaa'],
  barcode: ['barcode', 'ean', 'upc', 'msimbo'],
  sku: ['sku', 'code', 'item code'],
  category: ['category', 'group', 'kundi', 'aina'],
  sellingPrice: ['price', 'selling price', 'sale price', 'bei'],
  costPrice: ['cost', 'cost price', 'buying price', 'gharama'],
  initialStock: ['stock', 'quantity', 'qty', 'in stock', 'stoo', 'idadi'],
  lowStockThreshold: ['alert', 'low stock', 'reorder level', 'minimum'],
  unit: ['unit', 'uom', 'kipimo'],
};

/** Turns a table with a header row into products, and says which rows cannot be used and why. */
export function readProducts(rows: string[][]): { products: ImportedProduct[]; problems: { row: number; problem: 'name' | 'price' | 'cost' | 'stock' }[]; missing: ('name' | 'price')[] } {
  const head = (rows[0] ?? []).map((h) => h.toLowerCase().replace(/[_*]/g, ' ').trim());
  const at = Object.fromEntries(Object.entries(headers).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))])) as Record<keyof ImportedProduct, number>;
  const missing: ('name' | 'price')[] = [];
  if (at.name < 0) missing.push('name');
  if (at.sellingPrice < 0) missing.push('price');
  const products: ImportedProduct[] = [];
  const problems: { row: number; problem: 'name' | 'price' | 'cost' | 'stock' }[] = [];
  if (missing.length > 0) return { products, problems, missing };
  rows.slice(1).forEach((r, i) => {
    const text = (k: keyof ImportedProduct) => (at[k] >= 0 ? (r[at[k]] ?? '').trim() : '');
    const amount = (k: keyof ImportedProduct) => text(k).replace(/[\s,]/g, '');
    const row = i + 2;
    if (!text('name')) return void problems.push({ row, problem: 'name' });
    if (!/^\d+(\.\d{1,2})?$/.test(amount('sellingPrice'))) return void problems.push({ row, problem: 'price' });
    if (amount('costPrice') && !/^\d+(\.\d{1,2})?$/.test(amount('costPrice'))) return void problems.push({ row, problem: 'cost' });
    if (!/^\d*$/.test(amount('initialStock')) || !/^\d*$/.test(amount('lowStockThreshold'))) return void problems.push({ row, problem: 'stock' });
    products.push({
      name: text('name'),
      barcode: text('barcode').replace(/\s/g, '') || null,
      sku: text('sku') || null,
      category: text('category') || null,
      sellingPrice: amount('sellingPrice'),
      costPrice: amount('costPrice') || null,
      initialStock: Number(amount('initialStock') || 0),
      lowStockThreshold: Number(amount('lowStockThreshold') || 0),
      unit: text('unit') || null,
    });
  });
  return { products, problems, missing };
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, parseCsv, readProducts, toCsv } from './csv.ts';

test('cells that a spreadsheet would run as a formula are defused', () => {
  assert.equal(csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
  assert.equal(csvCell('+254700'), "'+254700");
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvCell(-12.5), '-12.5');
  assert.equal(csvCell('-12.50'), '-12.50');
});

test('what is written can be read back', () => {
  const rows = [['Name', 'Note'], ['Milk, 1L', 'says "fresh"\nand cold']];
  assert.deepEqual(parseCsv(toCsv(rows)), rows);
});

test('semicolons and tabs work as separators and blank lines are skipped', () => {
  assert.deepEqual(parseCsv('a;b\n1;2\n\n'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv('a\tb\r\n1\t2,5'), [['a', 'b'], ['1', '2,5']]);
});

test('products are read by header name, and unusable rows are reported', () => {
  const r = readProducts(parseCsv('Name,Price,Cost,Stock,Barcode\nSoap,"1,250.50",900,12,6001\n,10,,,\nRice,abc,,,\nTea,50,,1.5,'));
  assert.deepEqual(r.products.map((p) => [p.name, p.sellingPrice, p.costPrice, p.initialStock, p.barcode]), [['Soap', '1250.50', '900', 12, '6001']]);
  assert.deepEqual(r.problems, [{ row: 3, problem: 'name' }, { row: 4, problem: 'price' }, { row: 5, problem: 'stock' }]);
  assert.deepEqual(readProducts([['Barcode', 'Price']]).missing, ['name']);
});

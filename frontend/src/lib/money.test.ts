import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cartTotals, inputAmount, lineTotals, paymentStatus, taxInGross, taxOnNet, toCents } from './money.ts';

test('toCents parses money safely', () => {
  assert.equal(toCents('2.5'), 250);
  assert.equal(toCents(0.1 + 0.2), 30);
  assert.equal(toCents('10'), 1000);
  assert.ok(Number.isNaN(toCents('abc')));
});

test('tax rounding matches the server (HALF_UP)', () => {
  assert.equal(taxOnNet(300, 10), 30);
  assert.equal(taxOnNet(105, 5), 5); // 5.25 -> 5
  assert.equal(taxOnNet(110, 5), 6); // 5.5 -> 6
  assert.equal(taxInGross(1160, 16), 160);
  assert.equal(taxInGross(100, 16), 14); // 13.79 -> 14
});

test('cart totals with exclusive and inclusive tax', () => {
  const lines = [
    { unitPrice: 1, quantity: 3, discount: 0, taxRate: 10 },
    { unitPrice: 2.5, quantity: 1, discount: 0, taxRate: 0 },
  ];
  assert.deepEqual(cartTotals(lines, false), { subtotalCents: 550, discountCents: 0, taxCents: 30, totalCents: 580 });
  assert.equal(cartTotals(lines, true).totalCents, 550);
  assert.equal(lineTotals({ unitPrice: 10, quantity: 1, discount: 2, taxRate: 0 }, false).totalCents, 800);
});

test('payment rules', () => {
  assert.equal(paymentStatus(580, [{ method: 'CASH', amountCents: 1000 }]).change, 420);
  assert.ok(paymentStatus(580, [{ method: 'CARD', amountCents: 200 }, { method: 'CASH', amountCents: 500 }]).ok);
  assert.ok(!paymentStatus(580, [{ method: 'CARD', amountCents: 600 }]).ok);
  assert.ok(!paymentStatus(580, [{ method: 'CASH', amountCents: 500 }]).ok);
  assert.equal(paymentStatus(580, [{ method: 'CASH', amountCents: 500 }]).remaining, 80);
});

test('amounts go into inputs without empty cents', () => {
  assert.equal(inputAmount(12500), '12500');
  assert.equal(inputAmount(100), '100');
  assert.equal(inputAmount(0), '0');
  assert.equal(inputAmount(12500.5), '12500.50');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRepeatGuard } from './barcodeScanner.ts';

test('accepts a new code and ignores it while it stays in view', () => {
  let t = 0;
  const accept = createRepeatGuard(1500, () => t);
  assert.equal(accept('123'), true);
  t = 500;
  assert.equal(accept('123'), false);
  t = 1800; // still being seen every frame: the timer keeps refreshing
  assert.equal(accept('123'), false);
});

test('accepts the same code again once it has left the view for the cooldown', () => {
  let t = 0;
  const accept = createRepeatGuard(1500, () => t);
  assert.equal(accept('123'), true);
  t = 1600;
  assert.equal(accept('123'), true);
});

test('accepts a different code at once, then the first again', () => {
  let t = 0;
  const accept = createRepeatGuard(1500, () => t);
  assert.equal(accept('A'), true);
  t = 100;
  assert.equal(accept('B'), true);
  t = 200;
  assert.equal(accept('A'), true);
});

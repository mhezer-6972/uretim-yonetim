import assert from 'node:assert/strict';
import test from 'node:test';
import { code128Svg } from '../src/lib/barcode.ts';

test('Code 128 preserves the case of the stored barcode value', () => {
  assert.notEqual(code128Svg('abc-123'), code128Svg('ABC-123'));
});

test('Code 128 rejects values outside printable ASCII', () => {
  assert.throws(() => code128Svg('stok-ı'));
});
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cartonFillInputError, cartonPlanCount, cartonPlanInputError } from '../src/pages/work-order-carton-planning.ts';

test('a 10,000-unit batch can be planned as four 2,500-unit cartons', () => {
  assert.equal(cartonPlanCount(10_000, 2_500), 4);
  assert.equal(cartonPlanCount(10_000, 1_000), 10);
  assert.equal(cartonPlanInputError(10_000, 10_000, 2_500, 10_000), null);
});

test('a final partial carton is included in the carton count', () => {
  assert.equal(cartonPlanCount(10_001, 2_500), 5);
});

test('a work order without a standard carton capacity can use a custom amount per carton', () => {
  assert.equal(cartonPlanCount(10_000, 3_000), 4);
  assert.equal(cartonPlanInputError(6_000, 10_000, 3_000, null), null);
  assert.equal(cartonPlanInputError(4_000, 4_000, 4_000, null), null);
  assert.equal(cartonFillInputError(3_000, null), null);
});

test('the total packed amount cannot exceed the remaining work-order quantity', () => {
  assert.equal(
    cartonPlanInputError(10_000, 2_500, 2_500, 10_000),
    'Paketlenecek miktar kalan 2.500 adedi aşamaz.',
  );
});

test('the selected amount per carton cannot exceed the stock-card capacity', () => {
  assert.equal(
    cartonPlanInputError(10_000, 10_000, 10_001, 10_000),
    'Koli başına miktar stok kartı kapasitesi olan 10.000 adedi aşamaz.',
  );
});
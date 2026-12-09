import assert from 'node:assert/strict';
import test from 'node:test';

import { criteriaForQualityOperation } from '../src/lib/quality-operation-criteria.js';

test('filters process-specific quality criteria for the selected work-order operation', () => {
  const criteria = [
    { name: 'Montaj ölçüsü', processName: 'Montaj', processNumber: '1' },
    { name: 'Paket etiketi', processName: 'Paketleme', processNumber: '03' },
    { name: 'Genel görsel kontrol', processName: null, processNumber: null },
  ];

  assert.deepEqual(
    criteriaForQualityOperation(criteria, { name: 'Montaj', sequence: 0 }),
    [criteria[0], criteria[2]],
  );
  assert.deepEqual(
    criteriaForQualityOperation(criteria, { name: 'Paketleme', sequence: 2 }),
    [criteria[1], criteria[2]],
  );
});

test('keeps all criteria when no operation-specific metadata is present', () => {
  const criteria = [
    { name: 'Ölçü kontrolü', processName: null, processNumber: null },
    { name: 'Görsel kontrol', processName: null, processNumber: null },
  ];

  assert.deepEqual(
    criteriaForQualityOperation(criteria, { name: 'Montaj', sequence: 0 }),
    criteria,
  );
});

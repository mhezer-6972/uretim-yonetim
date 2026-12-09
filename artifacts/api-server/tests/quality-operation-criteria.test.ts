import assert from "node:assert/strict";
import test from "node:test";

import { criteriaForCheckpointOperation } from "../src/lib/qualityCheckpointPolicy.js";

test("checkpoint inspection criteria are scoped to the selected operation", () => {
  const criteria = [
    { name: "Montaj ölçüsü", processName: "Montaj", processNumber: "1" },
    { name: "Paket etiketi", processName: "Paketleme", processNumber: "03" },
    { name: "Genel görsel kontrol", processName: null, processNumber: null },
  ];

  assert.deepEqual(
    criteriaForCheckpointOperation(criteria, { name: "Montaj", sequence: 0 }),
    [criteria[0], criteria[2]],
  );
  assert.deepEqual(
    criteriaForCheckpointOperation(criteria, { name: "Paketleme", sequence: 2 }),
    [criteria[1], criteria[2]],
  );
});

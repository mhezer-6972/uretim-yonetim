import assert from "node:assert/strict";
import test from "node:test";
import {
  canScheduleProcessCheckpointAtOperation,
  checkpointsBlockingOperationTransition,
  checkpointsBlockingWorkOrderCompletion,
} from "../src/lib/qualityCheckpointPolicy.js";

const operations = [
  { id: "op-1", sequence: 1 },
  { id: "op-2", sequence: 2 },
  { id: "op-3", sequence: 3 },
];
const checkpoints = [
  { id: "sample", kind: "first_sample" as const, operationId: "op-1" },
  { id: "after-op-1", kind: "process" as const, operationId: "op-1" },
  { id: "after-op-2", kind: "process" as const, operationId: "op-2" },
  { id: "final", kind: "final" as const, operationId: null },
];

test("first sample must pass before the first operation starts", () => {
  assert.deepEqual(
    checkpointsBlockingOperationTransition(checkpoints, operations, "op-1", "in_progress").map((item) => item.id),
    ["sample"],
  );
});

test("an operation's process checkpoint gates the next operation, not its own start", () => {
  assert.deepEqual(
    checkpointsBlockingOperationTransition(checkpoints, operations, "op-1", "in_progress").map((item) => item.id),
    ["sample"],
  );
  assert.deepEqual(
    checkpointsBlockingOperationTransition(checkpoints, operations, "op-2", "in_progress").map((item) => item.id),
    ["after-op-1"],
  );
});

test("skipping an operation cannot bypass its own process check", () => {
  assert.deepEqual(
    checkpointsBlockingOperationTransition(checkpoints, operations, "op-2", "skipped").map((item) => item.id),
    ["after-op-1", "after-op-2"],
  );
});

test("work-order completion requires all production checkpoints but not the final check", () => {
  assert.deepEqual(
    checkpointsBlockingWorkOrderCompletion(checkpoints).map((item) => item.id),
    ["sample", "after-op-1", "after-op-2"],
  );
});

test("a process checkpoint may be added to an in-progress or completed operation before later operations advance", () => {
  assert.equal(canScheduleProcessCheckpointAtOperation([
    { id: "op-1", sequence: 1, status: "completed" },
    { id: "op-2", sequence: 2, status: "pending" },
    { id: "op-3", sequence: 3, status: "pending" },
  ], "op-1"), true);
  assert.equal(canScheduleProcessCheckpointAtOperation([
    { id: "op-1", sequence: 1, status: "in_progress" },
    { id: "op-2", sequence: 2, status: "pending" },
  ], "op-1"), true);
});

test("a process checkpoint cannot be attached retroactively after a later operation has advanced", () => {
  assert.equal(canScheduleProcessCheckpointAtOperation([
    { id: "op-1", sequence: 1, status: "completed" },
    { id: "op-2", sequence: 2, status: "in_progress" },
  ], "op-1"), false);
  assert.equal(canScheduleProcessCheckpointAtOperation([
    { id: "op-1", sequence: 1, status: "skipped" },
    { id: "op-2", sequence: 2, status: "pending" },
  ], "op-1"), false);
});

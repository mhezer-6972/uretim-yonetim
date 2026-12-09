import assert from "node:assert/strict";
import test from "node:test";
import { shouldRetryOrganizationContext } from "../src/lib/organization-context-recovery";

test("organization context retries transient authentication and server errors twice", () => {
  for (const status of [401, 408, 429, 500, 503]) {
    assert.equal(shouldRetryOrganizationContext(0, { status }), true);
    assert.equal(shouldRetryOrganizationContext(1, { status }), true);
    assert.equal(shouldRetryOrganizationContext(2, { status }), false);
  }
});

test("organization context does not retry authorization or client errors", () => {
  for (const status of [400, 403, 404]) {
    assert.equal(shouldRetryOrganizationContext(0, { status }), false);
  }
  assert.equal(shouldRetryOrganizationContext(0, new Error("network error")), false);
  assert.equal(shouldRetryOrganizationContext(0, new TypeError("Failed to fetch")), true);
});

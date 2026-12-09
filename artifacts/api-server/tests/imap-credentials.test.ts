import assert from "node:assert/strict";
import { test } from "node:test";
import {
  decryptImapPassword,
  encryptImapPassword,
} from "../src/lib/imap-credentials";

test("IMAP mailbox password is encrypted and can be decrypted with the same session secret", () => {
  const originalSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "unit-test-only-session-secret";
  try {
    const password = "mailbox-password-for-test";
    const ciphertext = encryptImapPassword(password);
    assert.notEqual(ciphertext, password);
    assert.equal(ciphertext.includes(password), false);
    assert.equal(decryptImapPassword(ciphertext), password);
  } finally {
    if (originalSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = originalSecret;
  }
});

test("IMAP mailbox password cannot be decrypted after the session secret changes", () => {
  const originalSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "unit-test-original-secret";
  try {
    const ciphertext = encryptImapPassword("another-test-password");
    process.env.SESSION_SECRET = "unit-test-different-secret";
    assert.throws(() => decryptImapPassword(ciphertext));
  } finally {
    if (originalSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = originalSecret;
  }
});

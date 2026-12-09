import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildClerkSignUpMetadataFallbackParams,
  buildClerkSignUpParams,
  getClerkUserNameParts,
  isUnsupportedClerkNameParameterError,
  updateClerkUserName,
} from '../src/lib/clerk-user.ts';

test('sign-up keeps names as standard Clerk profile fields when supported', () => {
  const params = buildClerkSignUpParams({
    firstName: 'Ada',
    lastName: 'Lovelace',
    emailAddress: 'ada@example.test',
    password: 'example-password',
  });

  assert.deepEqual(params, {
    firstName: 'Ada',
    lastName: 'Lovelace',
    emailAddress: 'ada@example.test',
    password: 'example-password',
  });
});

test('unsupported Clerk name fields fall back to metadata without resending profile parameters', () => {
  const params = buildClerkSignUpMetadataFallbackParams({
    firstName: 'Ada',
    lastName: 'Lovelace',
    emailAddress: 'ada@example.test',
    password: 'example-password',
  });
  assert.deepEqual(params, {
    emailAddress: 'ada@example.test',
    password: 'example-password',
    unsafeMetadata: { firstName: 'Ada', lastName: 'Lovelace' },
  });
  assert.equal('firstName' in params, false);
  assert.equal('lastName' in params, false);
});

test('only retries Clerk errors that reject a name parameter', () => {
  assert.equal(isUnsupportedClerkNameParameterError(new Error('last_name is not a valid parameter for this request')), true);
  assert.equal(isUnsupportedClerkNameParameterError({
    errors: [{ longMessage: 'first_name is not a valid parameter for this request' }],
  }), true);
  assert.equal(isUnsupportedClerkNameParameterError(new Error('Email address is already taken')), false);
});

test('user name display falls back to sign-up metadata when Clerk profile names are absent', () => {
  assert.deepEqual(
    getClerkUserNameParts({ unsafeMetadata: { firstName: 'Ada', lastName: 'Lovelace' } }),
    { firstName: 'Ada', lastName: 'Lovelace', fullName: 'Ada Lovelace' },
  );
});

test('profile name edits trim values and preserve other metadata', async () => {
  const calls: unknown[] = [];
  await updateClerkUserName({
    unsafeMetadata: { other: 'keep' },
    update: async (params) => { calls.push(params); },
  }, ' Ada ', ' Lovelace ');
  assert.deepEqual(calls, [{
    firstName: 'Ada', lastName: 'Lovelace',
    unsafeMetadata: { other: 'keep', firstName: 'Ada', lastName: 'Lovelace' },
  }]);
});

test('profile name edits retry only with metadata when native names are unsupported', async () => {
  const calls: unknown[] = [];
  const result = await updateClerkUserName({
    unsafeMetadata: { firstName: 'Old', preference: true },
    update: async (params) => {
      calls.push(params);
      if ('firstName' in params) throw new Error('first_name is not a valid parameter for this request');
      return { unsafeMetadata: params.unsafeMetadata };
    },
  }, 'Ada', 'Lovelace');
  const expectedMetadata = { firstName: 'Ada', lastName: 'Lovelace', preference: true };
  assert.deepEqual(calls[1], { unsafeMetadata: expectedMetadata });
  assert.deepEqual(getClerkUserNameParts(result as { unsafeMetadata: unknown }), {
    firstName: 'Ada', lastName: 'Lovelace', fullName: 'Ada Lovelace',
  });
});

test('profile errors do not get swallowed or retried as metadata updates', async () => {
  let calls = 0;
  const failure = new Error('Network error');
  await assert.rejects(updateClerkUserName({
    unsafeMetadata: {},
    update: async () => { calls++; throw failure; },
  }, 'Ada', 'Lovelace'), (reason) => reason === failure);
  assert.equal(calls, 1);
});

test('blank profile names never send an update', async () => {
  let calls = 0;
  await assert.rejects(updateClerkUserName({
    unsafeMetadata: {},
    update: async () => { calls++; },
  }, ' ', 'Lovelace'), /boş olamaz/);
  assert.equal(calls, 0);
});
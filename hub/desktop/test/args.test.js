import test from 'node:test';
import assert from 'node:assert/strict';
import { QUIT_EXISTING_FLAG, requestsQuitExisting } from '../src/args.js';

test('requestsQuitExisting recognizes the installer quit flag', () => {
  assert.equal(QUIT_EXISTING_FLAG, '--quit-existing');
  assert.equal(requestsQuitExisting(['C:\\Program Files\\Nerdvark Hub\\Nerdvark Hub.exe', '--quit-existing']), true);
  assert.equal(requestsQuitExisting(['Nerdvark Hub.exe', '--hidden', '--quit-existing']), true);
  assert.equal(requestsQuitExisting(['Nerdvark Hub.exe', '--hidden']), false);
  assert.equal(requestsQuitExisting(['Nerdvark Hub.exe', '--quit-existing-please']), false);
  assert.equal(requestsQuitExisting([]), false);
  assert.equal(requestsQuitExisting(undefined), false);
});

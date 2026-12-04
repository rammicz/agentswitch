import test from 'node:test';
import assert from 'node:assert/strict';
import { npmDistTag } from '../scripts/release-tags.mjs';

test('npm publish tag keeps a plain install on the newest release a single publish can set', () => {
  assert.equal(npmDistTag('0.1.0-dev.12', undefined), 'latest');
  assert.equal(npmDistTag('0.1.0-dev.12', '0.1.0-dev.11'), 'latest');
  assert.equal(npmDistTag('0.2.0-dev.1', '0.1.0'), 'next');
  assert.equal(npmDistTag('0.1.0', '0.1.0-dev.12'), 'latest');
  assert.equal(npmDistTag('0.2.0', '0.1.0'), 'latest');
});

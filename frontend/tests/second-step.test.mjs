import test from 'node:test';
import assert from 'node:assert/strict';
import {assuranceLevelOf, isSecondStepPending} from '../src/second-step.ts';

const tokenWith = (claims) => `cabecera.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.firma`;
const verified = [{factor_type: 'totp', status: 'verified'}];
const session = (claims, factors) => ({access_token: tokenWith(claims), user: {factors}});

test('lee el nivel de garantía y tolera tokens ilegibles', () => {
  assert.equal(assuranceLevelOf(tokenWith({aal: 'aal2'})), 'aal2');
  assert.equal(assuranceLevelOf(tokenWith({})), null);
  assert.equal(assuranceLevelOf('token-de-prueba'), null);
});

test('solo está pendiente el segundo paso con factor verificado y sin aal2', () => {
  assert.equal(isSecondStepPending(null), false);
  assert.equal(isSecondStepPending(session({aal: 'aal1'}, undefined)), false);
  assert.equal(isSecondStepPending(session({aal: 'aal1'}, [{factor_type: 'totp', status: 'unverified'}])), false);
  assert.equal(isSecondStepPending(session({aal: 'aal1'}, verified)), true);
  assert.equal(isSecondStepPending(session({aal: 'aal2'}, verified)), false);
});

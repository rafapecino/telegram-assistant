import test from 'node:test';
import assert from 'node:assert/strict';
import {energyDrinkCans} from '../src/spending.ts';

test('un apunte a mano con xN cuenta N latas aunque el importe no sea N × 1,20 €', () => {
  assert.equal(energyDrinkCans({description: 'ENERGÉTICA x5 (apuntado a mano)', amount: 77}), 5);
  assert.equal(energyDrinkCans({description: 'ENERGÉTICA x1 (apuntado a mano)', amount: 1.2}), 1);
});

test('sin cantidad, una o dos latas por el importe, y nunca un Bizum', () => {
  assert.equal(energyDrinkCans({description: 'PAGO MOVIL EN ALIMENTACION SOL', amount: 2.4}), 2);
  assert.equal(energyDrinkCans({description: 'PAGO MOVIL EN ALIMENTACION SOL', amount: 3.6}), 0);
  assert.equal(energyDrinkCans({description: 'BIZUM A FAVOR DE ANA GARCIA', amount: 1.2}), 0);
});

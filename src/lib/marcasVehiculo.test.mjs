import assert from 'node:assert/strict';
import { opcionesDeMarca } from './marcasVehiculo.ts';

const r = opcionesDeMarca(['BMW', 'CHIREY', 'GENERAL MOTORS', 'FORD']);
assert.deepEqual(r.map(o => o.etiqueta), ['BMW', 'CHEVROLET (General Motors)', 'CHIREY', 'FORD']);
assert.equal(r[1].valor, 'GENERAL MOTORS');
console.log('ok');

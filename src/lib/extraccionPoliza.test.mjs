import assert from 'node:assert/strict';
import test from 'node:test';
import { sinLecturaAutomatica } from './extraccionPoliza.ts';

test('ok:true con estado error no es un éxito (respuesta real del caso TK096D2)', () => {
  assert.equal(sinLecturaAutomatica({ ok: true, estado: 'error' }), true);
});

test('extracción correcta, fallo del servidor y vacío no entran', () => {
  assert.equal(sinLecturaAutomatica({ ok: true, estado: 'ok' }), false);
  assert.equal(sinLecturaAutomatica({ ok: false }), false);
  assert.equal(sinLecturaAutomatica(null), false);
});

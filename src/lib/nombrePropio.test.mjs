import assert from 'node:assert/strict';
import test from 'node:test';
import { nombrePropio } from './nombrePropio.ts';

test('pasa un nombre en mayúsculas a Formato Propio', () => {
  assert.equal(nombrePropio('JUAN PÉREZ'), 'Juan Pérez');
});

test('respeta las partículas del español salvo al inicio', () => {
  assert.equal(nombrePropio('MARÍA DE LA CRUZ'), 'María de la Cruz');
  assert.equal(nombrePropio('DE LA CRUZ MARÍA'), 'De la Cruz María');
});

test('colapsa espacios de sobra y recorta', () => {
  assert.equal(nombrePropio('  juan   pérez  '), 'Juan Pérez');
});

test('capitaliza tras guion y apóstrofo', () => {
  assert.equal(nombrePropio('maría-josé'), 'María-José');
  assert.equal(nombrePropio("o'brien"), "O'Brien");
});

test('conserva acentos y mayúsculas ya correctas', () => {
  assert.equal(nombrePropio('José Ramírez'), 'José Ramírez');
});

test('valores vacíos o nulos devuelven cadena vacía', () => {
  assert.equal(nombrePropio(''), '');
  assert.equal(nombrePropio('   '), '');
  assert.equal(nombrePropio(null), '');
  assert.equal(nombrePropio(undefined), '');
});

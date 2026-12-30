import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esModerador, ponentesDe, principalesDe } from './aulaEscenario.ts';

const p = (id, extra = {}) => ({ session_id: id, user_id: id, user_name: id, ...extra });
const cam = { tracks: { video: { state: 'playable' } } };

test('reconoce moderadores: owner y coanfitrión', () => {
  assert.equal(esModerador(p('a', { owner: true })), true);
  assert.equal(esModerador(p('b', { permissions: { canAdmin: new Set(['participants']) } })), true);
  assert.equal(esModerador(p('c', { permissions: { canAdmin: new Set() } })), false);
});

test('ponentes: registrados, por nombre y externos', () => {
  const gente = [
    p('host'),
    p('x', { user_name: 'CHRISTOFER CRUZ CHOUSAL' }),
    p('ext', { permissions: { canSend: new Set(['audio', 'video', 'screenVideo']) } }),
    p('oyente', { permissions: { canSend: new Set(['audio', 'video']) } }),
  ];
  assert.deepEqual(ponentesDe(gente, ['host'], 'Christofer Cruz-Chousal'), ['host', 'x', 'ext']);
  assert.deepEqual(ponentesDe(gente, [], ''), ['ext']);
});

test('lo fijado manda; los que se fueron no cuentan', () => {
  const gente = [p('a', cam), p('b', cam)];
  assert.deepEqual(principalesDe(gente, ['b', 'ido'], ['a']), ['b']);
});

test('varios ponentes, máximo cuatro, con cámara primero', () => {
  const gente = ['a', 'b', 'c', 'd', 'e'].map((i) => p(i, cam)).concat(p('sin'));
  assert.equal(principalesDe(gente, [], ['a', 'b', 'c', 'd', 'e', 'sin']).length, 4);
  assert.deepEqual(principalesDe(gente, [], ['sin', 'a']), ['a']);
});

test('sin ponentes cae en moderador y luego en cualquiera', () => {
  assert.deepEqual(principalesDe([p('a'), p('m', { owner: true })], [], []), ['m']);
  assert.deepEqual(principalesDe([p('a')], [], []), ['a']);
  assert.deepEqual(principalesDe([], [], []), []);
});

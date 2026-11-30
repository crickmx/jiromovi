// Prueba del reenganche al arranque: qué sesiones hay que reconectar.
// Corre con: node --test --test-force-exit whatsapp-server/src/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
process.env.SUPABASE_URL = 'https://ejemplo.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'llave-de-prueba';
const { SupabaseSync } = require('./supabaseSync.js');

function conLista(data, error = null) {
  const sm = new SupabaseSync();
  sm.supabase = { storage: { from: () => ({ list: async () => ({ data, error }) }) } };
  return sm;
}

test('lista los usuarios con credenciales respaldadas', async () => {
  const sm = conLista([
    { name: 'user-uno', metadata: null },
    { name: 'user-dos', metadata: null },
    { name: 'user-tres/creds.json', metadata: { size: 900 } },
  ]);
  const ids = await sm.sesionesRespaldadas();
  assert.deepEqual(ids.sort(), ['user-dos', 'user-tres', 'user-uno']);
});

test('sin respaldos no hay nada que reenganchar', async () => {
  assert.deepEqual(await conLista([]).sesionesRespaldadas(), []);
});

test('un error del bucket no revienta el arranque', async () => {
  assert.deepEqual(await conLista(null, { message: 'boom' }).sesionesRespaldadas(), []);
});

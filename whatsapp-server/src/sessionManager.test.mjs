// Prueba de la reconexión de WhatsApp personal.
//
// El bug (25-nov-2026 → 30-nov-2026): el socket se caía con 408 cada ~2.5 min,
// `connect()` veía la bandera 'connected' + un `sock` puesto y contestaba
// `already_connected`, así que la sesión quedaba zombi: WhatsApp mudo cinco días
// y la pantalla diciendo "conectado" (el cron tampoco la veía: filtra por
// 'disconnected'/'error').
//
// Corre con:  node --test whatsapp-server/src/  (o `npm test`)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const require = createRequire(import.meta.url);
const baileys = require('@whiskeysockets/baileys');
const { SessionManager } = require('./sessionManager.js');

const UID = 'user-de-prueba';

function syncFalso() {
  const escritos = [];
  return {
    escritos,
    ultimo: () => escritos[escritos.length - 1],
    estados: () => escritos.filter((e) => e.tipo === 'status').map((e) => e.status),
    async updateSessionStatus(_uid, status) { escritos.push({ tipo: 'status', status }); },
    async logAudit(_uid, action, details) { escritos.push({ tipo: 'audit', action, details }); },
    async restaurarCredenciales() {},
    async respaldarCredenciales() {},
    async borrarCredenciales() {},
  };
}

// Aísla el directorio de sesiones de cada prueba.
function managerNuevo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-test-'));
  process.chdir(dir);
  baileys.__reset();
  return { sm: new SessionManager(), sync: syncFalso() };
}

test('una caída deja la sesión en disconnected, no zombi en connected', async () => {
  const { sm, sync } = managerNuevo();
  await sm.connect(UID, sync);
  const sock = baileys.__ultimo();
  await sock.ev.emit('connection.update', { connection: 'open' });
  assert.equal(sm.getSession(UID).status, 'connected');

  await sock.ev.emit('connection.update', {
    connection: 'close',
    lastDisconnect: { error: { output: { statusCode: 408 } } },
  });

  const s = sm.getSession(UID);
  assert.equal(s.status, 'disconnected', 'debe soltar la bandera al caerse');
  assert.equal(s.sock, null, 'debe soltar el socket muerto');
  assert.equal(sync.estados().includes('disconnected'), true, 'la base debe decir disconnected');
  assert.ok(s.reconnectTimer, 'debe agendar el reintento');
  clearTimeout(s.reconnectTimer);
});

test('connect() reconstruye el socket cuando el WebSocket está cerrado', async () => {
  const { sm, sync } = managerNuevo();
  await sm.connect(UID, sync);
  const primero = baileys.__ultimo();
  await primero.ev.emit('connection.update', { connection: 'open' });

  // El socket se murió sin avisar (nadie emitió 'close').
  primero.ws.readyState = 3;

  const r = await sm.connect(UID, sync);
  assert.notEqual(r.status, 'already_connected', 'no debe creer la bandera con el socket cerrado');
  const segundo = baileys.__ultimo();
  assert.notEqual(segundo, primero, 'debe abrir un socket nuevo');
});

test('el vigilante reengancha un connected sin socket', async () => {
  const { sm, sync } = managerNuevo();
  await sm.connect(UID, sync);
  const sock = baileys.__ultimo();
  await sock.ev.emit('connection.update', { connection: 'open' });
  sock.ws.readyState = 3; // muerto pero la bandera sigue en connected

  await sm.vigilarSesiones(sync);

  assert.equal(sync.escritos.some((e) => e.action === 'vigilante_reconecta'), true);
  assert.notEqual(baileys.__ultimo(), sock, 'debe haber levantado un socket nuevo');
});

test('una sesión sana no se toca', async () => {
  const { sm, sync } = managerNuevo();
  await sm.connect(UID, sync);
  const sock = baileys.__ultimo();
  await sock.ev.emit('connection.update', { connection: 'open' });

  const r = await sm.connect(UID, sync);
  assert.equal(r.status, 'already_connected');
  assert.equal(baileys.__ultimo(), sock, 'no debe abrir un segundo socket con uno vivo');
});

test('loggedOut borra credenciales y no reintenta', async () => {
  const { sm, sync } = managerNuevo();
  await sm.connect(UID, sync);
  const sock = baileys.__ultimo();
  await sock.ev.emit('connection.update', { connection: 'open' });

  await sock.ev.emit('connection.update', {
    connection: 'close',
    lastDisconnect: { error: { output: { statusCode: 401 } } },
  });

  const s = sm.getSession(UID);
  assert.equal(s.status, 'disconnected');
  assert.equal(s.reconnectTimer, undefined, 'desvinculado no se reintenta');
});

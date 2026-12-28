import assert from 'node:assert/strict';
import { motivoFalloDiagnostico as m } from './diagnosticoBug.ts';

assert.equal(await m(async () => ({ error: null })), null);
assert.equal(await m(async () => ({ error: { message: 'non-2xx', context: new Response('{"error":"sin créditos"}', { status: 502 }) } })), 'sin créditos');
assert.equal(await m(async () => ({ error: { message: 'non-2xx', context: new Response('<html>', { status: 500 }) } })), 'non-2xx');
assert.equal(await m(async () => { throw new Error('Failed to fetch'); }), 'Failed to fetch');
console.log('ok');

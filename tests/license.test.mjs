/**
 * Doodle World v1.2 — clients, plans, subscriptions, demo limits.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import {
  resolveClientId, parseDay, validateClient, evaluateLicense, trustedNow, demoAllows,
  passwordHash, checkCredentials, sessionToken,
} from '../app/src/core/license.js';
import { applyClientWorlds } from '../app/src/core/config.js';

const appRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'app');

const std = (over = {}) => ({
  id: 'bloom-cafe', plan: 'standard',
  subscription: { start: '2026-12-01', end: '2027-11-30' },
  auth: { username: 'bloom', passwordSha256: createHash('sha256').update('bloom-cafe:secret-pass').digest('hex') },
  ...over,
});

test('client id: URL wins, then remembered, then the demo; bad ids are ignored', () => {
  assert.deepEqual(resolveClientId('?client=bloom-cafe', 'other'), { id: 'bloom-cafe', fromUrl: true });
  assert.deepEqual(resolveClientId('', 'other-client'), { id: 'other-client', fromUrl: false });
  assert.deepEqual(resolveClientId('', null), { id: 'demo', fromUrl: false });
  assert.equal(resolveClientId('?client=../secret', null).id, 'demo');
  assert.equal(resolveClientId('?client=_template-standard', null).id, 'demo', 'templates can never be opened');
});

test('dates: whole days, invalid dates rejected', () => {
  assert.ok(Number.isFinite(parseDay('2027-11-30')));
  assert.ok(Number.isNaN(parseDay('2027-02-30')));
  assert.ok(Number.isNaN(parseDay('30/11/2027')));
  assert.ok(parseDay('2027-11-30', true) - parseDay('2027-11-30') > 86_000_000);
});

test('standard plan: valid inside the period, expired after the last day, not started before', () => {
  const c = validateClient(std(), 'bloom-cafe');
  assert.equal(evaluateLicense(c, new Date(2027, 5, 1).getTime()).status, 'ok');
  assert.equal(evaluateLicense(c, new Date(2027, 10, 30, 23, 0).getTime()).status, 'ok', 'last day still valid');
  assert.equal(evaluateLicense(c, new Date(2027, 11, 1, 0, 1).getTime()).status, 'expired');
  assert.equal(evaluateLicense(c, new Date(2026, 10, 30).getTime()).status, 'not-started');
  assert.equal(evaluateLicense(validateClient(std({ active: false })), new Date(2027, 5, 1).getTime()).status, 'suspended');
  assert.equal(evaluateLicense(c, new Date(2027, 10, 20).getTime()).daysLeft, 11);
});

test('validation: private-world needs exactly one world; paid plans need login + dates', () => {
  assert.throws(() => validateClient(std({ plan: 'private-world', worlds: ['a', 'b'] })), /exactly ONE world/);
  assert.ok(validateClient(std({ plan: 'private-world', worlds: ['bloom-garden'] })));
  assert.throws(() => validateClient(std({ auth: { username: 'x' } })), /passwordSha256/);
  assert.throws(() => validateClient(std({ subscription: { start: '2027-01-01', end: '2026-01-01' } })), /after/);
  assert.throws(() => validateClient(std(), 'another-folder'), /does not match/);
  assert.equal(validateClient(std()).maxCharacters, 30, 'capacity stays locked at 30');
});

test('demo plan: defaults 5 minutes / 2 drawings, limit enforced', () => {
  const d = validateClient({ id: 'demo', plan: 'demo' });
  assert.equal(d.demo.sessionMinutes, 5);
  assert.equal(d.demo.maxDrawingsPerWorld, 2);
  assert.equal(evaluateLicense(d, Date.now()).ok, true);
  assert.equal(demoAllows(0, 2), true);
  assert.equal(demoAllows(1, 2), true);
  assert.equal(demoAllows(2, 2), false);
});

test('clock: turning the PC clock back does not revive an expired subscription', () => {
  assert.equal(trustedNow({ serverMs: 5000, localMs: 1000, lastSeenMs: 0 }), 5000);
  assert.equal(trustedNow({ serverMs: NaN, localMs: 1000, lastSeenMs: 9000 }), 9000);
});

test('login: hashed password, case-insensitive username, token changes with the password', async () => {
  const c = validateClient(std());
  assert.equal(await passwordHash('bloom-cafe', 'secret-pass'), c.auth.passwordSha256);
  assert.equal(await checkCredentials(c, 'BLOOM', 'secret-pass'), true);
  assert.equal(await checkCredentials(c, 'bloom', 'wrong'), false);
  const other = validateClient(std({ auth: { username: 'bloom', passwordSha256: createHash('sha256').update('bloom-cafe:new-pass').digest('hex') } }));
  assert.notEqual(await sessionToken(c), await sessionToken(other));
});

test('plan worlds: private-world shows only its world, default falls back inside the list', () => {
  const exp = { enabledWorlds: ['magical-garden', 'outer-space'], defaultWorld: 'magical-garden' };
  const out = applyClientWorlds(exp, { worlds: ['bloom-garden'], defaultWorld: null });
  assert.deepEqual(out.enabledWorlds, ['bloom-garden']);
  assert.equal(out.defaultWorld, 'bloom-garden');
});

test('every client file in app/clients is valid and the demo is configured', () => {
  const worlds = JSON.parse(readFileSync(join(appRoot, 'worlds/index.json'), 'utf8')).worlds;
  for (const id of readdirSync(join(appRoot, 'clients'))) {
    if (id.startsWith('_')) continue;
    const file = join(appRoot, 'clients', id, 'client.json');
    if (!existsSync(file)) continue;
    const c = validateClient(JSON.parse(readFileSync(file, 'utf8')), id);
    for (const w of c.worlds || []) assert.ok(worlds.includes(w), `${id}: unknown world ${w}`);
  }
  const demo = validateClient(JSON.parse(readFileSync(join(appRoot, 'clients/demo/client.json'), 'utf8')), 'demo');
  assert.equal(demo.plan, 'demo');
});

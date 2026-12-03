#!/usr/bin/env node
/**
 * Validate every app/clients/<id>/client.json and print a subscription overview (v1.2).
 *   npm run check-clients
 * Exit code 1 when a client file is invalid (also run by the deploy workflow).
 */

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateClient, evaluateLicense } from '../app/src/core/license.js';

const app = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'app');
const worlds = JSON.parse(readFileSync(join(app, 'worlds/index.json'), 'utf8')).worlds;
const now = Date.now();
let errors = 0;
const privateOwners = new Map(); // world → client
const rows = [];
const clients = [];

for (const id of readdirSync(join(app, 'clients')).sort()) {
  if (id.startsWith('_')) continue; // templates
  const file = join(app, 'clients', id, 'client.json');
  if (!existsSync(file)) continue;
  try {
    const c = validateClient(JSON.parse(readFileSync(file, 'utf8')), id);
    for (const w of c.worlds || []) if (!worlds.includes(w)) throw new Error(`world "${w}" is not in app/worlds/index.json`);
    if (c.plan === 'private-world') {
      const w = c.worlds[0];
      if (privateOwners.has(w)) throw new Error(`world "${w}" is already the private world of "${privateOwners.get(w)}"`);
      privateOwners.set(w, id);
    }
    clients.push(c);
    const lic = evaluateLicense(c, now);
    rows.push([id, c.plan, c.subscription ? `${c.subscription.start} → ${c.subscription.end}` : '—', lic.status, lic.daysLeft ?? '—']);
  } catch (err) {
    errors++;
    rows.push([id, '✗ INVALID', String(err.message), '', '']);
  }
}

// A private world must not be visible to anybody else.
for (const c of clients) {
  for (const w of c.worlds || []) {
    const owner = privateOwners.get(w);
    if (owner && owner !== c.id) { errors++; rows.push([c.id, '✗ LEAK', `shows private world "${w}" of "${owner}"`, '', '']); }
  }
}

console.table(rows.map(([client, plan, period, status, daysLeft]) => ({ client, plan, period, status, daysLeft })));
const soon = rows.filter((r) => typeof r[4] === 'number' && r[4] <= 14 && r[3] === 'ok');
if (soon.length) console.log(`⚠ ending within 14 days: ${soon.map((r) => r[0]).join(', ')}`);
if (errors) { console.error(`✗ ${errors} problem(s)`); process.exit(1); }
console.log('✓ all client files are valid');

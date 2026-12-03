#!/usr/bin/env node
/**
 * Add a client in one command (v1.2).
 *
 *   npm run new-client -- <client-id> --plan standard      --user <username> [--password <pw>] [--start 2026-12-01] [--months 12 | --end 2027-11-30] [--name-en "…"] [--name-ar "…"]
 *   npm run new-client -- <client-id> --plan private-world --world <world-id> --user <username> …
 *
 * Writes app/clients/<client-id>/client.json (password stored as a salted SHA-256 hash) and prints
 * the link + login to give the client. No --password → a strong random one is generated.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes } from 'node:crypto';
import { validateClient, CLIENT_ID_RE } from '../app/src/core/license.js';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const app = join(root, 'app');
const APP_URL = process.env.DW_APP_URL || 'https://dw-app.vortigate.com/';

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const fail = (msg) => { console.error(`✗ ${msg}`); process.exit(1); };
const pad = (n) => String(n).padStart(2, '0');
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const id = process.argv[2];
if (!id || id.startsWith('--')) fail('usage: npm run new-client -- <client-id> --plan standard|private-world --user <username> [--world <id>] [--password <pw>] [--start YYYY-MM-DD] [--months N | --end YYYY-MM-DD]');
if (!CLIENT_ID_RE.test(id) || id === 'demo') fail(`client id "${id}" must be lowercase letters, digits and dashes (and not "demo")`);
const dir = join(app, 'clients', id);
if (existsSync(join(dir, 'client.json'))) fail(`clients/${id}/client.json already exists — edit it instead`);

const plan = arg('plan') || 'standard';
if (!['standard', 'private-world'].includes(plan)) fail('--plan must be standard or private-world');
const user = arg('user') || id;
const password = arg('password') || randomBytes(9).toString('base64url');
const start = arg('start') || fmt(new Date());
let end = arg('end');
if (!end) {
  const months = Number(arg('months') || 12);
  if (!(months >= 1 && months <= 12)) fail('--months must be 1–12');
  const [y, m, d] = start.split('-').map(Number);
  end = fmt(new Date(y, m - 1 + months, d - 1));
}

const worldsIndex = JSON.parse(readFileSync(join(app, 'worlds/index.json'), 'utf8')).worlds;
let worlds;
if (plan === 'private-world') {
  const w = arg('world');
  if (!w) fail('private-world needs --world <world-id> (create it first: npm run new-world -- <world-id> ...)');
  if (!worldsIndex.includes(w)) fail(`world "${w}" is not in app/worlds/index.json`);
  worlds = [w];
} else {
  worlds = JSON.parse(readFileSync(join(app, 'config/experience.config.json'), 'utf8')).enabledWorlds;
}

const nameEn = arg('name-en') || id;
const nameAr = arg('name-ar') || nameEn;
const client = {
  id,
  plan,
  active: true,
  displayName: { en: nameEn, ar: nameAr },
  subscription: { start, end },
  auth: { username: user, passwordSha256: createHash('sha256').update(`${id}:${password}`).digest('hex') },
  worlds,
  contactUrl: 'https://doodleworld.vortigate.com/#contact',
  branding: { businessName: { en: nameEn, ar: nameAr } },
  _notes: `Created ${fmt(new Date())} by tools/new-client.mjs. Renew = change subscription.end. Pause = "active": false. New password = npm run hash-password -- ${id} '<new password>'. Guide: docs/CLIENTS_AND_PLANS_GUIDE.md`,
};
validateClient(client, id);

mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'client.json'), JSON.stringify(client, null, 2) + '\n');
console.log(`✓ app/clients/${id}/client.json created (${plan}, ${start} → ${end})\n`);
console.log('Give the client:');
console.log(`  Link:      ${APP_URL}?client=${id}`);
console.log(`  Username:  ${user}`);
console.log(`  Password:  ${password}`);
console.log('\n(The password is not stored anywhere in clear text — keep it now.)');
console.log('Then: npm test → git add app/clients → git commit → git push');

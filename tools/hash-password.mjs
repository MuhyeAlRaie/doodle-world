#!/usr/bin/env node
/**
 * Print the value for client.json → auth.passwordSha256.
 *   npm run hash-password -- <client-id> '<password>'
 * The hash is salted with the client id, so the same password gives a different hash per client.
 */
import { createHash } from 'node:crypto';

const [clientId, password] = process.argv.slice(2);
if (!clientId || !password) {
  console.error("usage: npm run hash-password -- <client-id> '<password>'");
  process.exit(1);
}
if (password.length < 8) console.warn('⚠ use at least 8 characters — client.json is publicly readable, short passwords can be guessed');
console.log(createHash('sha256').update(`${clientId}:${password}`).digest('hex'));

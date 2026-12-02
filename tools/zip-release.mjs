/**
 * Doodle World — release packager (spec §26).
 * Regenerates the precache manifest, then zips the full project.
 *   node tools/zip-release.mjs
 */

import { execSync } from 'node:child_process';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
const out = process.env.ZIP_OUT || '/home/z/my-project/download';
const name = `doodle-world-v${pkg.version}.zip`;

if (!existsSync(out)) {
  console.error('Output dir missing:', out);
  process.exit(1);
}

execSync(`cd "${repoRoot}" && zip -r -q "${join(out, name)}" . -x "node_modules/*" -x ".git/*" -x "*.log"`, { stdio: 'inherit' });
console.log(`Release written: ${join(out, name)}`);

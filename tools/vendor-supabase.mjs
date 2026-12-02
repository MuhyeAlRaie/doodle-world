/**
 * Rebuild app/vendor/supabase + app/vendor/qrcode (browser ES modules).
 *   npm install --no-save @supabase/supabase-js@2 qrcode-generator esbuild
 *   npm run vendor:supabase
 */
import { build } from 'esbuild';
import { writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = join(tmpdir(), 'dw-vendor');
mkdirSync(tmp, { recursive: true });
writeFileSync(join(tmp, 'sb.js'), "export { createClient } from '@supabase/supabase-js';\n");
writeFileSync(join(tmp, 'qr.js'), "import q from 'qrcode-generator'; export default q;\n");
const common = { bundle: true, format: 'esm', minify: true, platform: 'browser', target: 'es2020', legalComments: 'eof', nodePaths: [join(process.cwd(), 'node_modules')] };
await build({ ...common, entryPoints: [join(tmp, 'sb.js')], outfile: 'app/vendor/supabase/supabase.bundle.js' });
await build({ ...common, entryPoints: [join(tmp, 'qr.js')], outfile: 'app/vendor/qrcode/qrcode.bundle.js' });
console.log('vendored supabase-js + qrcode-generator');

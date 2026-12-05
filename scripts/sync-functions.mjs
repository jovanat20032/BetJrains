// Copies the runtime-agnostic shared code + the current track into supabase/functions/_shared/shared/
// so Edge Functions (Deno) bundle exactly the same scoring code as the client.
// Runs automatically before `npm run deploy:functions`. Output is gitignored.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'shared');
const dst = join(root, 'supabase', 'functions', '_shared', 'shared');

rmSync(dst, { recursive: true, force: true });
mkdirSync(join(dst, 'scoring'), { recursive: true });
for (const f of ['types.ts', 'constants.ts', 'nickname.ts']) copyFileSync(join(src, f), join(dst, f));
for (const f of readdirSync(join(src, 'scoring'))) {
  if (f.endsWith('.ts') && !f.endsWith('.test.ts')) copyFileSync(join(src, 'scoring', f), join(dst, 'scoring', f));
}
const track = existsSync(join(src, 'track.json')) ? 'track.json' : 'track.test.json';
copyFileSync(join(src, track), join(dst, 'track.current.json'));
console.log(`synced shared/ -> supabase/functions/_shared/shared (track: ${track})`);

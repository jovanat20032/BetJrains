/// <reference types="vitest" />
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Files in dist that the service worker must not precache. */
const SW_SKIP = /(^|\/)(README\.md|\.gitkeep)$|^sw\.js$/;

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? listFiles(path) : [path];
  });
}

/**
 * Writes dist/sw.js after every production build from src/sw/sw.template.js: the precache list is every
 * built file (index.html, hashed JS/CSS, public 3D models and previews) and the version is a hash of their
 * contents, so a deploy that changes anything installs a new worker and replaces the cache.
 */
function serviceWorkerPlugin(): Plugin {
  let outDir = 'dist';
  let root = process.cwd();
  return {
    name: 'betjrains-sw',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const files = listFiles(outDir)
        .map((path) => relative(outDir, path).split(sep).join('/'))
        .filter((path) => !SW_SKIP.test(path))
        .sort();
      const template = readFileSync(resolve(root, 'src/sw/sw.template.js'), 'utf8');
      const hash = createHash('sha256').update(template);
      for (const file of files) hash.update(file).update(readFileSync(join(outDir, file)));
      const version = hash.digest('hex').slice(0, 12);
      const urls = files.map((file) => encodeURI(`/${file}`));
      const sw = template.replace("const VERSION = '__VERSION__';", `const VERSION = ${JSON.stringify(version)};`).replace('const PRECACHE = __PRECACHE__;', `const PRECACHE = ${JSON.stringify(urls)};`);
      if (sw.includes('__PRECACHE__;') || sw.includes("'__VERSION__';")) {
        throw new Error('betjrains-sw: placeholders not replaced in src/sw/sw.template.js');
      }
      writeFileSync(join(outDir, 'sw.js'), sw);
      console.log(`sw.js: ${urls.length} files precached, version ${version}`);
    },
  };
}

export default defineConfig({
  plugins: [serviceWorkerPlugin()],
  server: {
    host: true,
    port: 5173,
  },
  test: {
    include: ['shared/**/*.test.ts', 'src/**/*.test.ts'],
    exclude: ['**/*.int.test.ts', '**/node_modules/**'],
    environment: 'jsdom',
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});

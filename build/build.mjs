// Rebuild vendor/ after upgrading the Claude SDK: `npm install && npm run build` in build/.
import { build } from 'esbuild';

await build({
  absWorkingDir: new URL('.', import.meta.url).pathname,
  entryPoints: ['vendor-entry.js'],
  outfile: new URL('../vendor/anthropic.js', import.meta.url).pathname,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  legalComments: 'none',
});
console.log('Built vendor/');

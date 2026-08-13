/**
 * Build the client half into a single browser-servable bundle at lib/client.js.
 *
 * The harness client-modules system serves `/plugins/<id>/client.js` — a
 * self-contained file that registers `window.__ModuleLoader__.load({ id,
 * factory })`. Cross-package imports stay as `require(...)` calls (externals)
 * resolved against the module table at runtime; everything else (the
 * definition, the renderer, react usage) is inlined.
 */
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));

const result = await build({
  entryPoints: [join(root, 'client/index.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2020',
  external: ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/*'],
  write: false,
  logLevel: 'warning',
  sourcemap: false,
  define: { 'process.env.NODE_ENV': '"production"' },
});

const code = result.outputFiles[0].text;
const indent = (text) => text.split('\n').map((line) => `\t${line}`).join('\n');
const wrapped = `window.__ModuleLoader__.load({
\tid: ${JSON.stringify(pkg.name)},
\tfactory: (require) => {
\t\tvar module = { exports: {} };
\t\tvar exports = module.exports;
\t\tObject.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
${indent(code)}
\t\treturn module.exports;
\t}
});
`;

await mkdir(join(root, 'lib'), { recursive: true });
await writeFile(join(root, 'lib/client.js'), wrapped);
console.log(`built ${pkg.name} client bundle -> lib/client.js (${wrapped.length} bytes)`);

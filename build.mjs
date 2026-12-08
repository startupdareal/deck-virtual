// Gera dist/: processo principal, preload e interface (renderer), mais HTML, CSS e fontes.
import { build } from 'esbuild';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

const common = { bundle: true, sourcemap: true, logLevel: 'info', target: 'es2022' };

await rm('dist', { recursive: true, force: true });
await mkdir('dist/renderer/fonts', { recursive: true });

await Promise.all([
  build({
    ...common,
    entryPoints: ['src/main/main.ts'],
    outfile: 'dist/main.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['src/preload/preload.ts'],
    outfile: 'dist/preload.js',
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['src/renderer/main.tsx'],
    outfile: 'dist/renderer/app.js',
    platform: 'browser',
    format: 'iife',
    jsx: 'automatic',
    jsxImportSource: 'preact',
  }),
]);

await copyFile('src/renderer/index.html', 'dist/renderer/index.html');
await copyFile('src/renderer/styles.css', 'dist/renderer/styles.css');

// Fontes embutidas no app (precisa funcionar sem internet).
const fonts = [
  ['@fontsource/inter/files/inter-latin-400-normal.woff2', 'inter-400.woff2'],
  ['@fontsource/inter/files/inter-latin-500-normal.woff2', 'inter-500.woff2'],
  ['@fontsource/inter/files/inter-latin-600-normal.woff2', 'inter-600.woff2'],
  ['@fontsource/inter/files/inter-latin-700-normal.woff2', 'inter-700.woff2'],
  ['@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2', 'jetbrains-mono-500.woff2'],
  ['@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2', 'jetbrains-mono-700.woff2'],
];
for (const [from, to] of fonts) {
  await copyFile(path.join('node_modules', from), path.join('dist/renderer/fonts', to));
}
console.log('Build concluído em dist/');

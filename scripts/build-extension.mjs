// Builds the unpacked Manifest V3 extension into apps/extension/dist.
//
// Three bundles come out of three Vite builds:
// - popup.html with its hashed JS/CSS (ES modules, loaded by the extension page)
// - content.js as one self-contained IIFE, because content scripts cannot use ES imports
// - background.js as one self-contained IIFE service worker
//
// manifest.json and the PNG icons are copied unchanged. Load dist as an unpacked extension.

import { cpSync, existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { build } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const extensionRoot = join(root, 'apps', 'extension');
const outDir = join(extensionRoot, 'dist');

rmSync(outDir, { recursive: true, force: true });

await build({
  root: extensionRoot,
  configFile: false,
  base: './',
  plugins: [react()],
  build: {
    outDir,
    emptyOutDir: false,
    target: 'es2022',
    rollupOptions: {
      input: join(extensionRoot, 'popup.html'),
    },
  },
});

async function buildScript(entry, fileName, globalName) {
  await build({
    root: extensionRoot,
    configFile: false,
    publicDir: false,
    build: {
      outDir,
      emptyOutDir: false,
      target: 'es2022',
      lib: {
        entry: join(extensionRoot, 'src', entry),
        name: globalName,
        formats: ['iife'],
        fileName: () => fileName,
      },
    },
  });
}

await buildScript('content.ts', 'content.js', 'AiContextBridgeContent');
await buildScript('background.ts', 'background.js', 'AiContextBridgeBackground');

cpSync(join(extensionRoot, 'manifest.json'), join(outDir, 'manifest.json'));
cpSync(join(extensionRoot, 'icons'), join(outDir, 'icons'), { recursive: true });

const required = ['manifest.json', 'popup.html', 'content.js', 'background.js'];
const missing = required.filter((file) => !existsSync(join(outDir, file)));
if (missing.length > 0) {
  throw new Error(`Extension build is missing: ${missing.join(', ')}`);
}

console.log(`Extension built in ${outDir}`);

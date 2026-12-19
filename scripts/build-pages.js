import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { syncFfmpegAssets } from './sync-ffmpeg.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist');

syncFfmpegAssets({ silent: true });

const rawBase = process.env.VITE_BASE;
const base = !rawBase || rawBase === 'undefined' || rawBase === 'null' ? '/' : rawBase;
process.env.VITE_BASE = base;

await build({ root: rootDir, base });

fs.copyFileSync(path.join(outDir, 'index.html'), path.join(outDir, '404.html'));
fs.writeFileSync(path.join(outDir, '.nojekyll'), '');

process.stdout.write(`✅ GitHub Pages build ready in dist/ (base: ${base})\n`);

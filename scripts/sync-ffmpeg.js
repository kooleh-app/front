import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const targetDir = path.join(rootDir, 'public', 'ffmpeg');

const files = [
  ['@project516/ffmpeg-wasm-core/dist/esm/ffmpeg-core.js', 'ffmpeg-core.js'],
  ['@project516/ffmpeg-wasm-core/dist/esm/ffmpeg-core.wasm', 'ffmpeg-core.wasm'],
  ['@project516/ffmpeg-wasm/dist/esm/worker.js', 'worker.js'],
  ['@project516/ffmpeg-wasm/dist/esm/const.js', 'const.js'],
  ['@project516/ffmpeg-wasm/dist/esm/errors.js', 'errors.js'],
  ['@project516/ffmpeg-wasm/dist/esm/utils.js', 'utils.js'],
];

export function syncFfmpegAssets({ silent = false } = {}) {
  fs.mkdirSync(targetDir, { recursive: true });
  for (const [source, name] of files) {
    const sourcePath = path.join(rootDir, 'node_modules', source);
    const targetPath = path.join(targetDir, name);
    if (!fs.existsSync(sourcePath)) {
      throw new Error(`Missing ffmpeg asset: ${source}. Run npm install first.`);
    }
    const sourceStat = fs.statSync(sourcePath);
    const targetStat = fs.existsSync(targetPath) ? fs.statSync(targetPath) : null;
    if (!targetStat || targetStat.size !== sourceStat.size) {
      fs.copyFileSync(sourcePath, targetPath);
      if (!silent) process.stdout.write(`Copied ${name} to public/ffmpeg/\n`);
    }
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  syncFfmpegAssets();
  if (!process.argv.includes('--silent')) {
    process.stdout.write('✅ ffmpeg.wasm assets are ready in public/ffmpeg/\n');
  }
}

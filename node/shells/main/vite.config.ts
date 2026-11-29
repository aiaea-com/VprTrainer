import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const commit = execFileSync('git', ['-c', `safe.directory=${root.replace(/\/$/, '')}`, 'rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
if (!/^[a-f0-9]{40}$/.test(commit) || (process.env.GITHUB_SHA && process.env.GITHUB_SHA !== commit)) throw new Error('SPA build source mismatch');

export default defineConfig({
  define: { __SPA_COMMIT__: JSON.stringify(commit) },
  plugins: [tailwindcss(), { name: 'spa-build-identity', generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'spa-build.json', source: JSON.stringify({ sourceCommit: commit }) + '\n' });
  } }], build: { manifest: true }, server: {
  strictPort: true, proxy: { '/api': 'http://127.0.0.1:5080', '/health': 'http://127.0.0.1:5080' },
} });

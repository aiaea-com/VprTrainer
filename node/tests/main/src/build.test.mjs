import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, existsSync, realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { join, resolve, sep } from 'node:path';
import { execFileSync } from 'node:child_process';

const shell = fileURLToPath(new URL('../../../shells/main/', import.meta.url));
const require = createRequire(join(shell, 'package.json'));
const { build } = await import(require.resolve('vite'));

function output(dir) {
  const html = readFileSync(join(dir, 'index.html'), 'utf8');
  const manifest = JSON.parse(readFileSync(join(dir, '.vite/manifest.json'), 'utf8'));
  const entry = manifest['index.html'];
  assert.equal(entry.isEntry, true);
  const assets = Object.values(manifest).flatMap(item => [item.file, ...(item.css ?? []), ...(item.assets ?? [])]);
  for (const file of assets) {
    assert.match(file, /^assets\/.+-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/);
    assert.ok(existsSync(join(dir, file)), `missing emitted asset ${file}`);
  }
  const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1]);
  assert.ok(refs.includes('/' + entry.file));
  for (const css of entry.css ?? []) assert.ok(refs.includes('/' + css));
  for (const ref of refs) {
    assert.ok(ref.startsWith('/assets/'), `unexpected unversioned reference ${ref}`);
    assert.ok(assets.includes(ref.slice(1)), `HTML reference absent from manifest ${ref}`);
  }
  return { html, entry, assets };
}

test('actual production HTML references existing manifest-listed content-hashed JS and CSS', () => {
  const result = output(join(shell, 'dist'));
  assert.ok(result.entry.css.length > 0);
  const root = fileURLToPath(new URL('../../../../', import.meta.url));
  const commit = execFileSync('git', ['-c', `safe.directory=${root.replace(/\/$/, '')}`, 'rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  assert.deepEqual(JSON.parse(readFileSync(join(shell, 'dist/spa-build.json'), 'utf8')), { sourceCommit: commit });
  assert.ok(readFileSync(join(shell, 'dist', result.entry.file), 'utf8').includes(commit));
});

test('Vite content changes invalidate references/HTML; identical content keeps hashes; public copies stay unversioned', async () => {
  const scratch = process.env.RUNNER_TEMP ?? join(shell, 'node_modules/.cache');
  mkdirSync(scratch, { recursive: true });
  const parent = realpathSync(scratch);
  const root = mkdtempSync(join(parent, 'vpr-spa-build-'));
  try {
    mkdirSync(join(root, 'public'));
    writeFileSync(join(root, 'public/copied.txt'), 'unversioned');
    writeFileSync(join(root, 'index.html'), '<!doctype html><script type="module" src="/main.js"></script>');
    writeFileSync(join(root, 'style.css'), 'body { color: red }');
    writeFileSync(join(root, 'image.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    const source = "import './style.css'; import image from './image.svg'; document.body.textContent = 'one'; document.body.style.backgroundImage = `url(${image})`;";
    writeFileSync(join(root, 'main.js'), source);
    async function compile() {
      await build({ configFile: false, root, logLevel: 'silent', build: { manifest: true, assetsInlineLimit: 0 } });
      return output(join(root, 'dist'));
    }
    const first = await compile();
    assert.ok(first.assets.some(file => file.endsWith('.svg')));
    assert.ok(existsSync(join(root, 'dist/copied.txt')));
    assert.ok(!first.assets.includes('copied.txt'));
    assert.deepEqual(await compile(), first);
    writeFileSync(join(root, 'main.js'), source.replace("'one'", "'two'"));
    const next = await compile();
    assert.notEqual(next.entry.file, first.entry.file);
    assert.notEqual(next.html, first.html);
    writeFileSync(join(root, 'style.css'), 'body { color: blue }');
    const css = await compile();
    assert.notDeepEqual(css.entry.css, next.entry.css);
    assert.notEqual(css.html, next.html);
    writeFileSync(join(root, 'image.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>');
    const image = await compile();
    assert.notDeepEqual(image.assets.filter(file => file.endsWith('.svg')), css.assets.filter(file => file.endsWith('.svg')));
    assert.notEqual(image.entry.file, css.entry.file);
    assert.notEqual(image.html, css.html);
  } finally {
    assert.equal(resolve(root).startsWith(parent + sep), true);
    assert.ok(root.split(sep).at(-1).startsWith('vpr-spa-build-'));
    assert.equal(statSync(root).uid, process.getuid());
    rmSync(root, { recursive: true });
  }
});

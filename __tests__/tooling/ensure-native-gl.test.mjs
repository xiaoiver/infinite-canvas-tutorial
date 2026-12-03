import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  existsSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const glRequire = createRequire(require.resolve('gl/package.json'));
const bindings = glRequire.resolve('bindings');
const script = fileURLToPath(
  new URL('../../scripts/ensure-native-gl.mjs', import.meta.url),
);

function fixture(
  t,
  mode = 'repair',
  kind = 'missing',
  makefile = true,
  command = true,
) {
  const cwd = mkdtempSync(join(tmpdir(), 'native gl '));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const root = join(cwd, 'node_modules/gl');
  mkdirSync(join(root, 'build'), { recursive: true });
  writeFileSync(join(cwd, 'package.json'), '{}');
  writeFileSync(
    join(root, 'package.json'),
    '{"name":"gl","version":"6.0.2","main":"index.cjs"}',
  );
  const load =
    kind === 'js-error'
      ? "throw new Error('unrelated JS failure')"
      : kind === 'other-binding'
      ? "const e=new Error('another native module');e.tries=['/tmp/canvas.node'];throw e"
      : `module.exports=require(${JSON.stringify(
          bindings,
        )})({bindings:'webgl',module_root:__dirname})`;
  writeFileSync(
    join(root, 'index.cjs'),
    `const fs=require('fs');const path=require('path');const cwd=path.resolve(__dirname,'../..');fs.appendFileSync(path.join(cwd,'probes'),'1');if(!fs.existsSync(path.join(cwd,'ready'))){${load}}`,
  );
  if (kind === 'ready') writeFileSync(join(cwd, 'ready'), '');
  if (kind === 'absent') rmSync(root, { recursive: true });
  const original = Array.from({ length: 425 }, (_, i) =>
    i === 397 ? '\torphan recipe' : `line ${i + 1}`,
  ).join('\n');
  if (makefile && kind !== 'absent')
    writeFileSync(join(root, 'build/Makefile'), original);
  const bin = join(cwd, 'bin');
  mkdirSync(bin);
  if (command)
    writeFileSync(
      join(bin, 'pnpm'),
      `#!${process.execPath}
const fs=require('fs');fs.appendFileSync('rebuilds',JSON.stringify({args:process.argv.slice(2),flags:process.env.CXXFLAGS})+'\\n');
if(${JSON.stringify(mode)}==='fail')process.exit(7);
if(${JSON.stringify(mode)}==='repair')fs.writeFileSync('ready','');
`,
      { mode: 0o755 },
    );
  const env = { ...process.env, PATH: bin, CXXFLAGS: '-include cstdint' };
  delete env.NODE_PATH;
  const run = () =>
    spawnSync(process.execPath, [script], {
      cwd,
      env,
      encoding: 'utf8',
      timeout: 15000,
    });
  const attempts = () =>
    existsSync(join(cwd, 'rebuilds'))
      ? readFileSync(join(cwd, 'rebuilds'), 'utf8')
          .trim()
          .split('\n')
          .map(JSON.parse)
      : [];
  return { cwd, root, original, run, attempts };
}

test('an available native binding never triggers rebuilding', (t) => {
  const f = fixture(t, 'fail', 'ready');
  assert.equal(f.run().status, 0);
  assert.deepEqual(f.attempts(), []);
});
test('a missing webgl binding is diagnosed, rebuilt once, and verified in a fresh process', (t) => {
  const f = fixture(t);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(f.attempts(), [
    { args: ['rebuild', 'gl'], flags: '-include cstdint' },
  ]);
  assert.equal(readFileSync(join(f.cwd, 'probes'), 'utf8'), '11');
  assert.match(result.stdout, /398: "\\torphan recipe"/);
  assert.equal(
    readFileSync(join(f.root, 'build/Makefile'), 'utf8'),
    f.original,
  );
});
test('a nominally successful rebuild cannot hide a still-missing binding or loop', (t) => {
  const f = fixture(t, 'no-repair');
  const result = f.run();
  assert.equal(result.status, 2);
  assert.equal(f.attempts().length, 1);
  assert.equal(readFileSync(join(f.cwd, 'probes'), 'utf8'), '11');
});
test('a failing rebuild preserves its exit status and stops', (t) => {
  const f = fixture(t, 'fail');
  assert.equal(f.run().status, 7);
  assert.equal(f.attempts().length, 1);
  assert.equal(readFileSync(join(f.cwd, 'probes'), 'utf8'), '1');
});
for (const kind of ['js-error', 'other-binding', 'absent'])
  test(`${kind} failures are not treated as missing webgl binaries`, (t) => {
    const f = fixture(t, 'repair', kind);
    assert.equal(f.run().status, 1);
    assert.deepEqual(f.attempts(), []);
  });
test('unavailable diagnostics cannot replace the final native check', (t) => {
  const f = fixture(t, 'repair', 'missing', false);
  const result = f.run();
  assert.equal(result.status, 0);
  assert.match(result.stderr, /Cannot read headless-gl build diagnostics/);
  assert.equal(f.attempts().length, 1);
});
test('a missing rebuild executable fails without silently passing', (t) => {
  const f = fixture(t, 'repair', 'missing', true, false);
  const result = f.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /ENOENT/);
});

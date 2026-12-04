import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const script = fileURLToPath(
  new URL('../../scripts/owned-snapshot-smoke.mjs', import.meta.url),
);
function fixture(t, exit = 0) {
  const root = mkdtempSync(join(tmpdir(), 'snapshot smoke fixture '));
  const bin = mkdtempSync(join(tmpdir(), 'snapshot smoke bin '));
  t.after(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  const write = (path, value) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), value);
  };
  git('init', '--quiet');
  write('.gitignore', 'node_modules\n.test-results\n');
  write('package.json', '{"name":"smoke-fixture"}');
  write('pnpm-lock.yaml', 'fixture lock');
  write('packages/ecs/package.json', '{}');
  write('source.txt', 'committed source');
  write('snapshots/transformer-undo-delete-actual.png', 'tracked actual');
  write('snapshots/transformer-undo-delete-diff.png', 'tracked diff');
  git('add', '.');
  git(
    '-c',
    'user.name=fixture',
    '-c',
    'user.email=fixture@example.invalid',
    '-c',
    'core.hooksPath=/dev/null',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '--quiet',
    '-m',
    'fixture',
  );
  write('node_modules/root-build', 'installed root build');
  write('packages/ecs/node_modules/package-build', 'installed package build');
  writeFileSync(
    join(bin, 'pnpm'),
    `#!${process.execPath}
const fs=require('node:fs'),cp=require('node:child_process');
const result={cwd:process.cwd(),args:process.argv.slice(2),
  head:cp.execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
  status:cp.execFileSync('git',['status','--porcelain'],{encoding:'utf8'}),
  source:fs.readFileSync('source.txt','utf8'),
  actual:fs.readFileSync('snapshots/transformer-undo-delete-actual.png','utf8'),
  diff:fs.readFileSync('snapshots/transformer-undo-delete-diff.png','utf8'),
  rootBuild:fs.readFileSync('node_modules/root-build','utf8'),
  packageBuild:fs.readFileSync('packages/ecs/node_modules/package-build','utf8'),
  samples:process.env.IC_OWNED_REPLAY_SAMPLES,warmups:process.env.IC_OWNED_REPLAY_WARMUPS,
  imports:process.env.IC_OWNED_REPLAY_IMPORT_SAMPLES};
fs.writeFileSync(process.env.IC_OWNED_REPLAY_OUTPUT,JSON.stringify(result));
process.exit(${exit});
`,
    { mode: 0o755 },
  );
  const run = () =>
    spawnSync(process.execPath, [script], {
      cwd: root,
      encoding: 'utf8',
      timeout: 15000,
      env: {
        ...process.env,
        PATH: `${bin}${delimiter}${process.env.PATH}`,
        IC_OWNED_REPLAY_SAMPLES: '10000',
        IC_OWNED_REPLAY_WARMUPS: '10000',
        IC_OWNED_REPLAY_IMPORT_SAMPLES: '10000',
      },
    });
  const report = () =>
    JSON.parse(
      readFileSync(
        join(root, '.test-results/owned-snapshot-smoke.json'),
        'utf8',
      ),
    );
  const unchanged = (status, head) => {
    assert.equal(git('status', '--porcelain'), status);
    assert.equal(git('rev-parse', 'HEAD'), head);
    assert.equal(
      git('worktree', 'list', '--porcelain').match(/^worktree /gm).length,
      1,
    );
    assert.equal(
      readFileSync(join(root, 'node_modules/root-build'), 'utf8'),
      'installed root build',
    );
    assert.equal(
      readFileSync(
        join(root, 'packages/ecs/node_modules/package-build'),
        'utf8',
      ),
      'installed package build',
    );
  };
  return { root, git, write, run, report, unchanged };
}

test('runs the canonical bounded smoke on clean HEAD with existing builds and preserves dirty tracked artifacts', (t) => {
  const f = fixture(t);
  rmSync(join(f.root, 'snapshots/transformer-undo-delete-actual.png'));
  rmSync(join(f.root, 'snapshots/transformer-undo-delete-diff.png'));
  f.write('source.txt', 'uncommitted source');
  f.git('add', 'source.txt');
  const status = f.git('status', '--porcelain'),
    head = f.git('rev-parse', 'HEAD');
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  const report = f.report();
  assert.notEqual(report.cwd, f.root);
  assert.equal(report.head, head.trim());
  assert.equal(report.status, '');
  assert.equal(report.source, 'committed source');
  assert.equal(report.actual, 'tracked actual');
  assert.equal(report.diff, 'tracked diff');
  assert.equal(report.rootBuild, 'installed root build');
  assert.equal(report.packageBuild, 'installed package build');
  assert.deepEqual(report.args, ['bench:owned-snapshot']);
  assert.deepEqual(
    [report.samples, report.warmups, report.imports],
    ['2', '0', '1'],
  );
  assert.equal(existsSync(report.cwd), false);
  f.unchanged(status, head);
});

test('propagates the child failure and removes its worktree without restoring the dirty parent', (t) => {
  const f = fixture(t, 7);
  rmSync(join(f.root, 'snapshots/transformer-undo-delete-actual.png'));
  const status = f.git('status', '--porcelain'),
    head = f.git('rev-parse', 'HEAD');
  const result = f.run();
  assert.equal(result.status, 7, result.stderr);
  assert.equal(f.report().status, '');
  assert.equal(existsSync(f.report().cwd), false);
  f.unchanged(status, head);
});

test('refuses missing installed dependencies before creating a worktree', (t) => {
  const f = fixture(t);
  rmSync(join(f.root, 'node_modules'), { recursive: true });
  const result = f.run();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Install workspace dependencies/);
  assert.equal(
    f.git('worktree', 'list', '--porcelain').match(/^worktree /gm).length,
    1,
  );
  assert.equal(
    existsSync(join(f.root, '.test-results/owned-snapshot-smoke.json')),
    false,
  );
});

for (const path of ['pnpm-lock.yaml', 'packages/ecs/package.json'])
  test(`refuses changed dependency input ${path}`, (t) => {
    const f = fixture(t);
    f.write(path, '{"dependencies":{"changed":"1"}}');
    const status = f.git('status', '--porcelain'),
      head = f.git('rev-parse', 'HEAD');
    const result = f.run();
    assert.notEqual(result.status, 0);
    assert.equal(
      existsSync(join(f.root, '.test-results/owned-snapshot-smoke.json')),
      false,
    );
    f.unchanged(status, head);
  });

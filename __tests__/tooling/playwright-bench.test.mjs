import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';

function list(scenario, reporter = 'json') {
  return spawnSync(
    process.execPath,
    ['playwright/bench.mjs', scenario, '--list', '--reporter=' + reporter],
    {
      encoding: 'utf8',
      env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: '' },
    },
  );
}

test('benchmarks select one fixture, spec and result directory', () => {
  for (const [name, spec, url, output] of [
    [
      'glyph-sharing',
      'glyph-sharing.bench.spec.ts',
      '4175/glyph-atlas.html',
      'glyph-sharing-bench',
    ],
    [
      'image-batching',
      'image-batching.bench.spec.ts',
      '4175/image-sharing.html',
      'image-batch-bench',
    ],
    ['workflow', 'workflow-navigation.bench.spec.ts', '4181', 'workflow-bench'],
    ['svg-import', 'svg-import-profile.bench.ts', '4175', 'browser'],
  ]) {
    const result = list(name);
    assert.equal(result.status, 0, result.stderr);
    const { config, suites } = JSON.parse(result.stdout);
    assert.deepEqual(
      suites.map((suite) => suite.file),
      [spec],
    );
    assert.equal(config.webServer.url, 'http://127.0.0.1:' + url);
    assert.equal(
      path.resolve(path.dirname(config.configFile), config.webServer.cwd),
      process.cwd(),
    );
    assert.equal(
      config.projects[0].outputDir,
      path.resolve('.test-results', output),
    );
  }
});

test('paired camera replay forwards --list to both runs in order', () => {
  const result = list('camera-replay-pair', 'list');
  assert.equal(result.status, 0, result.stderr);
  assert.match(
    result.stdout,
    /camera-replay\.bench\.spec\.ts[\s\S]*workflow-replay\.bench\.spec\.ts/,
  );
});

test('an unknown benchmark exits with an error instead of running other specs', () => {
  const result = list('missing-scenario');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Unknown benchmark "missing-scenario"/);
});

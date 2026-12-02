import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import ts from 'typescript';
import { snapshotComparator } from './snapshot-value-tools.mjs';
const { values } = parseArgs({
  options: {
    input: { type: 'string' },
    output: {
      type: 'string',
      default: '.test-results/snapshot-values-replay.json',
    },
    ref: { type: 'string', default: 'HEAD' },
    samples: { type: 'string', default: '100' },
    warmups: { type: 'string', default: '50' },
  },
});
assert(values.input, '--input is required');
const samples = Number(values.samples),
  warmups = Number(values.warmups);
assert(
  Number.isSafeInteger(samples) &&
    samples >= 2 &&
    Number.isSafeInteger(warmups) &&
    warmups >= 0,
);
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
assert.equal(
  git('status', '--porcelain'),
  '',
  'Commit source before measuring',
);
const input = readFileSync(values.input),
  raw = JSON.parse(input);
assert.equal(raw.completed, true);
assert.equal(raw.teardownPassed, true);
assert.equal(raw.source.dirty, false);
assert.equal(raw.backend, 'ecs');
assert.equal(raw.timingEligible, false);
assert([24, 2400].includes(raw.count));
const acquisition = raw.acquisition;
assert.equal(acquisition.mode, 'snapshot-value-acquisition');
assert.equal(acquisition.timingEligible, false);
assert.equal(acquisition.observerRestored, true);
assert.equal(acquisition.before.webglError, 0);
assert.equal(acquisition.after.webglError, 0);
const { outputText } = ts.transpileModule(
  readFileSync('__tests__/browser/fixtures/snapshot-value-capture.ts', 'utf8'),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
  },
);
const { decodeSnapshotValues } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
);
const decoded = decodeSnapshotValues(acquisition.capture.graph);
assert(Array.isArray(decoded) && decoded.length === 2);
const [previousEntries, incomingEntries] = decoded;
const previous = new Map(previousEntries),
  incoming = new Map(incomingEntries);
assert.equal(previous.size, previousEntries.length);
assert.equal(incoming.size, incomingEntries.length);
assert.equal(previous.size, raw.count * 2 + 1);
assert.equal(incoming.size, previous.size);
assert.equal(acquisition.capture.previousSize, previous.size);
assert.equal(acquisition.capture.incomingSize, incoming.size);
assert.equal(acquisition.capture.nextSize, incoming.size);
for (const [id, node] of incoming) {
  assert(previous.has(id));
  assert.equal(id, node.id);
  assert.equal(previous.get(id).id, id);
}
const source = git('show', `${values.ref}:packages/ecs/src/document.ts`);
const ordinary = snapshotComparator(source),
  diagnostic = snapshotComparator(source, true);
const pairsFor = (map) =>
  [...map].map(([id, next]) => [id, previous.get(id), next]);
const pairs = pairsFor(incoming);
const expected = [...acquisition.capture.changedIds].sort();
const actual = pairs
  .filter(([, a, b]) => !ordinary.equal(a, b))
  .map(([id]) => id)
  .sort();
assert.deepEqual(actual, expected);
assert.equal(
  acquisition.change ? expected.length > 0 : expected.length === 0,
  true,
);
const eligibility = {
  records: pairs.length,
  ownVersion: pairs.filter(([, , n]) => Object.hasOwn(n, 'version')).length,
  finiteVersion: pairs.filter(([, , n]) => Number.isFinite(n.version)).length,
  ownVersionNonce: pairs.filter(([, , n]) => Object.hasOwn(n, 'versionNonce'))
    .length,
  finiteVersionNonce: pairs.filter(([, , n]) => Number.isFinite(n.versionNonce))
    .length,
  sameRootReference: pairs.filter(([, a, b]) => a === b).length,
  changedWithEqualNonce: pairs.filter(
    ([id, a, b]) => expected.includes(id) && a.versionNonce === b.versionNonce,
  ).length,
};
const cases = [
  {
    name: acquisition.change
      ? 'captured-programmatic-edit'
      : 'captured-unchanged',
    pairs,
    expected,
  },
];
// Explicitly constructed negative control using the real record layout, not a browser edit.
const control = new Map(structuredClone(previousEntries));
let mutation;
for (const [id, node] of control) {
  if (!id.startsWith('edge-') || !Array.isArray(node.strokes)) continue;
  const i = node.strokes.findIndex(
    (fill) => fill.type === 'solid' && typeof fill.value === 'string',
  );
  if (i < 0) continue;
  const live = node,
    version = node.version,
    nonce = node.versionNonce;
  node.strokes[i].value =
    node.strokes[i].value === '#010203' ? '#040506' : '#010203';
  assert.equal(live, node);
  assert.equal(node.version, version);
  assert.equal(node.versionNonce, nonce);
  mutation = {
    id,
    path: ['strokes', i, 'value'],
    sameLiveReference: true,
    versionUnchanged: true,
    nonceUnchanged: true,
  };
  break;
}
assert(mutation, 'Missing real nested solid stroke for negative control');
cases.push({
  name: 'constructed-unversioned-nested-edit',
  pairs: pairsFor(control),
  expected: [mutation.id],
  mutation,
});
const percentile = (v, p) =>
  [...v].sort((a, b) => a - b)[Math.ceil(v.length * p) - 1];
const result = {
  schema: 1,
  mode: 'captured-snapshot-comparator-replay',
  node: process.version,
  source: {
    head: git('rev-parse', values.ref),
    tree: git('rev-parse', `${values.ref}^{tree}`),
    comparatorSha256: createHash('sha256').update(source).digest('hex'),
  },
  harness: {
    head: git('rev-parse', 'HEAD'),
    tree: git('rev-parse', 'HEAD^{tree}'),
    dirty: false,
  },
  inputSha256: createHash('sha256').update(input).digest('hex'),
  acquisitionSource: raw.source,
  count: incoming.size,
  eligibility,
  samples,
  warmups,
  cases: [],
};
for (const item of cases) {
  const inspected = diagnostic.inspect(item.pairs);
  assert.deepEqual(inspected.changedIds.sort(), [...item.expected].sort());
  const groups = [
    ['all', item.pairs],
    ...[...new Set(item.pairs.map(([, , n]) => n.type))].map((type) => [
      type,
      item.pairs.filter(([, , n]) => n.type === type),
    ]),
  ];
  const timings = [];
  for (const [type, subset] of groups) {
    const expectedCount = subset.filter(([id]) =>
      item.expected.includes(id),
    ).length;
    const elapsed = [];
    for (let frame = -warmups; frame < samples; frame++) {
      let mismatches = 0;
      const start = performance.now();
      for (const [, a, b] of subset) if (!ordinary.equal(a, b)) mismatches++;
      const ms = performance.now() - start;
      assert.equal(mismatches, expectedCount);
      if (frame >= 0) elapsed.push(ms);
    }
    timings.push({
      type,
      records: subset.length,
      mismatches: expectedCount,
      elapsedMs: elapsed,
      p50: percentile(elapsed, 0.5),
      p95: percentile(elapsed, 0.95),
    });
  }
  result.cases.push({
    name: item.name,
    mutation: item.mutation,
    expectedChangedIds: item.expected,
    structural: inspected,
    timings,
  });
}
mkdirSync(dirname(values.output), { recursive: true });
writeFileSync(values.output, JSON.stringify(result, null, 2) + '\n');
console.log(
  JSON.stringify({
    count: result.count,
    cases: result.cases.map((c) => ({
      name: c.name,
      changed: c.expectedChangedIds.length,
      counts: c.structural.totals,
      timings: c.timings.map(({ type, records, mismatches, p50, p95 }) => ({
        type,
        records,
        mismatches,
        p50,
        p95,
      })),
    })),
  }),
);

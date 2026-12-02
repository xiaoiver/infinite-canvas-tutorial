import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import ts from 'typescript';

// Comparator CPU diagnostic. This synthetic document is not a Workflow frame
// benchmark; run the unchanged Workflow driver separately for interaction cost.
const { values } = parseArgs({
  options: {
    ref: { type: 'string', default: 'HEAD' },
    output: { type: 'string', default: '.test-results/document-equality.json' },
  },
});
const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8' }).trim();
const source = git('show', `${values.ref}:packages/ecs/src/document.ts`);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
  },
});
const { documentValueEqual } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
);
const count = 4801;
const nodes = Array.from({ length: count }, (_, i) => ({
  id: `node-${i}`,
  type: i % 2 ? 'rect' : 'path',
  parentId: null,
  x: i * 10,
  y: i % 40,
  width: 200,
  height: 100,
  opacity: 1,
  name: `Record ${i}`,
  version: 1,
  versionNonce: i,
  fills: [{ type: 'solid', value: '#579dff', opacity: 1 }],
  strokes: [{ type: 'solid', value: '#ffffff' }],
  strokeWidth: 1,
  customData: { enabled: true, labels: ['a', 'b'], nullable: null },
}));
const unchanged = structuredClone(nodes);
const reordered = nodes.map((node) =>
  Object.fromEntries(Object.entries(structuredClone(node)).reverse()),
);
const edited = structuredClone(nodes);
edited.at(-1).fills[0].value = '#ff8855';
const workloadHash = createHash('sha256')
  .update(JSON.stringify([nodes, unchanged, reordered, edited]))
  .digest('hex');
const result = {
  schema: 1,
  mode: 'synthetic-document-comparator',
  source: {
    head: git('rev-parse', values.ref),
    tree: git('rev-parse', `${values.ref}^{tree}`),
    comparatorSha256: createHash('sha256').update(source).digest('hex'),
  },
  harness: {
    head: git('rev-parse', 'HEAD'),
    tree: git('rev-parse', 'HEAD^{tree}'),
    dirty: !!git('status', '--porcelain'),
  },
  node: process.version,
  count,
  warmups: 50,
  samples: 100,
  workloadSha256: workloadHash,
  cases: [],
};
for (const [name, incoming, expected] of [
  ['unchanged', unchanged, count],
  ['reordered-keys', reordered, count],
  ['unversioned-nested-edit', edited, count - 1],
]) {
  const samples = [];
  for (let frame = -result.warmups; frame < result.samples; frame++) {
    let matches = 0;
    const start = performance.now();
    for (let i = 0; i < count; i++)
      if (documentValueEqual(nodes[i], incoming[i])) matches++;
    const elapsed = performance.now() - start;
    assert.equal(matches, expected);
    if (frame >= 0) samples.push(elapsed);
  }
  const sorted = [...samples].sort((a, b) => a - b);
  result.cases.push({
    name,
    expectedMatches: expected,
    elapsedMs: samples,
    p50: sorted[Math.ceil(sorted.length * 0.5) - 1],
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
  });
}
mkdirSync(dirname(values.output), { recursive: true });
writeFileSync(values.output, JSON.stringify(result, null, 2) + '\n');
console.log(
  JSON.stringify({
    ...result,
    cases: result.cases.map(({ name, expectedMatches, p50, p95 }) => ({
      name,
      expectedMatches,
      p50,
      p95,
    })),
  }),
);

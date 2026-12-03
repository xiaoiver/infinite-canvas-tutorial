import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { cpus, release } from 'node:os';
import { performance } from 'node:perf_hooks';
import { gunzipSync } from 'node:zlib';
import type { SerializedNode } from '../packages/ecs/src';
import { Snapshot } from '../packages/ecs/src/history/Snapshot';
import type { ObservedAppState } from '../packages/ecs/src/history/ObservedAppState';
import { decodeSnapshotValues } from '../__tests__/browser/fixtures/snapshot-value-capture';
import { OwnedSnapshotShadow } from '../__tests__/helpers/owned-snapshot-shadow';

const archivePath = 'docs/snapshot-values-inputs.jsonl.gz';
const git = (...args: string[]) =>
  execFileSync('git', args, { encoding: 'utf8' }).trim();
const hash = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex');
const setting = (name: string, fallback: number, min: number) => {
  const value = Number(process.env[name] ?? fallback);
  assert(Number.isSafeInteger(value) && value >= min && value <= 10000, name);
  return value;
};
const adapter = {
  empty: () => Snapshot.empty(),
  compare: (
    previous: Snapshot,
    nodes: Map<string, SerializedNode>,
    state: ObservedAppState | undefined,
  ) => previous.maybeClone(nodes, state),
  admits: (id: string, node: SerializedNode) =>
    Object.hasOwn(node, 'id') && node.id === id,
  createSnapshot: (
    nodes: Map<string, SerializedNode>,
    state: ObservedAppState,
    meta: Snapshot['meta'],
  ) => Reflect.construct(Snapshot, [nodes, state, meta]) as Snapshot,
};
type Owner = OwnedSnapshotShadow<
  string,
  SerializedNode,
  ObservedAppState,
  Snapshot
>;
function summarize(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    samples: values,
    p50: sorted[Math.ceil(sorted.length * 0.5) - 1],
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
  };
}
function timed<T>(operation: () => T): { ms: number; value: T } {
  const start = performance.now();
  const value = operation();
  return { ms: performance.now() - start, value };
}
function retired(owner: Owner) {
  const retainedBefore = owner.retainedRecords();
  owner.dispose();
  assert.equal(owner.retainedRecords(), 0);
  assert.equal(owner.retainedAppState(), false);
  assert.equal(owner.commit().reason, 'retired');
  return { retainedBefore, retainedAfter: 0, units: 'record slots, not heap' };
}

test('replay captured element inputs with the full oracle and report ownership costs', () => {
  assert.equal(
    git('status', '--porcelain'),
    '',
    'Commit source before measuring',
  );
  const startedAt = new Date().toISOString();
  const samples = setting('IC_OWNED_REPLAY_SAMPLES', 100, 2);
  const warmups = setting('IC_OWNED_REPLAY_WARMUPS', 20, 0);
  const importSamples = setting('IC_OWNED_REPLAY_IMPORT_SAMPLES', 15, 1);
  const output =
    process.env.IC_OWNED_REPLAY_OUTPUT ??
    '.test-results/owned-snapshot-replay.json';
  const archive = readFileSync(archivePath);
  const inputs = gunzipSync(archive)
    .toString('utf8')
    .trim()
    .split('\n')
    .map((line) => {
      const bundle = JSON.parse(line);
      assert.equal(bundle.kind, 'acquisition');
      const raw = JSON.parse(bundle.raw);
      assert.equal(raw.completed, true);
      assert.equal(raw.teardownPassed, true);
      assert.equal(raw.source.dirty, false);
      assert.equal(raw.backend, 'ecs');
      assert.equal(raw.count, 2400);
      assert.equal(raw.timingEligible, false);
      assert.equal(raw.acquisition.mode, 'snapshot-value-acquisition');
      assert.equal(raw.acquisition.observerRestored, true);
      assert.equal(raw.acquisition.before.webglError, 0);
      assert.equal(raw.acquisition.after.webglError, 0);
      const decoded = decodeSnapshotValues(raw.acquisition.capture.graph);
      assert(Array.isArray(decoded) && decoded.length === 2);
      const [before, incoming] = decoded.map(
        (entries) => new Map(entries as [string, SerializedNode][]),
      );
      assert.equal(before.size, 4801);
      assert.equal(incoming.size, 4801);
      for (const [id, node] of incoming) {
        assert(before.has(id));
        assert.equal(node.id, id);
      }
      // Verify the captured pair with the actual class, before timing a replay.
      const previous = Reflect.construct(Snapshot, [
        before,
        Snapshot.empty().appState,
        { didElementsChange: false, didAppStateChange: false },
      ]) as Snapshot;
      const actual = previous.maybeClone(incoming, undefined);
      assert.deepEqual(
        [...actual.elements]
          .filter(([id, node]) => node !== previous.elements.get(id))
          .map(([id]) => id)
          .sort(),
        [...raw.acquisition.capture.changedIds].sort(),
      );
      assert.equal(actual === previous, raw.acquisition.capture.reusedSnapshot);
      assert.equal(
        actual.elements === before,
        raw.acquisition.capture.reusedElements,
      );
      return {
        before,
        incoming,
        change: raw.acquisition.change,
        changedIds: raw.acquisition.capture.changedIds as string[],
        filename: bundle.filename,
        sha256: hash(bundle.raw),
        source: raw.source,
        sharedRoots: [...incoming].filter(
          ([id, node]) => before.get(id) === node,
        ).length,
        finiteNonces: [...incoming.values()].filter((node) =>
          Number.isFinite(node.versionNonce),
        ).length,
      };
    });
  assert.equal(inputs.length, 2);
  const unchanged = inputs.find((input) => input.change === false)!;
  const edit = inputs.find((input) => input.change === true)!;
  assert(unchanged && edit && edit.changedIds.length === 1);
  assert.equal(unchanged.sharedRoots, 0);

  let oracleCalls = 0;
  const makeOwner = (source: Map<string, SerializedNode>) =>
    new OwnedSnapshotShadow(
      {
        ...adapter,
        compare(...args: Parameters<typeof adapter.compare>) {
          oracleCalls++;
          return adapter.compare(...args);
        },
      },
      source,
    );
  const imports: number[] = [];
  for (let i = 0; i < importSamples + Math.min(warmups, 3); i++) {
    const measured = timed(() => makeOwner(unchanged.incoming));
    const owner = measured.value;
    try {
      assert.equal(owner.retainedRecords(), unchanged.incoming.size);
      assert.equal(owner.commit().reason, 'uncommitted-writes');
      // Admission must actually qualify, rather than time an unsupported fallback.
      assert.equal(owner.commit().mode, 'reuse-candidate');
      if (i >= Math.min(warmups, 3)) imports.push(measured.ms);
    } finally {
      retired(owner);
    }
  }

  const pairs: unknown[] = [];
  for (const omission of [false, true]) {
    const source = new Map(unchanged.incoming);
    let baseline = Snapshot.empty().maybeClone(source, undefined);
    const owner = makeOwner(source);
    owner.commit();
    const omittedId = source.keys().next().value!;
    if (omission) {
      source.delete(omittedId);
      baseline = baseline.maybeClone(source, undefined);
      owner.delete(omittedId);
      owner.commit();
    }
    const full: number[] = [],
      shadow: number[] = [];
    const beforeCalls = oracleCalls;
    try {
      for (let i = 0; i < warmups + samples; i++) {
        const original = baseline;
        const runFull = () => {
          const measured = timed(() => baseline.maybeClone(source, undefined));
          baseline = measured.value;
          assert.equal(baseline === original, !omission);
          assert.equal(baseline.elements === original.elements, !omission);
          if (i >= warmups) full.push(measured.ms);
        };
        const runShadow = () => {
          const measured = timed(() => owner.commit());
          assert.equal(
            measured.value.mode,
            omission ? 'transition-candidate' : 'reuse-candidate',
          );
          assert.equal(measured.value.baselineReused, !omission);
          assert.deepEqual(measured.value.changedIds, []);
          if (i >= warmups) shadow.push(measured.ms);
        };
        // Alternate paired order; assertions and setup stay outside each timer.
        if (i % 2) {
          runShadow();
          runFull();
        } else {
          runFull();
          runShadow();
        }
      }
      assert.equal(oracleCalls - beforeCalls, warmups + samples);
      pairs.push({
        name: omission ? 'constructed-stable-omission' : 'captured-unchanged',
        capturedDeletion: false,
        liveRecords: source.size,
        previousRecords: baseline.elements.size,
        omittedId: omission ? omittedId : undefined,
        fullBaselineMs: summarize(full),
        shadowIncludingFullOracleMs: summarize(shadow),
        oracleCalls: oracleCalls - beforeCalls,
        ownedReplayCandidates: warmups + samples,
      });
    } finally {
      retired(owner);
    }
  }

  const id = edit.changedIds[0],
    oldNode = edit.before.get(id)!,
    newNode = edit.incoming.get(id)!;
  const dirtySource = new Map(edit.before);
  let dirtyBaseline = Snapshot.empty().maybeClone(dirtySource, undefined);
  const dirtyOwner = makeOwner(dirtySource);
  dirtyOwner.commit();
  const dirtyFull: number[] = [],
    dirtyWrite: number[] = [],
    dirtyCommit: number[] = [];
  const beforeCalls = oracleCalls;
  let disposal;
  try {
    for (let i = 0; i < warmups + samples; i++) {
      const node = i % 2 ? oldNode : newNode;
      dirtySource.set(id, node);
      const runFull = () => {
        const previous = dirtyBaseline;
        const measured = timed(() =>
          previous.maybeClone(dirtySource, undefined),
        );
        dirtyBaseline = measured.value;
        assert.notEqual(dirtyBaseline, previous);
        assert.deepEqual(
          [...dirtyBaseline.elements]
            .filter(([key, value]) => value !== previous.elements.get(key))
            .map(([key]) => key),
          [id],
        );
        if (i >= warmups) dirtyFull.push(measured.ms);
      };
      const runShadow = () => {
        const write = timed(() => dirtyOwner.set(id, node));
        const commit = timed(() => dirtyOwner.commit());
        assert.equal(commit.value.mode, 'full-scan');
        assert.equal(commit.value.reason, 'uncommitted-writes');
        assert.deepEqual(commit.value.changedIds, [id]);
        if (i >= warmups) {
          dirtyWrite.push(write.ms);
          dirtyCommit.push(commit.ms);
        }
      };
      if (i % 2) {
        runShadow();
        runFull();
      } else {
        runFull();
        runShadow();
      }
    }
    assert.equal(oracleCalls - beforeCalls, warmups + samples);
  } finally {
    disposal = retired(dirtyOwner);
  }

  const sourceFiles = [
    'scripts/owned-snapshot-replay.bench.spec.ts',
    '__tests__/helpers/owned-snapshot-shadow.ts',
    '__tests__/helpers/owned-shadow-data.ts',
    '__tests__/helpers/snapshot-transition.ts',
    '__tests__/browser/fixtures/snapshot-value-capture.ts',
    'packages/ecs/src/history/Snapshot.ts',
    'packages/ecs/src/history/ObservedAppState.ts',
    'packages/ecs/src/document.ts',
    'packages/core/src/history/store.ts',
    '__tests__/unit/core-owned-snapshot.spec.ts',
  ];
  const result = {
    schema: 1,
    mode: 'owned-snapshot-captured-elements-replay',
    runtimeEligible: false,
    liveWorkflowEligibilityMeasured: false,
    timingScope:
      'Node operation wall milliseconds, not browser frames or GPU time',
    appState: 'undefined/default fixture; captured app state is unavailable',
    oracleAlwaysExecuted: true,
    node: process.version,
    startedAt,
    environment: {
      platform: process.platform,
      arch: process.arch,
      kernel: release(),
      cpuModel: cpus()[0]?.model,
    },
    source: {
      head: git('rev-parse', 'HEAD'),
      tree: git('rev-parse', 'HEAD^{tree}'),
      dirty: false,
      hashes: Object.fromEntries(
        sourceFiles.map((path) => [path, hash(readFileSync(path))]),
      ),
      lockfileSha256: hash(readFileSync('pnpm-lock.yaml')),
    },
    input: {
      path: archivePath,
      sha256: hash(archive),
      captures: inputs.map((input) => ({
        filename: input.filename,
        sha256: input.sha256,
        source: input.source,
        change: input.change,
        changedIds: input.changedIds,
        sharedRoots: input.sharedRoots,
        finiteNonces: input.finiteNonces,
      })),
    },
    samples,
    warmups,
    importSamples,
    pairing:
      'alternating baseline/shadow order; assertions and bootstrap excluded',
    ecs: {
      records: 4801,
      admissionMs: summarize(imports),
      pairs,
      dirty: {
        name: 'alternating-captured-one-node-edit',
        id,
        fullBaselineMs: summarize(dirtyFull),
        ownedWriteMs: summarize(dirtyWrite),
        shadowCommitIncludingFullOracleMs: summarize(dirtyCommit),
        oracleCalls: oracleCalls - beforeCalls,
        ownedReplayCandidates: 0,
      },
      disposal,
    },
    core: {
      timingMeasured: false,
      runtimeEligible: false,
      validation: 'separate real-serialization qualification contract',
      validationTest: '__tests__/unit/core-owned-snapshot.spec.ts',
      reason: 'Core Canvas does not call its history Snapshot helper',
    },
    unmeasured: [
      'live producer ownership',
      'browser interaction',
      'native/GPU resources',
      'heap retention',
    ],
  };
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
  console.log(
    JSON.stringify({
      output,
      source: result.source.head,
      records: 4801,
      samples,
      admissionMs: {
        p50: result.ecs.admissionMs.p50,
        p95: result.ecs.admissionMs.p95,
      },
      runtimeEligible: false,
      oracleAlwaysExecuted: true,
    }),
  );
}, 180000);

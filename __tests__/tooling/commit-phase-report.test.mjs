import test from 'node:test';
import assert from 'node:assert/strict';
import {
  summarizeCommitFrames,
  commitPhaseReport,
} from '../../scripts/commit-phase-report.mjs';
// Synthetic timing fixtures check accounting, not real browser performance.
const timing = (inclusiveMs, exclusiveMs = inclusiveMs) => ({
  calls: 1,
  inclusiveMs,
  exclusiveMs,
});
const frames = () => [
  { elapsed: 12, phases: { parent: timing(10, 6), child: timing(4) } },
  { elapsed: 7, phases: { parent: timing(4) } },
];
const source = () => ({
  phaseDetail: 'commit',
  head: 'a'.repeat(40),
  tree: 'b'.repeat(40),
  dirty: false,
  browser: 'synthetic',
  node: 'synthetic',
});
const workflow = () => ({
  ...source(),
  completed: true,
  results: [
    'cold-overview-transition',
    'steady-overview',
    'time-driven-tour',
    'focused-native-pointer-drag',
  ].map((operation, i) => ({
    operation,
    profiled: i !== 0,
    imageBatching: true,
    frames: i ? frames() : [{ elapsed: 3 }],
  })),
});
const mixed = () =>
  ['core', 'ecs'].flatMap((backend) =>
    ['off', 'on'].map((mode) => ({
      ...source(),
      backend,
      mode,
      teardownPassed: true,
      control: { cpuSamplesMs: [8, 9] },
      profiled: {
        cpuSamplesMs: [12, 7],
        phaseSamples: frames().map((f) => f.phases),
        visible: 1000,
        native: { drawcalls: 407 },
        resources: [],
        allocatedBufferBytes: 42,
      },
    })),
  );

test('accounts nested scopes once, retains sparse phases and separates call/frame distributions', () => {
  const input = frames(),
    before = structuredClone(input);
  const result = summarizeCommitFrames(input);
  assert.equal(result.frameElapsed.total, 19);
  assert.equal(result.unscoped.total, 5);
  assert.equal(
    result.phases.reduce((sum, t) => sum + t.exclusiveMs, 0),
    14,
  );
  const child = result.phases.find((t) => t.name === 'child');
  assert.equal(child.activeFrames, 1);
  assert.equal(child.calls, 1);
  assert.equal(child.frameExclusive.p50, 0);
  assert.equal(child.activeFrameExclusive.p50, 4);
  assert.equal(child.inclusiveMsPerCall, 4);
  assert.equal(result.phases[0].inclusiveMsPerCall, 7);
  assert.equal(result.slowFrames[0].index, 0);
  assert.equal(result.slowFrames[0].unscopedMs, 2);
  assert.deepEqual(input, before);
});
test('retains recursive call counts without adding overlapping inclusive time', () => {
  const result = summarizeCommitFrames([
    {
      elapsed: 5,
      phases: { recursive: { calls: 2, inclusiveMs: 8, exclusiveMs: 5 } },
    },
  ]);
  assert.equal(result.unscoped.total, 0);
  assert.equal(result.phases[0].inclusiveMsPerCall, 4);
  assert.equal(result.phases[0].exclusiveMsPerCall, 2.5);
});
test('rejects nonfinite timings and over-accounting, while preserving timer roundoff', () => {
  for (const elapsed of [-1, NaN, Infinity])
    assert.throws(() => summarizeCommitFrames([{ elapsed }]));
  for (const t of [
    { ...timing(1), calls: 0 },
    { ...timing(1), calls: 1.5 },
    timing(Infinity),
    timing(1, 2),
  ])
    assert.throws(() =>
      summarizeCommitFrames([{ elapsed: 5, phases: { bad: t } }]),
    );
  assert.throws(
    () => summarizeCommitFrames([{ elapsed: 2, phases: { a: timing(3) } }]),
    /exceed/,
  );
  const result = summarizeCommitFrames([
    { elapsed: 0, phases: { rounding: timing(0, 1e-9) } },
  ]);
  assert.equal(result.unscoped.total, -1e-9);
  assert.throws(() => summarizeCommitFrames([]));
});
test('reports completed Workflow and separate Core/ECS controls with explicit boundaries', () => {
  const a = commitPhaseReport(workflow());
  assert.equal(a.results.length, 4);
  assert.equal(a.results[0].imageBatching, true);
  assert.equal(a.results[0].summary.phases.length, 0);
  assert.match(a.boundary, /Inclusive scopes overlap/);
  const b = commitPhaseReport(mixed());
  assert.equal(b.results.length, 4);
  assert.equal(b.results[0].textBatching, 'off');
  assert.equal(b.results[0].controlElapsed.p95, 9);
  assert.equal(b.results[0].work.native.drawcalls, 407);
});
test('does not qualify standard, dirty, partial, mismatched or unprofiled inputs', () => {
  for (const mutate of [
    (c) => {
      c.phaseDetail = 'standard';
    },
    (c) => {
      c.dirty = true;
    },
    (c) => {
      c.completed = false;
    },
    (c) => {
      c.head = 'unknown';
    },
    (c) => {
      c.results.pop();
    },
    (c) => {
      c.results[2].frames = [{ elapsed: 2 }];
    },
  ]) {
    const c = workflow();
    mutate(c);
    assert.throws(() => commitPhaseReport(c));
  }
  for (const mutate of [
    (c) => {
      c.pop();
    },
    (c) => {
      c[1].mode = 'off';
    },
    (c) => {
      c[2].head = 'c'.repeat(40);
    },
    (c) => {
      c[0].teardownPassed = false;
    },
    (c) => {
      c[0].profiled.phaseSamples.pop();
    },
  ]) {
    const c = mixed();
    mutate(c);
    assert.throws(() => commitPhaseReport(c));
  }
});

test('retains completion timing and native work with each slow frame', () => {
  const input = [
    {
      elapsed: 4,
      interval: 20,
      startedAt: 100,
      completedAt: 104,
      native: { drawcalls: 4 },
      phases: { work: timing(4) },
    },
  ];
  const result = summarizeCommitFrames(input);
  assert.equal(result.completionIntervals.p95, 20);
  assert.equal(result.slowFrames[0].startedAt, 100);
  assert.equal(result.slowFrames[0].completedAt, 104);
  assert.equal(result.slowFrames[0].native.drawcalls, 4);
  assert.throws(() => summarizeCommitFrames([{ elapsed: 4, interval: NaN }]));
});

test('snapshot mode retains leaf native costs, scan residual and explicit provenance', () => {
  const capture = workflow();
  capture.phaseDetail = 'snapshot';
  capture.results[1].frames = [
    {
      elapsed: 12,
      phases: {
        'history.elements': timing(10, 5),
        'history.mapCopy': timing(2),
        'history.clone': timing(3),
      },
    },
  ];
  const report = commitPhaseReport(capture);
  assert.equal(report.phaseDetail, 'snapshot');
  assert.equal(report.results[1].summary.unscoped.total, 2);
  const phases = report.results[1].summary.phases;
  assert.equal(
    phases.find((p) => p.name === 'history.elements').exclusiveMs,
    5,
  );
  assert.equal(phases.find((p) => p.name === 'history.mapCopy').exclusiveMs, 2);
  const mixedCapture = mixed();
  mixedCapture.forEach((row) => {
    row.phaseDetail = 'snapshot';
  });
  assert.equal(commitPhaseReport(mixedCapture).phaseDetail, 'snapshot');
  mixedCapture[1].phaseDetail = 'commit';
  assert.throws(() => commitPhaseReport(mixedCapture), /differs/);
});

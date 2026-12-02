import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeCompletedDrag } from '../../scripts/workflow-completed-drag-tools.mjs';
function sample(profiled = false) {
  const native = {
    bufferCreates: 0,
    bufferDeletes: 0,
    bufferAllocations: 0,
    drawcalls: 4,
    indices: 60,
    arrayVertices: 4,
    bufferUploads: 2,
    bufferBytes: 384,
    uniformUploads: 2,
    uniformBytes: 384,
  };
  const initial = {
    webglError: 0,
    count: 49,
    visible: { cards: 24, edges: 24 },
    view: { x: 0, y: 0, zoom: 1 },
    allocatedBufferBytes: 1000,
    resources: [],
  };
  const origin = {
    position: { x: 0, y: 0 },
    camera: initial.view,
    input: {
      isTrusted: true,
      pointerId: 1,
      clientX: 100,
      clientY: 100,
      buttons: 1,
    },
  };
  const progress = [
    ...Array.from({ length: 10 }, (_, i) => i + 1),
    ...Array.from({ length: 10 }, (_, i) => 9 - i),
  ];
  const steps = progress.map((p, i) => {
    const start = i * 10,
      receivedAt = start + 1;
    const view = { x: p * 6, y: p * 2, cameraX: 0, cameraY: 0, zoom: 1 };
    return {
      progress: p,
      result: {
        input: { ...origin.input, clientX: 100 + p * 6, clientY: 100 + p * 2 },
        requested: view,
        receivedAt,
        inputToFrameMs: 4,
        inputToResultMs: 4.5,
        frames: [
          {
            startedAt: start + 2,
            completedAt: start + 5,
            elapsed: 3,
            observedAt: start + 5.5,
            observationMs: 0.5,
            view,
            data: {
              native,
              state: initial,
              phases: profiled
                ? { 'history.elements': { calls: 1, exclusiveMs: 2 } }
                : undefined,
              connections: [
                {
                  fromId: 'node-0',
                  toId: 'node-1',
                  start: { x: view.x, y: view.y },
                  sourcePort: { x: view.x, y: view.y },
                  end: { x: 500, y: 500 },
                  targetPort: { x: 500, y: 500 },
                },
              ],
            },
          },
        ],
      },
    };
  });
  return {
    mode: 'completed-workflow-drag',
    count: 24,
    profiled,
    completed: true,
    teardown: true,
    cancelledPending: true,
    trustControl: 'Trusted input required',
    trustControlDocumentSame: true,
    legacyRejected: true,
    retiredRejected: true,
    retirement: { framesBefore: 1, framesAfter: 1, ready: false },
    validation: [{ errors: [] }, { errors: [] }],
    initial,
    final: structuredClone(initial),
    target: { id: 'node-0', x: 0, y: 0 },
    origin,
    steps,
  };
}
test('summarizes every completed input and keeps profiled snapshot costs separate', () => {
  const ordinary = summarizeCompletedDrag(sample());
  assert.equal(ordinary.commands, 20);
  assert.equal(ordinary.frames, 20);
  assert.equal(ordinary.postReceiptEngineMs.p50, 3);
  assert.equal(ordinary.snapshotMs, undefined);
  assert.equal(summarizeCompletedDrag(sample(true)).snapshotMs.p50, 2);
});
test('rejects stale engine state, absent affected connections and missing native draws', () => {
  for (const change of [
    (c) => {
      c.steps[0].result.frames[0].view = {
        ...c.steps[0].result.frames[0].view,
        x: 0,
      };
    },
    (c) => {
      c.steps[0].result.frames[0].data.connections = [];
    },
    (c) => {
      c.steps[0].result.frames[0].data.native = {
        ...c.steps[0].result.frames[0].data.native,
        drawcalls: 0,
      };
    },
    (c) => {
      c.steps[0].result.frames[0].data.connections[0].end.x += 1;
    },
  ]) {
    const c = sample();
    change(c);
    assert.throws(() => summarizeCompletedDrag(c));
  }
});
test('retains full straddled engine duration and rejects inconsistent clocks', () => {
  const c = sample();
  c.steps[0].result.frames[0].startedAt = 0;
  c.steps[0].result.frames[0].elapsed = 5;
  const s = summarizeCompletedDrag(c);
  assert.equal(s.straddledFrames, 1);
  assert.equal(s.rows[0].engineMs, 5);
  c.steps[0].result.frames[0].elapsed = 2;
  assert.throws(() => summarizeCompletedDrag(c));
});
test('rejects synthetic or incomplete trajectories and invalid teardown/dirty sources', () => {
  for (const change of [
    (c) => {
      c.steps[0].result.input.isTrusted = false;
    },
    (c) => {
      c.steps.pop();
    },
    (c) => {
      c.cancelledPending = false;
    },
    (c) => {
      c.trustControlDocumentSame = false;
    },
  ]) {
    const c = sample();
    change(c);
    assert.throws(() => summarizeCompletedDrag(c));
  }
  assert.throws(() =>
    summarizeCompletedDrag({
      source: { dirty: true, head: 'a', tree: 'b' },
      capture: sample(),
    }),
  );
});
test('rejects hidden profiling, missing snapshots and unrelated pre-input commits', () => {
  const c = sample(true);
  delete c.steps[0].result.frames[0].data.phases['history.elements'];
  assert.throws(() => summarizeCompletedDrag(c));
  assert.throws(() =>
    summarizeCompletedDrag({ ...sample(true), profiled: false }),
  );
  const d = sample(true);
  d.steps[0].result.receivedAt = 6;
  assert.throws(() => summarizeCompletedDrag(d));
});

test('separates pre-input idle engine duration from the received-input cohort', () => {
  const c = sample();
  const original = c.steps[0].result.frames[0];
  const before = structuredClone(original);
  Object.assign(before, {
    startedAt: 0,
    completedAt: 0.5,
    observedAt: 0.6,
    elapsed: 0.5,
    observationMs: 0.1,
  });
  before.data.native = Object.fromEntries(
    Object.keys(before.data.native).map((k) => [k, 0]),
  );
  c.steps[0].result.frames.unshift(before);
  const summary = summarizeCompletedDrag(c);
  assert.equal(summary.preInputFrames, 1);
  assert.equal(summary.rows[0].preInputMs, 0.5);
  assert.equal(summary.rows[0].engineMs, 3);
});

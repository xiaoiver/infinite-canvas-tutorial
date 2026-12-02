import assert from 'node:assert/strict';
const finite = (x) => Number.isFinite(x) && x >= 0;
const close = (a, b, epsilon = 1e-3) =>
  Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= epsilon;
const stats = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  assert(sorted.length > 0 && sorted.every(finite));
  return {
    count: sorted.length,
    p50: sorted[Math.ceil(sorted.length * 0.5) - 1],
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
    total: sorted.reduce((a, b) => a + b, 0),
  };
};
const nativeKeys = [
  'bufferCreates',
  'bufferDeletes',
  'bufferAllocations',
  'drawcalls',
  'indices',
  'arrayVertices',
  'bufferUploads',
  'bufferBytes',
  'uniformUploads',
  'uniformBytes',
];
/** A serialized, completed-edit diagnostic; not continuous-pointer latency or FPS. */
export function summarizeCompletedDrag(capture) {
  if (capture.source) {
    assert.equal(capture.source.dirty, false, 'Uncommitted measurement source');
    assert.equal(typeof capture.source.head, 'string');
    assert.equal(typeof capture.source.tree, 'string');
  }
  const c = capture.capture ?? capture;
  assert.equal(typeof c.profiled, 'boolean');
  assert.equal(c.mode, 'completed-workflow-drag');
  assert([24, 2400].includes(c.count));
  assert.equal(c.completed, true);
  assert.equal(c.teardown, true);
  assert.equal(c.cancelledPending, true);
  assert.equal(c.trustControl, 'Trusted input required');
  assert.equal(c.retiredRejected, true);
  assert(
    Number.isSafeInteger(c.retirement.framesBefore) &&
      c.retirement.framesBefore >= 0,
  );
  assert.equal(c.retirement.framesAfter, c.retirement.framesBefore);
  assert.equal(c.retirement.ready, false);
  assert.equal(c.trustControlDocumentSame, true);
  assert.equal(c.legacyRejected, true);
  assert.equal(c.validation.length, 2);
  assert(c.validation.every((v) => v.errors.length === 0));
  assert.equal(c.initial.webglError, 0);
  assert.equal(c.final.webglError, 0);
  assert.equal(c.initial.count, c.count * 2 + 1);
  assert.equal(c.final.count, c.initial.count);
  assert.deepEqual(c.initial.view, c.final.view);
  assert.equal(typeof c.target.id, 'string');
  const origin = c.origin;
  assert(Number.isFinite(origin.camera.zoom) && origin.camera.zoom > 0);
  assert(origin.input.isTrusted && origin.input.buttons === 1);
  assert(
    close(origin.position.x, c.target.x) &&
      close(origin.position.y, c.target.y),
  );
  const progress = [
    ...Array.from({ length: 10 }, (_, i) => i + 1),
    ...Array.from({ length: 10 }, (_, i) => 9 - i),
  ];
  assert.equal(c.steps.length, progress.length);
  const rows = [];
  for (const [i, step] of c.steps.entries()) {
    assert.equal(step.progress, progress[i]);
    const r = step.result,
      input = r.input;
    assert(
      input.isTrusted &&
        input.buttons === 1 &&
        input.pointerId === origin.input.pointerId,
    );
    assert(finite(r.receivedAt));
    assert(close(input.clientX - origin.input.clientX, step.progress * 6, 1));
    assert(close(input.clientY - origin.input.clientY, step.progress * 2, 1));
    const expected = {
      x: Math.fround(
        origin.position.x +
          (input.clientX - origin.input.clientX) / origin.camera.zoom,
      ),
      y: Math.fround(
        origin.position.y +
          (input.clientY - origin.input.clientY) / origin.camera.zoom,
      ),
    };
    assert(
      close(r.requested.x, expected.x) && close(r.requested.y, expected.y),
    );
    assert(r.frames.length > 0);
    let last = -Infinity;
    const native = Object.fromEntries(nativeKeys.map((k) => [k, 0]));
    let preInput = 0,
      preInputMs = 0,
      engineMs = 0,
      straddled = 0,
      snapshotCalls = 0,
      snapshotMs = 0;
    for (const f of r.frames) {
      assert(
        [
          f.startedAt,
          f.completedAt,
          f.observedAt,
          f.elapsed,
          f.observationMs,
        ].every(finite),
      );
      assert(
        f.startedAt >= last &&
          f.startedAt <= f.completedAt &&
          f.completedAt <= f.observedAt,
      );
      assert(close(f.elapsed, f.completedAt - f.startedAt, 1e-4));
      assert(close(f.observationMs, f.observedAt - f.completedAt, 1e-4));
      last = f.completedAt;
      assert.equal(f.data.state.count, c.initial.count);
      assert.equal(!!f.data.phases, c.profiled);
      for (const k of nativeKeys)
        assert(Number.isSafeInteger(f.data.native[k]) && f.data.native[k] >= 0);
      const connections = f.data.connections.filter(
        (e) => e.fromId === c.target.id || e.toId === c.target.id,
      );
      assert(connections.length > 0, 'Missing affected connections');
      for (const e of connections) {
        assert(
          Math.hypot(e.start.x - e.sourcePort.x, e.start.y - e.sourcePort.y) <
            0.05,
        );
        assert(
          Math.hypot(e.end.x - e.targetPort.x, e.end.y - e.targetPort.y) < 0.05,
        );
      }
      const history = f.data.phases?.['history.elements'];
      if (history) {
        assert(
          Number.isSafeInteger(history.calls) &&
            history.calls >= 0 &&
            finite(history.exclusiveMs),
        );
        assert(history.exclusiveMs <= f.elapsed + 1e-3);
      }
      if (f.completedAt < r.receivedAt) {
        preInput++;
        preInputMs += f.elapsed;
        assert(!history?.calls, 'Unrelated history work before native input');
      } else {
        engineMs += f.elapsed;
        if (f.startedAt < r.receivedAt) straddled++;
        for (const k of nativeKeys) native[k] += f.data.native[k];
        snapshotCalls += history?.calls ?? 0;
        snapshotMs += history?.exclusiveMs ?? 0;
      }
    }
    const tail = r.frames.at(-1);
    assert(
      close(tail.view.x, expected.x) && close(tail.view.y, expected.y),
      'Stale derived node',
    );
    assert(
      close(tail.view.cameraX, Math.fround(origin.camera.x), 1e-4) &&
        close(tail.view.cameraY, Math.fround(origin.camera.y), 1e-4),
    );
    assert(
      close(
        tail.view.zoom,
        origin.camera.zoom,
        1e-6 * Math.max(1, origin.camera.zoom),
      ),
    );
    assert(tail.data.native.drawcalls > 0, 'No matched native submission');
    assert(close(r.inputToFrameMs, tail.completedAt - r.receivedAt, 1e-4));
    assert(
      finite(r.inputToResultMs) &&
        r.inputToResultMs >= tail.observedAt - r.receivedAt - 1e-4,
    );
    assert.equal(snapshotCalls, c.profiled ? 1 : 0);
    rows.push({
      sequence: i + 1,
      progress: step.progress,
      frames: r.frames.length,
      preInput,
      preInputMs,
      straddled,
      engineMs,
      matchedEngineMs: tail.elapsed,
      inputToFrameMs: r.inputToFrameMs,
      observationMs: r.frames.reduce((sum, f) => sum + f.observationMs, 0),
      snapshotCalls,
      snapshotMs,
      native,
    });
  }
  return {
    boundary:
      'Whole engine executions completing after receipt; straddled executions include pre-input work',
    mode: c.mode,
    count: c.count,
    profiled: c.profiled,
    commands: rows.length,
    actualVisible: c.initial.visible,
    allocatedBufferBytesBefore: c.initial.allocatedBufferBytes,
    allocatedBufferBytesAfter: c.final.allocatedBufferBytes,
    resourcesBefore: c.initial.resources,
    resourcesAfter: c.final.resources,
    frames: rows.reduce((sum, r) => sum + r.frames, 0),
    preInputFrames: rows.reduce((sum, r) => sum + r.preInput, 0),
    straddledFrames: rows.reduce((sum, r) => sum + r.straddled, 0),
    postReceiptEngineMs: stats(rows.map((r) => r.engineMs)),
    matchedEngineMs: stats(rows.map((r) => r.matchedEngineMs)),
    inputToFrameMs: stats(rows.map((r) => r.inputToFrameMs)),
    observationMs: stats(rows.map((r) => r.observationMs)),
    snapshotMs: c.profiled ? stats(rows.map((r) => r.snapshotMs)) : undefined,
    nativeTotals: Object.fromEntries(
      nativeKeys.map((k) => [k, rows.reduce((sum, r) => sum + r.native[k], 0)]),
    ),
    rows,
  };
}

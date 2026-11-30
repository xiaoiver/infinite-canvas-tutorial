import assert from 'node:assert/strict';

export function auxiliaryPaintMode(env = process.env) {
  const condition = env.WORKFLOW_AUXILIARY_PAINT;
  if (!condition) return undefined;
  assert(
    ['normal', 'freeze'].includes(condition),
    'Use auxiliary normal or freeze',
  );
  for (const key of [
    'CAMERA_TIMELINE_DIR',
    'CAMERA_TIMELINE_MODE',
    'WORKFLOW_COMPOSITION_CONDITION',
    'DRAWING_BUFFER_PRESERVE',
    'CAMERA_PHASES',
    'STROKE_UPLOAD_DIAGNOSTIC',
    'STROKE_TEXTURE_BENCH',
  ])
    assert(!env[key], 'Auxiliary paint requires a separate capture');
  return condition;
}
const keys = ['clearRect', 'fillRect', 'strokeRect', 'stroke'];
function checkSnapshot(s, condition, disposed) {
  assert.equal(s?.condition, condition);
  assert.equal(s.disposed, disposed);
  assert.deepEqual(
    s.targets.map((t) => t.id),
    ['minimap', 'sparkline'],
  );
  for (const t of s.targets) {
    assert(Number.isInteger(t.width) && t.width > 0);
    assert(Number.isInteger(t.height) && t.height > 0);
    assert.equal(t.restored, disposed);
    assert.deepEqual(Object.keys(t.methods), keys);
    for (const c of Object.values(t.methods)) {
      for (const key of ['observed', 'forwarded', 'blocked'])
        assert(Number.isSafeInteger(c[key]) && c[key] >= 0);
      assert.equal(c.observed, c.forwarded + c.blocked);
      assert.equal(condition === 'normal' ? c.blocked : c.forwarded, 0);
    }
  }
}
export function qualifyAuxiliaryPaint(c) {
  const a = c.auxiliaryPaint;
  assert(
    c.viewport &&
      Number.isFinite(c.viewport.width) &&
      c.viewport.width > 0 &&
      Number.isFinite(c.viewport.height) &&
      c.viewport.height > 0 &&
      Number.isFinite(c.dpr) &&
      c.dpr > 0,
    'Missing viewport/DPR',
  );
  assert(
    a && ['normal', 'freeze'].includes(a.condition),
    'Missing auxiliary scope',
  );
  assert(
    ['webgl', 'webgl2'].includes(a.graphicsBefore?.api),
    'Missing graphics identity',
  );
  assert(
    a.graphicsBefore.renderer &&
      a.graphicsBefore.version &&
      a.graphicsBefore.attributes,
  );
  assert.deepEqual(
    a.graphicsBefore,
    a.graphicsAfter,
    'Graphics identity changed',
  );
  assert.equal(
    a.graphicsBefore.overrideAttempts,
    undefined,
    'Unexpected context override',
  );
  checkSnapshot(a.initial, a.condition, false);
  checkSnapshot(a.final, a.condition, true);
  for (const t of a.initial.targets)
    for (const c of Object.values(t.methods))
      assert.equal(c.observed, 0, 'Initial auxiliary counters are not empty');
  let previous = a.initial;
  const deltas = [];
  for (const g of c.gestures) {
    checkSnapshot(g.auxiliaryBefore, a.condition, false);
    checkSnapshot(g.auxiliaryAfter, a.condition, false);
    const counts = {};
    for (const [i, t] of a.initial.targets.entries()) {
      for (const sample of [g.auxiliaryBefore, g.auxiliaryAfter, a.final])
        assert.deepEqual(
          [sample.targets[i].width, sample.targets[i].height],
          [t.width, t.height],
          'Auxiliary dimensions changed',
        );
      counts[t.id] = {};
      for (const key of keys) {
        const before = g.auxiliaryBefore.targets[i].methods[key];
        const after = g.auxiliaryAfter.targets[i].methods[key];
        for (const k of ['observed', 'forwarded', 'blocked']) {
          assert(
            before[k] >= previous.targets[i].methods[key][k],
            'Counter went backwards',
          );
          assert(after[k] >= before[k], 'Counter went backwards');
          assert(
            a.final.targets[i].methods[key][k] >= after[k],
            'Final counter went backwards',
          );
        }
        counts[t.id][key] = after.observed - before.observed;
      }
    }
    deltas.push(counts);
    previous = g.auxiliaryAfter;
  }
  const observed = (id) =>
    deltas.reduce(
      (n, d) => n + Object.values(d[id]).reduce((a, b) => a + b, 0),
      0,
    );
  // Small portability runs may finish a gesture between UI refreshes.
  if (c.count === 2400) {
    assert(observed('minimap') > 0, 'No timed minimap paint observed');
    assert(observed('sparkline') > 0, 'No timed sparkline paint observed');
  }
  return {
    condition: a.condition,
    timedPaintCalls: {
      minimap: observed('minimap'),
      sparkline: observed('sparkline'),
    },
    restored: true,
  };
}

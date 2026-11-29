import test from 'node:test';
import assert from 'node:assert/strict';
import { auxiliaryPaintMode } from '../../scripts/workflow-auxiliary-tools.mjs';
import {
  summarizeWorkflowAuxiliaryPaint,
  summarizeWorkflowContinuous,
  compareWorkflowAuxiliaryPaint,
} from '../../scripts/workflow-continuous-tools.mjs';
import { makeContinuousGesture } from './helpers/continuous-fixture.mjs';
const methods = ['clearRect', 'fillRect', 'strokeRect', 'stroke'];
const snapshot = (condition, n, disposed = false) => ({
  condition,
  disposed,
  targets: ['minimap', 'sparkline'].map((id) => ({
    id,
    width: 20,
    height: 20,
    restored: disposed,
    methods: Object.fromEntries(
      methods.map((key) => [
        key,
        {
          observed: n,
          forwarded: condition === 'normal' ? n : 0,
          blocked: condition === 'freeze' ? n : 0,
        },
      ]),
    ),
  })),
});
function make(condition = 'normal') {
  const graphics = {
    api: 'webgl2',
    renderer: 'test',
    version: 'test',
    attributes: { alpha: true },
  };
  return {
    schema: 1,
    mode: 'continuous-input-auxiliary-paint',
    workload: 'workflow-continuous-wheel',
    count: 24,
    viewport: { width: 800, height: 600 },
    dpr: 1,
    commandCount: 8,
    cadenceMs: 16,
    browser: 'test',
    node: 'test',
    source: { head: 'a'.repeat(40), tree: 'b'.repeat(40), dirty: false },
    documentSame: true,
    teardown: 'passed',
    auxiliaryPaint: {
      condition,
      graphicsBefore: graphics,
      graphicsAfter: structuredClone(graphics),
      initial: snapshot(condition, 0),
      final: snapshot(condition, 8, true),
    },
    gestures: [
      [0, 'in'],
      [0, 'out'],
      [1, 'in'],
      [1, 'out'],
    ].map(([round, direction], i) => ({
      ...makeContinuousGesture(direction === 'in' ? -20 : 20, 8),
      round,
      direction,
      auxiliaryBefore: snapshot(condition, i * 2),
      auxiliaryAfter: snapshot(condition, i * 2 + 1),
    })),
  };
}
test('auxiliary capture preserves ordinary prefix/GPU/source qualification and its own scope', () => {
  for (const condition of ['normal', 'freeze']) {
    const c = make(condition),
      s = summarizeWorkflowAuxiliaryPaint(c);
    assert.equal(s.mode, c.mode);
    assert.equal(s.auxiliary.condition, condition);
    assert.equal(s.auxiliary.timedPaintCalls.minimap, 16);
    assert.equal(s.gestures.length, 4);
    assert.throws(() => summarizeWorkflowContinuous(c));
    c.mode = 'continuous-input';
    assert.throws(() => summarizeWorkflowContinuous(c));
    delete c.auxiliaryPaint;
    assert.throws(() => summarizeWorkflowContinuous(c));
  }
});
test('rejects missing restoration, changed dimensions/graphics, invalid counts and hidden GPU errors', () => {
  for (const change of [
    (c) => (c.auxiliaryPaint.final.disposed = false),
    (c) => (c.auxiliaryPaint.final.targets[0].restored = false),
    (c) => (c.auxiliaryPaint.initial.targets[0].methods.stroke.observed = 1),
    (c) => delete c.auxiliaryPaint.graphicsBefore,
    (c) => (c.auxiliaryPaint.graphicsAfter.renderer = 'different'),
    (c) => (c.auxiliaryPaint.graphicsBefore.overrideAttempts = 1),
    (c) => c.gestures[0].auxiliaryAfter.targets[0].width++,
    (c) => (c.gestures[0].auxiliaryAfter.targets[0].methods.stroke.blocked = 1),
    (c) =>
      (c.gestures[1].auxiliaryBefore.targets[0].methods.stroke.observed = 0),
    (c) => delete c.gestures[0].auxiliaryBefore,
    (c) => c.gestures[0].validationAfter.errors.push(1280),
    (c) => (c.source.dirty = true),
    (c) => (c.teardown = 'pending'),
  ]) {
    const c = make();
    change(c);
    assert.throws(() => summarizeWorkflowAuxiliaryPaint(c));
  }
});
test('requires timed paint for 2400-node conclusions and labels short portability observations', () => {
  const c = make('freeze');
  c.auxiliaryPaint.final = snapshot('freeze', 0, true);
  for (const g of c.gestures)
    g.auxiliaryBefore = g.auxiliaryAfter = snapshot('freeze', 0);
  assert.equal(
    summarizeWorkflowAuxiliaryPaint(c).auxiliary.timedPaintCalls.minimap,
    0,
  );
  c.count = 2400;
  assert.throws(
    () => summarizeWorkflowAuxiliaryPaint(c),
    /No timed minimap paint/,
  );
});
test('experimental mode rejects unknown conditions and mixed observers', () => {
  assert.equal(auxiliaryPaintMode({}), undefined);
  for (const condition of ['normal', 'freeze'])
    assert.equal(
      auxiliaryPaintMode({ WORKFLOW_AUXILIARY_PAINT: condition }),
      condition,
    );
  assert.throws(() =>
    auxiliaryPaintMode({ WORKFLOW_AUXILIARY_PAINT: 'other' }),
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
    assert.throws(() =>
      auxiliaryPaintMode({ WORKFLOW_AUXILIARY_PAINT: 'normal', [key]: '1' }),
    );
});

test('condition comparison requires matching source, graphics, protocol and endpoints', () => {
  assert.equal(
    compareWorkflowAuxiliaryPaint(make(), make('freeze')).mode,
    'continuous-input-auxiliary-paint',
  );
  for (const change of [
    (c) => (c.source.head = 'c'.repeat(40)),
    (c) => c.viewport.width++,
    (c) => {
      c.auxiliaryPaint.graphicsBefore.renderer = 'other';
      c.auxiliaryPaint.graphicsAfter.renderer = 'other';
    },
    (c) => (c.gestures[0].stream.final.state.visible.cards = 23),
    (c) => {
      for (const s of [
        c.auxiliaryPaint.initial,
        c.auxiliaryPaint.final,
        ...c.gestures.flatMap((g) => [g.auxiliaryBefore, g.auxiliaryAfter]),
      ])
        s.targets[0].width++;
    },
    (c) => {
      for (const g of c.gestures) {
        g.initial.view.x++;
        g.stream.initial.x++;
        for (const [i, e] of g.stream.events.entries()) {
          e.requested.x++;
          g.stream.frames[i].view.x = Math.fround(e.requested.x);
        }
        g.stream.final.uiView.x++;
      }
      // A valid standalone translated trace must still fail cross-condition comparison.
      summarizeWorkflowAuxiliaryPaint(c);
    },
  ]) {
    const c = make('freeze');
    change(c);
    assert.throws(() => compareWorkflowAuxiliaryPaint(make(), c));
  }
});

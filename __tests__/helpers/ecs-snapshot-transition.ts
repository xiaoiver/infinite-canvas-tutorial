import type { API, SerializedNode } from '../../packages/ecs/src';
import type { ObservedAppState } from '../../packages/ecs/src/history/ObservedAppState';
import { Snapshot } from '../../packages/ecs/src/history/Snapshot';
import {
  unchangedSnapshotCandidate,
  compareSnapshotTransition,
  snapshotTransitionSignature,
  type SnapshotFactory,
  type SnapshotTransitionSignature,
} from './snapshot-transition';

type Factory = SnapshotFactory<
  string,
  SerializedNode,
  ObservedAppState,
  Snapshot
>;
export type ApiTransitionReport = {
  runtimeEligible: false;
  status: 'matched' | 'mismatch' | 'unsupported' | 'factory-error';
  kind?: 'reuse' | 'stable-omission';
  deliveredCandidate: boolean;
  mismatches?: string[];
  actual?: SnapshotTransitionSignature<string>;
};
let observing = false;

/** Node fixture only. Even gated delivery always executes the original oracle. */
export function observeApiSnapshotTransitions(
  apis: API[],
  api: API,
  options: {
    useCandidateForTests?: boolean;
    createSnapshot?: Factory;
  } = {},
) {
  if (observing)
    throw new Error('Only one snapshot-transition observer may be installed');
  if (!apis.includes(api) || new Set(apis).size !== apis.length)
    throw new Error('Provide distinct canvases including the observed API');
  const original = Snapshot.prototype.maybeClone;
  const originals = apis.map((canvas) => ({
    canvas,
    record: canvas.record,
    descriptor: Object.getOwnPropertyDescriptor(canvas, 'record'),
  }));
  const reports: ApiTransitionReport[] = [];
  const create: Factory =
    options.createSnapshot ??
    ((elements, state, meta) =>
      Reflect.construct(Snapshot, [elements, state, meta]) as Snapshot);
  const deliver = options.useCandidateForTests === true;
  let active: API | undefined,
    disposed = false;
  Snapshot.prototype.maybeClone = function (source, state) {
    // Run first, preserving the original result/exception before diagnostics.
    const actual = original.call(this, source, state);
    if (disposed || active !== api || !source) return actual;
    let candidate;
    try {
      candidate = unchangedSnapshotCandidate(this, source, create);
    } catch {
      if (!disposed)
        reports.push({
          runtimeEligible: false,
          status: 'factory-error',
          deliveredCandidate: false,
          actual: snapshotTransitionSignature(this, actual),
        });
      return actual;
    }
    if (disposed) return actual;
    if (!candidate) {
      reports.push({
        runtimeEligible: false,
        status: 'unsupported',
        deliveredCandidate: false,
        actual: snapshotTransitionSignature(this, actual),
      });
      return actual;
    }
    const checked = compareSnapshotTransition(this, candidate.snapshot, actual);
    const useCandidate = deliver && checked.equal;
    reports.push({
      runtimeEligible: false,
      status: checked.equal ? 'matched' : 'mismatch',
      kind: candidate.kind,
      mismatches: checked.mismatches,
      deliveredCandidate: useCandidate,
      actual: snapshotTransitionSignature(this, actual),
    });
    return useCandidate ? candidate.snapshot : actual;
  };
  for (const { canvas, record } of originals) {
    canvas.record = function (...args) {
      const previous = active;
      active = canvas;
      try {
        return record.apply(this, args);
      } finally {
        active = previous;
      }
    };
  }
  observing = true;
  return {
    reports,
    dispose() {
      if (disposed) return;
      disposed = true;
      observing = false;
      Snapshot.prototype.maybeClone = original;
      for (const { canvas, descriptor } of originals) {
        if (descriptor) Object.defineProperty(canvas, 'record', descriptor);
        else Reflect.deleteProperty(canvas, 'record');
      }
    },
  };
}

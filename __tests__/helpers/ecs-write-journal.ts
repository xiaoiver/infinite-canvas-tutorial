import type { API, SerializedNode } from '../../packages/ecs/src';
import {
  observeAppState,
  type ObservedAppState,
} from '../../packages/ecs/src/history/ObservedAppState';
import { Snapshot } from '../../packages/ecs/src/history/Snapshot';
import {
  OwnedWriteJournal,
  type WriteJournalReport,
} from './owned-write-journal';

let observing = false;

/** Observe one real API's record boundaries; other canvases remain independent. */
export function observeApiWriteJournal(
  apis: API[],
  api: API,
  options: { appState?: boolean; generatedDeletions?: boolean } = {},
) {
  if (observing)
    throw new Error('Only one API write-journal observer may be installed');
  if (!apis.includes(api) || new Set(apis).size !== apis.length)
    throw new Error('Provide distinct canvases including the observed API');
  const adapter = {
    empty: () => Snapshot.empty(),
    compare: (
      previous: Snapshot,
      nodes: Map<string, SerializedNode>,
      state: ObservedAppState | undefined,
    ) => previous.maybeClone(nodes, state),
    admits: (key: string, node: SerializedNode) =>
      Object.hasOwn(node, 'id') && node.id === key,
  };
  let journal = new OwnedWriteJournal(
    adapter,
    new Map(api.getNodes().map((node) => [node.id, node])),
  );
  let primed = false;
  const reports: WriteJournalReport<string>[] = [];
  const originalCompare = Snapshot.prototype.maybeClone;
  const originals = apis.map((canvas) => ({
    canvas,
    record: canvas.record,
    descriptor: Object.getOwnPropertyDescriptor(canvas, 'record'),
  }));
  let active: API | undefined;
  let checking = false;
  let disposed = false;
  const compare: typeof originalCompare = function (nodes, state) {
    // Run the real comparator first; never replace its result with the mirror.
    let actual: Snapshot;
    try {
      actual = originalCompare.call(this, nodes, state);
    } catch (error) {
      if (active === api && !checking && !disposed)
        journal.invalidate('baseline-error');
      throw error;
    }
    if (active === api && !checking && nodes) {
      checking = true;
      try {
        if (!primed) {
          journal.dispose();
          journal = new OwnedWriteJournal(
            adapter,
            nodes,
            actual.elements,
            options.appState ? { previous: actual.appState } : undefined,
            { generatedDeletions: options.generatedDeletions },
          );
          primed = true;
          reports.push({
            runtimeEligible: false,
            mode: 'full-scan',
            reasons: ['unchecked-baseline-bootstrap'],
          });
        } else reports.push(journal.observe(actual, nodes, this));
      } finally {
        checking = false;
      }
    }
    return actual;
  };
  const stopHistory = api.onBeforeHistoryChange(() =>
    journal.invalidate('history'),
  );
  observing = true;
  Snapshot.prototype.maybeClone = compare;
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
  return {
    get journal() {
      return journal;
    },
    reports,
    // Capture complete normalized records for the command's declared IDs.
    // Reading the entire source to discover changes would make this test vacuous.
    capture(ids: string[]) {
      if (disposed) throw new Error('Retired API write-journal observer');
      if (!primed)
        throw new Error('Prime the observer with an explicit no-op baseline');
      for (const id of ids) {
        const node = api.getNodeById(id);
        if (node) journal.write(new Map([[id, node]]));
        else journal.remove([id]);
      }
    },
    captureAppState() {
      if (disposed) throw new Error('Retired API write-journal observer');
      if (!primed || !options.appState)
        throw new Error('Enable and prime the app-state model');
      journal.setOwnedAppState(observeAppState(api.getAppState()));
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      observing = false;
      stopHistory();
      Snapshot.prototype.maybeClone = originalCompare;
      for (const { canvas, descriptor } of originals) {
        if (descriptor) Object.defineProperty(canvas, 'record', descriptor);
        else Reflect.deleteProperty(canvas, 'record');
      }
      journal.dispose();
    },
  };
}

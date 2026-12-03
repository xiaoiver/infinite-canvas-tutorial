import {
  Rect,
  type API,
  type SerializedNode,
  type RectSerializedNode,
} from '../../packages/ecs/src';
import { Snapshot } from '../../packages/ecs/src/history/Snapshot';
import { createDocumentWorld } from '../helpers/ecs-document';
import { observeApiSnapshotTransitions } from '../helpers/ecs-snapshot-transition';

const rect = (id: string): SerializedNode => ({
  id,
  type: 'rect',
  x: 0,
  y: 0,
  width: 40,
  height: 30,
  zIndex: 0,
  fills: [{ type: 'solid', value: 'red' }],
});
let world: Awaited<ReturnType<typeof createDocumentWorld>>,
  api: API,
  control: API;
let observer: ReturnType<typeof observeApiSnapshotTransitions>;
let disposers: (() => void)[];
const signals = new Map<API, unknown[]>();
beforeAll(async () => {
  world = await createDocumentWorld(2);
  [api, control] = world.apis;
});
beforeEach(async () => {
  await world.reset(api, [rect('a'), rect('b'), rect('c')]);
  await world.reset(control, [rect('a'), rect('b'), rect('c')]);
  disposers = [];
  signals.clear();
  for (const canvas of world.apis) {
    signals.set(canvas, []);
    disposers.push(
      canvas.subscribe((snapshot, changed) =>
        signals.get(canvas)!.push({
          ...changed,
          ids: snapshot.nodes.map((node) => node.id),
          filter: snapshot.appState.filter,
        }),
      ),
    );
  }
  observer = observeApiSnapshotTransitions(world.apis, api, {
    useCandidateForTests: true,
  });
});
afterEach(() => {
  observer.dispose();
  disposers.forEach((dispose) => dispose());
});
afterAll(async () => {
  await world?.dispose();
});
const last = () => observer.reports.at(-1)!;
async function both(
  update: (editor: API) => void,
  capture: 'IMMEDIATELY' | 'NEVER' = 'IMMEDIATELY',
) {
  await world.edit(api, update, capture);
  await world.edit(control, update, capture);
}
async function deleted() {
  await both((editor) => editor.deleteNodesById(['b']));
  signals.get(api)!.length = 0;
  signals.get(control)!.length = 0;
}
function parity() {
  expect(signals.get(api)).toEqual(signals.get(control));
  expect(api.getHistoryState()).toEqual(control.getHistoryState());
}

it('preserves true no-op reuse and emits no new notifications', async () => {
  await both(() => {}, 'NEVER');
  expect(last()).toMatchObject({
    status: 'matched',
    kind: 'reuse',
    deliveredCandidate: true,
    runtimeEligible: false,
    actual: { snapshotReused: true, elementsReused: true },
  });
  expect(signals.get(api)).toHaveLength(0);
  parity();
});
it('delivers a fully matched fresh omission Snapshot and preserves NEVER commit notifications', async () => {
  await deleted();
  expect(last().status).toBe('unsupported');
  await both(() => {}, 'NEVER');
  expect(last()).toMatchObject({
    status: 'matched',
    kind: 'stable-omission',
    deliveredCandidate: true,
    runtimeEligible: false,
    actual: {
      snapshotReused: false,
      elementsReused: false,
      appStateReused: true,
      reusedRecordKeys: ['a', 'b', 'c'],
      meta: { didElementsChange: true, didAppStateChange: false },
    },
  });
  expect(signals.get(api)!.length).toBeGreaterThan(0);
  parity();
  expect(api.getNodeIds()).toEqual(['a', 'c']);
  expect(api.exportIcDocument().elements.map((node) => node.id)).toEqual([
    'a',
    'c',
  ]);
});
it('preserves IMMEDIATELY no-op omission signals without introducing a history increment', async () => {
  await deleted();
  const before = api.getHistoryState();
  await both(() => {});
  expect(last()).toMatchObject({
    status: 'matched',
    kind: 'stable-omission',
    deliveredCandidate: true,
  });
  expect(api.getHistoryState()).toEqual(before);
  parity();
});
it('observes a matching transition by default without delivering its candidate', async () => {
  await deleted();
  observer.dispose();
  observer = observeApiSnapshotTransitions(world.apis, api);
  await both(() => {}, 'NEVER');
  expect(last()).toMatchObject({
    status: 'matched',
    kind: 'stable-omission',
    deliveredCandidate: false,
    runtimeEligible: false,
  });
  parity();
});
it('rejects an unchanged hypothesis for a real node edit and keeps the actual component/history', async () => {
  await deleted();
  await both((editor) =>
    editor.updateNode(editor.getNodeById('a'), { width: 90 }),
  );
  expect(last()).toMatchObject({
    status: 'mismatch',
    deliveredCandidate: false,
    mismatches: expect.arrayContaining(['record-identity']),
  });
  expect(api.getEntity('a').read(Rect).width).toBe(90);
  parity();
});
it('rejects retained nested document writes captured by a no-op edit', async () => {
  await deleted();
  for (const canvas of world.apis)
    (
      (canvas.getNodeById('a') as RectSerializedNode).fills[0] as {
        value: string;
      }
    ).value = 'blue';
  await both(() => {});
  expect(last()).toMatchObject({
    status: 'mismatch',
    deliveredCandidate: false,
  });
  parity();
  expect(
    api.exportIcDocument().elements.find((node) => node.id === 'a'),
  ).toMatchObject({ fills: [{ value: 'blue' }] });
});
it('rejects an unchanged-state hypothesis and preserves state undo/redo', async () => {
  await deleted();
  await both((editor) => editor.setAppState({ filter: 'blur(1px)' }));
  expect(last()).toMatchObject({
    status: 'mismatch',
    deliveredCandidate: false,
    mismatches: expect.arrayContaining(['app-state-identity']),
  });
  parity();
  await world.history(api, 'undo');
  await world.history(control, 'undo');
  expect(api.getAppState().filter).toBe('');
  parity();
  await world.history(api, 'redo');
  await world.history(control, 'redo');
  expect(api.getAppState().filter).toBe('blur(1px)');
  parity();
});
it('keeps the original notification when a proposed factory has the wrong flags', async () => {
  await deleted();
  observer.dispose();
  observer = observeApiSnapshotTransitions(world.apis, api, {
    useCandidateForTests: true,
    createSnapshot: (elements, state, meta) =>
      Reflect.construct(Snapshot, [
        elements,
        state,
        { ...meta, didElementsChange: false },
      ]) as Snapshot,
  });
  await both(() => {}, 'NEVER');
  expect(last()).toMatchObject({
    status: 'mismatch',
    deliveredCandidate: false,
    mismatches: expect.arrayContaining(['metadata']),
  });
  expect(signals.get(api)!.length).toBeGreaterThan(0);
  parity();
});
it('preserves an original getter error before calling a failing candidate factory', async () => {
  await deleted();
  observer.dispose();
  const createSnapshot = jest.fn(() => {
    throw new Error('candidate failure');
  });
  observer = observeApiSnapshotTransitions(world.apis, api, {
    useCandidateForTests: true,
    createSnapshot,
  });
  const error = new Error('original getter');
  Object.defineProperty(api.getNodeById('a'), 'transitionExtra', {
    enumerable: true,
    configurable: true,
    get() {
      throw error;
    },
  });
  await expect(world.edit(api, () => {})).rejects.toBe(error);
  expect(createSnapshot).not.toHaveBeenCalled();
  Reflect.deleteProperty(api.getNodeById('a'), 'transitionExtra');
  await world.edit(api, () => {}, 'NEVER');
  expect(last()).toMatchObject({
    status: 'factory-error',
    deliveredCandidate: false,
  });
  expect(api.getNodeIds()).toEqual(['a', 'c']);
});
it('scopes nested other-canvas records and restores all method descriptors on retirement', async () => {
  await deleted();
  observer.reports.length = 0;
  disposers.push(api.subscribe(() => control.record('NEVER')));
  await world.edit(api, () => {}, 'NEVER');
  expect(observer.reports).toHaveLength(1);
  expect(last()).toMatchObject({ status: 'matched', deliveredCandidate: true });
  observer.dispose();
  const count = observer.reports.length;
  expect(Object.hasOwn(api, 'record')).toBe(false);
  expect(Object.hasOwn(control, 'record')).toBe(false);
  await world.edit(api, () => {}, 'NEVER');
  expect(observer.reports).toHaveLength(count);
});
it('discards a retired factory result while allowing the already-run real baseline to commit', async () => {
  await deleted();
  observer.dispose();
  observer = observeApiSnapshotTransitions(world.apis, api, {
    useCandidateForTests: true,
    createSnapshot: (elements, state, meta) => {
      observer.dispose();
      return Reflect.construct(Snapshot, [elements, state, meta]) as Snapshot;
    },
  });
  await both(() => {}, 'NEVER');
  expect(observer.reports).toHaveLength(0);
  parity();
  expect(api.getNodeIds()).toEqual(['a', 'c']);
});

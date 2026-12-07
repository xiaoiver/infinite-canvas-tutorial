import {
  Rect,
  type API,
  type RectSerializedNode,
} from '../../packages/ecs/src';
import { Snapshot } from '../../packages/ecs/src/history/Snapshot';
import { createWorkflowCommands } from '../../examples/workflow-canvas/commands';
import { createDocumentWorld } from '../helpers/ecs-document';

const rect = (id: string, width = 40): RectSerializedNode => ({
  id,
  type: 'rect',
  x: 0,
  y: 0,
  width,
  height: 30,
  zIndex: 0,
  fills: [{ type: 'solid', value: 'red' }],
});
let world: Awaited<ReturnType<typeof createDocumentWorld>>, api: API, peer: API;
let commands: ReturnType<typeof createWorkflowCommands>;
type Transition = {
  previous: Snapshot;
  next: Snapshot;
  input: Parameters<Snapshot['maybeClone']>[0];
};
let transitions: Transition[];
beforeAll(async () => {
  world = await createDocumentWorld(2);
  [api, peer] = world.apis;
});
beforeEach(async () => {
  await world.reset(api, [rect('a'), rect('b')]);
  await world.reset(peer, [rect('peer')]);
  await world.edit(
    api,
    (editor) =>
      editor.setAppState({ variables: {} }, { replaceVariables: true }),
    'NEVER',
  );
  transitions = [];
  const compare = Snapshot.prototype.maybeClone;
  // Observe the original comparator's actual receiver and return value. There
  // is no independent mirror, candidate, normalization or replacement result.
  jest
    .spyOn(Snapshot.prototype, 'maybeClone')
    .mockImplementation(function (
      this: Snapshot,
      ...args: Parameters<Snapshot['maybeClone']>
    ) {
      const next = compare.apply(this, args);
      transitions.push({ previous: this, next, input: args[0] });
      return next;
    });
  commands = createWorkflowCommands(api);
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => world?.dispose());
async function commit(pending: Promise<boolean>) {
  const settled = pending.then(
    (value) => ({ value }),
    (error) => ({ error }),
  );
  await world.frame();
  const result = await settled;
  if ('error' in result) throw result.error;
  return result.value;
}
function onlyTransition() {
  expect(transitions).toHaveLength(1);
  return transitions[0];
}
function paint(node: RectSerializedNode) {
  return node.fills[0].value;
}

it('binds each normal command to the actual previous Store commit, while its input still borrows live records', async () => {
  const submitted = rect('a', 70);
  expect(await commit(commands.update([submitted]))).toBe(true);
  const first = onlyTransition();
  const live = api.getNodeById('a') as RectSerializedNode;
  expect(first.input!.get('a')).toBe(live);
  expect(first.next.elements.get('a')).not.toBe(live);
  expect(first.next.elements.get('a')).toEqual(live);
  expect(first.next.elements.get('a')).not.toBe(submitted);
  const previousValue = structuredClone(first.next.elements.get('a'));
  transitions.length = 0;
  expect(await commit(commands.update([]))).toBe(true);
  const unchanged = onlyTransition();
  expect(unchanged.previous).toBe(first.next);
  expect(unchanged.next).toBe(first.next);
  // Caller detachment and exact reuse do not revoke this legacy source alias.
  live.fills[0].value = 'blue';
  expect(first.next.elements.get('a')).toEqual(previousValue);
  transitions.length = 0;
  expect(await commit(commands.update([]))).toBe(true);
  const changed = onlyTransition();
  expect(changed.previous).toBe(first.next);
  expect(changed.next).not.toBe(first.next);
  expect(paint(changed.next.elements.get('a') as RectSerializedNode)).toBe(
    'blue',
  );
  expect(peer.getNodeIds()).toEqual(['peer']);
  expect(api.getHistoryState()).toEqual({ canUndo: false, canRedo: false });
});

it('captures an undeclared getter write before comparison without changing public dispatch', async () => {
  const read = api.getNodes;
  const undeclared = api.getNodeById('b') as RectSerializedNode;
  let armed = false;
  const source = jest
    .spyOn(api, 'getNodes')
    .mockImplementation(function (this: API) {
      if (armed) undeclared.fills[0].value = 'blue';
      return read.call(this);
    });
  const record = api.record;
  jest.spyOn(api, 'record').mockImplementation(function (this: API, ...args) {
    armed = true;
    try {
      return record.apply(this, args);
    } finally {
      armed = false;
    }
  });
  const pending = commands.update([rect('a', 75)]);
  expect(await commit(pending)).toBe(true);
  const transition = onlyTransition();
  expect(source).toHaveBeenCalled();
  expect(
    paint(transition.previous.elements.get('b') as RectSerializedNode),
  ).toBe('red');
  expect(paint(transition.next.elements.get('b') as RectSerializedNode)).toBe(
    'blue',
  );
  expect(api.getEntity('a').read(Rect).width).toBe(75);
  expect(paint(peer.getNodeById('peer') as RectSerializedNode)).toBe('red');
});

it('keeps a post-comparison subscriber write out of the committed snapshot and captures it at the next empty command', async () => {
  const stop = api.subscribe(({ nodes }) => {
    (
      nodes.find((node) => node.id === 'b') as RectSerializedNode
    ).fills[0].value = 'blue';
  });
  try {
    expect(await commit(commands.update([rect('a', 80)]))).toBe(true);
  } finally {
    stop();
  }
  const first = onlyTransition();
  expect(paint(first.next.elements.get('b') as RectSerializedNode)).toBe('red');
  expect(paint(api.getNodeById('b') as RectSerializedNode)).toBe('blue');
  transitions.length = 0;
  expect(await commit(commands.update([]))).toBe(true);
  const second = onlyTransition();
  expect(second.previous).toBe(first.next);
  expect(second.next).not.toBe(first.next);
  expect(second.next.elements.get('a')).toBe(first.next.elements.get('a'));
  expect(paint(second.next.elements.get('b') as RectSerializedNode)).toBe(
    'blue',
  );
  expect(paint(first.next.elements.get('b') as RectSerializedNode)).toBe('red');
});

it('keeps a stable omitted tombstone and the original fresh-commit signal without regenerating deletion metadata', async () => {
  expect(await commit(commands.remove(['a']))).toBe(true);
  const removed = onlyTransition();
  const tombstone = removed.next.elements.get('a')!;
  expect(tombstone.isDeleted).toBe(true);
  expect(tombstone.version).toBe(
    (removed.previous.elements.get('a')!.version ?? 0) + 1,
  );
  expect(api.getNodeIds()).toEqual(['b']);
  const metadata = structuredClone(tombstone);
  transitions.length = 0;
  expect(await commit(commands.update([]))).toBe(true);
  const omitted = onlyTransition();
  expect(omitted.previous).toBe(removed.next);
  expect(omitted.next).not.toBe(removed.next);
  expect(omitted.next.elements).not.toBe(removed.next.elements);
  expect(omitted.next.elements.get('a')).toBe(tombstone);
  expect(omitted.next.elements.get('a')).toEqual(metadata);
  expect([...omitted.next.elements.keys()]).toEqual([
    ...removed.next.elements.keys(),
  ]);
  expect(omitted.next.meta).toMatchObject({
    didElementsChange: true,
    didAppStateChange: false,
  });
});

it('does not reuse the whole Snapshot for state-only commands even when the element Map is identical', async () => {
  expect(await commit(commands.state({ filter: 'blur(2px)' }))).toBe(true);
  const state = onlyTransition();
  expect(state.next).not.toBe(state.previous);
  expect(state.next.elements).toBe(state.previous.elements);
  expect(state.next.appState).not.toBe(state.previous.appState);
  expect(state.next.appState.filter).toBe('blur(2px)');
  expect(state.next.meta).toMatchObject({
    didElementsChange: false,
    didAppStateChange: true,
  });
  transitions.length = 0;
  expect(await commit(commands.update([]))).toBe(true);
  const unchanged = onlyTransition();
  expect(unchanged.previous).toBe(state.next);
  expect(unchanged.next).toBe(state.next);
});

it('does not grant source authority to a zero-argument factory and preserves partial-write failure semantics', async () => {
  const alias = api.getNodeById('b') as RectSerializedNode;
  const failure = new Error('factory failed after an undeclared write');
  const pending = commands.refresh(() => {
    alias.fills[0].value = 'blue';
    throw failure;
  });
  await expect(commit(pending)).rejects.toBe(failure);
  expect(transitions).toEqual([]);
  expect(paint(alias)).toBe('blue');
  expect(await commit(commands.update([]))).toBe(true);
  const next = onlyTransition();
  expect(paint(next.previous.elements.get('b') as RectSerializedNode)).toBe(
    'red',
  );
  expect(paint(next.next.elements.get('b') as RectSerializedNode)).toBe('blue');
  expect(api.getHistoryState()).toEqual({ canUndo: false, canRedo: false });
});

it('keeps default-system state reads outside the command closure and captures a retained nested source write on the next real record', async () => {
  const reads = jest.spyOn(api, 'getAppState');
  await world.frame();
  expect(transitions).toEqual([]);
  // Take the results before the explicit observation below adds another call.
  const results = reads.mock.results.slice();
  expect(results.length).toBeGreaterThan(0);
  const current = api.getAppState();
  const borrowed = results.find(
    (result) =>
      result.type === 'return' && result.value.variables === current.variables,
  )?.value as ReturnType<API['getAppState']>;
  expect(borrowed).toBeDefined();
  borrowed.variables.paint = { type: 'color', value: 'blue' };
  expect(api.getAppState().variables.paint.value).toBe('blue');
  expect(await commit(commands.update([]))).toBe(true);
  const captured = onlyTransition();
  expect(captured.previous.appState.variables).toEqual({});
  expect(captured.next.appState.variables.paint.value).toBe('blue');
  expect(captured.next.elements).toBe(captured.previous.elements);
  expect(peer.getAppState().variables.paint).toBeUndefined();
});

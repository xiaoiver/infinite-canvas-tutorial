import {
  Rect,
  type API,
  type RectSerializedNode,
} from '../../packages/ecs/src';
import { Snapshot } from '../../packages/ecs/src/history/Snapshot';
import { Store } from '../../packages/ecs/src/history/Store';
import { createDocumentWorld } from '../helpers/ecs-document';

const rect = (id: string): RectSerializedNode => ({
  id,
  type: 'rect',
  x: 10,
  y: 20,
  width: 40,
  height: 30,
  zIndex: 0,
  fills: [{ type: 'solid', value: 'red' }],
});
let world: Awaited<ReturnType<typeof createDocumentWorld>>, api: API, peer: API;
let stop: (() => void) | undefined;
const paint = (canvas: API, id = 'a') =>
  (canvas.getNodeById(id) as RectSerializedNode).fills;
beforeAll(async () => {
  world = await createDocumentWorld(2);
  [api, peer] = world.apis;
});
beforeEach(async () => {
  await world.reset(api, [rect('a'), rect('b')]);
  await world.reset(peer, [rect('a'), rect('b')]);
});
afterEach(() => {
  stop?.();
  stop = undefined;
  jest.restoreAllMocks();
});
afterAll(async () => {
  await world?.dispose();
});

/** Retained references are diagnostic evidence only, never an ownership proof. */
function observe(beforeCompare?: () => void) {
  const boundaries: { previous: Snapshot; next: Snapshot }[] = [];
  const record = api.record,
    compare = Snapshot.prototype.maybeClone;
  let active = 0;
  jest.spyOn(api, 'record').mockImplementation(function (this: API, ...args) {
    active++;
    try {
      return record.apply(this, args);
    } finally {
      active--;
    }
  });
  jest
    .spyOn(Snapshot.prototype, 'maybeClone')
    .mockImplementation(function (this: Snapshot, source, state) {
      if (active) beforeCompare?.();
      const next = compare.call(this, source, state);
      if (active) boundaries.push({ previous: this, next });
      return next;
    });
  return { boundaries, isRecording: () => active > 0 };
}

it('dispatches the public source getter inside record and captures its unversioned write', async () => {
  const { isRecording } = observe();
  const getNodes = api.getNodes;
  let armed = true;
  const reads = jest
    .spyOn(api, 'getNodes')
    .mockImplementation(function (this: API) {
      const nodes = getNodes.call(this);
      if (armed && isRecording()) {
        armed = false;
        (nodes.find((n) => n.id === 'b') as RectSerializedNode).fills[0].value =
          'blue';
      }
      return nodes;
    });
  await world.edit(api, () => {});
  expect(reads).toHaveBeenCalled();
  expect(armed).toBe(false);
  expect(paint(api, 'b')[0].value).toBe('blue');
  expect(api.getHistoryState()).toEqual({ canUndo: true, canRedo: false });
  reads.mockRestore();
  await world.history(api, 'undo');
  expect(paint(api, 'b')[0].value).toBe('red');
  await world.history(api, 'redo');
  expect(paint(api, 'b')[0].value).toBe('blue');
  expect(paint(peer, 'b')[0].value).toBe('red');
});

it.each(['getNodes', 'getAppState'] as const)(
  'does not leak a failed record through %s into the next non-undoable edit',
  async (method) => {
    const failure = new Error('source read failed');
    const getter = jest.spyOn(api, method).mockImplementation(() => {
      throw failure;
    });
    let caught: unknown;
    try {
      api.record();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBe(failure);
    getter.mockRestore();
    await world.edit(
      api,
      (editor) => editor.updateNode(editor.getNodeById('a'), { width: 90 }),
      'NEVER',
    );
    expect(api.getNodeById('a')).toMatchObject({ width: 90 });
    expect(api.getEntity('a').read(Rect).width).toBe(90);
    expect(api.getHistoryState()).toEqual({ canUndo: false, canRedo: false });
    await world.history(api, 'undo');
    expect(api.getNodeById('a')).toMatchObject({ width: 90 });
    await world.edit(api, (editor) =>
      editor.updateNode(editor.getNodeById('a'), { width: 110 }),
    );
    await world.history(api, 'undo');
    expect(api.getNodeById('a')).toMatchObject({ width: 90 });
    expect(peer.getHistoryState()).toEqual({ canUndo: false, canRedo: false });
  },
);

it.each(['undo', 'redo'] as const)(
  'detaches historical nested paint through real %s and retains the full next-commit comparison',
  async (action) => {
    const { boundaries } = observe();
    await world.edit(api, (editor) =>
      editor.updateNode(editor.getNodeById('a'), {
        fills: [{ type: 'solid', value: 'blue' }],
      }),
    );
    const first = boundaries.at(-1)!;
    const historical = action === 'undo' ? first.previous : first.next;
    await world.history(api, 'undo');
    if (action === 'redo') await world.history(api, 'redo');
    const current = boundaries.at(-1)!.next;
    const restored = paint(api);
    expect(restored).not.toBe(
      (historical.elements.get('a') as RectSerializedNode).fills,
    );
    expect(restored).not.toBe(
      (current.elements.get('a') as RectSerializedNode).fills,
    );
    const originalValue = restored[0].value;
    restored[0].value = 'green';
    expect(
      (historical.elements.get('a') as RectSerializedNode).fills[0].value,
    ).toBe(originalValue);
    expect(
      (current.elements.get('a') as RectSerializedNode).fills[0].value,
    ).toBe(originalValue);
    await world.edit(api, () => {});
    expect(
      (boundaries.at(-1)!.next.elements.get('a') as RectSerializedNode).fills[0]
        .value,
    ).toBe('green');
    expect(paint(peer)[0].value).toBe('red');
  },
);

it('captures a subscriber write after the first comparison at the following real commit', async () => {
  const { boundaries } = observe();
  let armed = true;
  stop = api.subscribe((snapshot) => {
    if (!armed) return;
    armed = false;
    (
      snapshot.nodes.find((n) => n.id === 'b') as RectSerializedNode
    ).fills[0].value = 'blue';
  });
  await world.edit(api, (editor) =>
    editor.updateNode(editor.getNodeById('a'), { width: 90 }),
  );
  expect(paint(api, 'b')[0].value).toBe('blue');
  expect(
    (boundaries.at(-1)!.next.elements.get('b') as RectSerializedNode).fills[0]
      .value,
  ).toBe('red');
  await world.edit(api, () => {});
  expect(
    (boundaries.at(-1)!.next.elements.get('b') as RectSerializedNode).fills[0]
      .value,
  ).toBe('blue');
  await world.history(api, 'undo');
  expect(paint(api, 'b')[0].value).toBe('red');
  expect(api.getNodeById('a')).toMatchObject({ width: 90 });
  await world.history(api, 'undo');
  expect(api.getNodeById('a')).toMatchObject({ width: 40 });
  expect(paint(peer, 'b')[0].value).toBe('red');
});

it.each(['IMMEDIATELY', 'NEVER'] as const)(
  'retains a reentrant %s record and its own capture policy after publication',
  async (capture) => {
    const { boundaries } = observe();
    let armed = true;
    let notifications = 0;
    stop = api.subscribe(() => {
      notifications++;
      if (!armed) return;
      armed = false;
      api.updateNode(api.getNodeById('b'), { width: 70 });
      api.record(capture);
    });
    await world.edit(api, (editor) =>
      editor.updateNode(editor.getNodeById('a'), { width: 90 }),
    );
    const nested = boundaries.at(-1)!.next;
    expect(notifications).toBe(2);
    await world.edit(api, () => {});
    expect(boundaries.at(-1)!.previous).toBe(nested);
    expect(boundaries.at(-1)!.next).toBe(nested);
    expect(notifications).toBe(2);
    await world.history(api, 'undo');
    if (capture === 'IMMEDIATELY') {
      expect(api.getNodeById('a')).toMatchObject({ width: 90 });
      expect(api.getNodeById('b')).toMatchObject({ width: 40 });
      await world.history(api, 'undo');
    }
    expect(api.getNodeById('a')).toMatchObject({ width: 40 });
    expect(api.getNodeById('b')).toMatchObject({
      width: capture === 'NEVER' ? 70 : 40,
    });
    expect(api.getHistoryState()).toEqual({ canUndo: false, canRedo: true });
    expect(peer.getNodeById('b')).toMatchObject({ width: 40 });
    expect(peer.getHistoryState()).toEqual({ canUndo: false, canRedo: false });
  },
);

it('keeps the committed snapshot when a change subscriber throws and avoids retry history duplication', async () => {
  const { boundaries } = observe();
  const failure = new Error('subscriber failed');
  stop = api.subscribe(() => {
    throw failure;
  });
  await expect(
    world.edit(api, (editor) =>
      editor.updateNode(editor.getNodeById('a'), { width: 90 }),
    ),
  ).rejects.toBe(failure);
  const committed = boundaries.at(-1)!.next;
  stop();
  stop = undefined;
  await world.edit(api, () => {});
  expect(boundaries.at(-1)!.previous).toBe(committed);
  expect(boundaries.at(-1)!.next).toBe(committed);
  await world.history(api, 'undo');
  expect(api.getNodeById('a')).toMatchObject({ width: 40 });
  expect(api.getHistoryState()).toEqual({ canUndo: false, canRedo: true });
  expect(peer.getNodeById('a')).toMatchObject({ width: 40 });
});

it('keeps a newer non-undoable snapshot when the outer subscriber throws after reentrant recording', async () => {
  const { boundaries } = observe();
  const failure = new Error('outer subscriber failed');
  let armed = true;
  stop = api.subscribe(() => {
    if (!armed) return;
    armed = false;
    api.updateNode(api.getNodeById('b'), { width: 70 });
    api.record('NEVER');
    throw failure;
  });
  await expect(
    world.edit(api, (editor) =>
      editor.updateNode(editor.getNodeById('a'), { width: 90 }),
    ),
  ).rejects.toBe(failure);
  const nested = boundaries.at(-1)!.next;
  stop();
  stop = undefined;
  await world.edit(api, () => {});
  expect(boundaries.at(-1)!.previous).toBe(nested);
  expect(boundaries.at(-1)!.next).toBe(nested);
  await world.history(api, 'undo');
  expect(api.getNodeById('a')).toMatchObject({ width: 40 });
  expect(api.getNodeById('b')).toMatchObject({ width: 70 });
  expect(api.getHistoryState()).toEqual({ canUndo: false, canRedo: true });
  expect(peer.getNodeById('b')).toMatchObject({ width: 40 });
});

it('isolates a nested NEVER record from a history-availability notification', async () => {
  const { boundaries } = observe();
  let armed = true;
  stop = api.subscribeHistory((state) => {
    if (!armed || !state.canUndo) return;
    armed = false;
    api.updateNode(api.getNodeById('b'), { width: 70 });
    api.record('NEVER');
  });
  await world.edit(api, (editor) =>
    editor.updateNode(editor.getNodeById('a'), { width: 90 }),
  );
  expect(armed).toBe(false);
  const nested = boundaries.at(-1)!.next;
  await world.edit(api, () => {});
  expect(boundaries.at(-1)!.previous).toBe(nested);
  expect(boundaries.at(-1)!.next).toBe(nested);
  await world.history(api, 'undo');
  expect(api.getNodeById('a')).toMatchObject({ width: 40 });
  expect(api.getNodeById('b')).toMatchObject({ width: 70 });
  expect(api.getHistoryState()).toEqual({ canUndo: false, canRedo: true });
  expect(peer.getNodeById('b')).toMatchObject({ width: 40 });
});

it.each(['NEVER', 'IMMEDIATELY'] as const)(
  'preserves preparation and synchronous notification order for %s recording',
  async (capture) => {
    const events: string[] = [];
    const { boundaries, isRecording } = observe(() => events.push('compare'));
    const readNodes = api.getNodes,
      readState = api.getAppState,
      commit = Store.prototype.commit;
    jest.spyOn(api, 'getNodes').mockImplementation(function (this: API) {
      if (isRecording()) events.push('nodes');
      return readNodes.call(this);
    });
    jest.spyOn(api, 'getAppState').mockImplementation(function (this: API) {
      if (isRecording()) events.push('state');
      return readState.call(this);
    });
    jest
      .spyOn(Store.prototype, 'commit')
      .mockImplementation(function (this: Store, ...args) {
        const active = isRecording();
        if (active) events.push('commit-enter');
        try {
          return commit.apply(this, args);
        } finally {
          if (active) events.push('commit-exit');
        }
      });
    stop = api.subscribe(() => events.push('notice'));
    await world.edit(
      api,
      (editor) => editor.updateNode(editor.getNodeById('a'), { width: 75 }),
      capture,
    );
    expect(events.slice(0, 3)).toEqual(['nodes', 'state', 'commit-enter']);
    expect(events.filter((event) => event === 'compare')).toHaveLength(1);
    expect(events.filter((event) => event === 'notice')).toHaveLength(1);
    expect(events.indexOf('notice')).toBeGreaterThan(events.indexOf('compare'));
    if (capture === 'NEVER') {
      expect(events).toEqual([
        'nodes',
        'state',
        'commit-enter',
        'compare',
        'commit-exit',
        'state',
        'nodes',
        'notice',
      ]);
    } else {
      expect(events.indexOf('notice')).toBeLessThan(
        events.indexOf('commit-exit'),
      );
      expect(
        events.slice(events.indexOf('notice') - 2, events.indexOf('notice')),
      ).toEqual(['state', 'nodes']);
    }
    expect(boundaries).toHaveLength(1);
    expect(boundaries[0].next.elements.get('a')).toMatchObject({ width: 75 });
    expect(boundaries[0].next.elements.get('a')).not.toBe(api.getNodeById('a'));
    expect(api.getEntity('a').read(Rect).width).toBe(75);
    expect(api.getHistoryState()).toEqual({
      canUndo: capture === 'IMMEDIATELY',
      canRedo: false,
    });
  },
);

it('compares against the real nested getter commit and keeps its NEVER policy separate from the outer capture', async () => {
  const { boundaries, isRecording } = observe();
  const read = api.getNodes;
  let armed = true;
  const getter = jest
    .spyOn(api, 'getNodes')
    .mockImplementation(function (this: API) {
      if (armed && isRecording()) {
        armed = false;
        api.updateNode(api.getNodeById('a'), { width: 77 });
        api.record('NEVER');
        api.updateNode(api.getNodeById('b'), { width: 90 });
      }
      return read.call(this);
    });
  await world.edit(api, () => {});
  getter.mockRestore();
  expect(armed).toBe(false);
  expect(boundaries).toHaveLength(2);
  const [inner, outer] = boundaries;
  expect(outer.previous).toBe(inner.next);
  expect(inner.next.elements.get('a')).toMatchObject({ width: 77 });
  expect(inner.next.elements.get('b')).toMatchObject({ width: 40 });
  expect(outer.next.elements.get('b')).toMatchObject({ width: 90 });
  await world.history(api, 'undo');
  expect(api.getEntity('a').read(Rect).width).toBe(77);
  expect(api.getEntity('b').read(Rect).width).toBe(40);
  expect(api.getHistoryState()).toEqual({ canUndo: false, canRedo: true });
  await world.history(api, 'redo');
  expect(api.getEntity('b').read(Rect).width).toBe(90);
  expect(peer.getEntity('a').read(Rect).width).toBe(40);
});

it('retains a nested getter commit when outer preparation throws without leaking its requested capture into the next NEVER edit', async () => {
  const { boundaries, isRecording } = observe();
  const read = api.getNodes;
  const failure = new Error('outer preparation failed after nested commit');
  let armed = true;
  const getter = jest
    .spyOn(api, 'getNodes')
    .mockImplementation(function (this: API) {
      if (armed && isRecording()) {
        armed = false;
        api.updateNode(api.getNodeById('a'), { width: 77 });
        api.record('NEVER');
        throw failure;
      }
      return read.call(this);
    });
  await expect(world.edit(api, () => {})).rejects.toBe(failure);
  getter.mockRestore();
  expect(boundaries).toHaveLength(1);
  const committed = boundaries[0].next;
  await world.edit(
    api,
    (editor) => editor.updateNode(editor.getNodeById('b'), { width: 90 }),
    'NEVER',
  );
  expect(boundaries).toHaveLength(2);
  expect(boundaries[1].previous).toBe(committed);
  expect(api.getEntity('a').read(Rect).width).toBe(77);
  expect(api.getEntity('b').read(Rect).width).toBe(90);
  expect(api.getHistoryState()).toEqual({ canUndo: false, canRedo: false });
  await world.history(api, 'undo');
  expect(api.getEntity('a').read(Rect).width).toBe(77);
  expect(api.getEntity('b').read(Rect).width).toBe(90);
  expect(peer.getHistoryState()).toEqual({ canUndo: false, canRedo: false });
});

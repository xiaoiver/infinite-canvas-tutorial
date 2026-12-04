import {
  Rect,
  type API,
  type RectSerializedNode,
} from '../../packages/ecs/src';
import { Snapshot } from '../../packages/ecs/src/history/Snapshot';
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
function observe() {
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

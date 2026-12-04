import {
  Rect,
  type API,
  type RectSerializedNode,
} from '../../packages/ecs/src';
import { createDocumentWorld } from '../helpers/ecs-document';
const rect = (id: string): RectSerializedNode => ({
  id,
  type: 'rect',
  x: 0,
  y: 0,
  width: 40,
  height: 30,
  zIndex: 0,
  fills: [{ type: 'solid', value: 'red' }],
});
let world: Awaited<ReturnType<typeof createDocumentWorld>>, api: API, peer: API;
beforeAll(async () => {
  world = await createDocumentWorld(2);
  [api, peer] = world.apis;
});
beforeEach(async () => {
  await world.reset(api, [rect('a'), rect('b')]);
  await world.reset(peer, [rect('peer')]);
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  await world?.dispose();
});
const paint = (node: RectSerializedNode) => node.fills[0];
it('copies the entire record graph while preserving IDs, order, values and internal aliases', () => {
  const live = api.getNodes() as RectSerializedNode[];
  live[1].fills = live[0].fills;
  const view = api.getNodesSnapshot() as RectSerializedNode[];
  expect(view).toEqual(live);
  expect(view).not.toBe(live);
  expect(view[0]).not.toBe(live[0]);
  expect(view[0].fills).not.toBe(live[0].fills);
  expect(view[0].fills).toBe(view[1].fills);
  paint(view[0]).value = 'blue';
  view.reverse();
  expect(paint(live[0]).value).toBe('red');
  expect(api.getNodeIds()).toEqual(['a', 'b']);
  expect((peer.getNodeById('peer') as RectSerializedNode).fills[0].value).toBe(
    'red',
  );
});
it('keeps retained views independent across live edits, fresh reads and undo', async () => {
  const view = api.getNodesSnapshot();
  await world.edit(api, (editor) =>
    editor.updateNode(editor.getNodeById('a'), { width: 90 }),
  );
  expect(view[0]).toMatchObject({ width: 40 });
  expect(api.getNodesSnapshot()[0]).toMatchObject({ width: 90 });
  expect(api.getEntity('a').read(Rect).width).toBe(90);
  await world.history(api, 'undo');
  expect(api.getNodesSnapshot()[0]).toMatchObject({ width: 40 });
  expect(view[0]).toMatchObject({ width: 40 });
});
it('does not notify, record history, freeze values or change the borrowed getter', async () => {
  const changed = jest.fn();
  const stop = api.subscribe(changed);
  try {
    const before = api.getHistoryState();
    const live = api.getNodes() as RectSerializedNode[];
    const view = api.getNodesSnapshot() as RectSerializedNode[];
    expect(api.getNodes()).toBe(live);
    expect(Object.isFrozen(view[0])).toBe(false);
    paint(view[0]).value = 'green';
    expect(changed).not.toHaveBeenCalled();
    expect(api.getHistoryState()).toBe(before);
    paint(live[0]).value = 'blue';
    await world.edit(api, () => {});
    expect(paint(api.getNodesSnapshot()[0] as RectSerializedNode).value).toBe(
      'blue',
    );
    await world.history(api, 'undo');
    expect(paint(api.getNodesSnapshot()[0] as RectSerializedNode).value).toBe(
      'red',
    );
  } finally {
    stop();
  }
});
it('preserves public getter dispatch and exact errors, then permits another read', () => {
  const failure = new Error('view read failed');
  const getter = jest.spyOn(api, 'getNodes').mockImplementation(() => {
    throw failure;
  });
  let caught: unknown;
  try {
    api.getNodesSnapshot();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBe(failure);
  getter.mockRestore();
  expect(api.getNodesSnapshot().map((n) => n.id)).toEqual(['a', 'b']);
});
it('rejects uncloneable values without changing the source or history', () => {
  const live = api.getNodeById('a');
  const fn = () => {};
  Object.defineProperty(live, 'custom', {
    value: fn,
    enumerable: true,
    configurable: true,
  });
  try {
    expect(() => api.getNodesSnapshot()).toThrow();
    expect(live['custom']).toBe(fn);
    expect(api.getHistoryState()).toEqual({ canUndo: false, canRedo: false });
  } finally {
    Reflect.deleteProperty(live, 'custom');
  }
  expect(api.getNodesSnapshot()).toHaveLength(2);
});
it('returns current live records after deletion without exposing retained Store tombstones', async () => {
  const old = api.getNodesSnapshot();
  await world.edit(api, (editor) => editor.deleteNodesById(['b']));
  expect(api.getNodesSnapshot().map((n) => n.id)).toEqual(['a']);
  expect(old.map((n) => n.id)).toEqual(['a', 'b']);
});

it('returns fresh empty views without exposing prior tombstones', async () => {
  await world.reset(api, []);
  const first = api.getNodesSnapshot();
  expect(first).toEqual([]);
  expect(first).not.toBe(api.getNodes());
  expect(first).not.toBe(api.getNodesSnapshot());
});

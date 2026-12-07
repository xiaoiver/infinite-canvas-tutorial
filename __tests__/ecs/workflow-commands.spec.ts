import {
  Rect,
  Canvas,
  Renderable,
  type API,
  type SerializedNode,
  type RectSerializedNode,
} from '../../packages/ecs/src';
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
beforeAll(async () => {
  world = await createDocumentWorld(2);
  [api, peer] = world.apis;
});
beforeEach(async () => {
  await world.reset(api, [rect('a'), rect('b')]);
  await world.reset(peer, [rect('peer')]);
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

it('detaches the submitted packet before waiting and after adoption, without modifying the caller', async () => {
  const node = rect('a', 70),
    packet = [node];
  const submitted = structuredClone(packet);
  const pending = commands.update(packet);
  node.width = 90;
  node.fills[0].value = 'blue';
  packet.push(rect('late'));
  expect(await commit(pending)).toBe(true);
  expect(api.getNodesSnapshot()[0]).toMatchObject(submitted[0]);
  expect(api.getNodeIds()).toEqual(['a', 'b']);
  expect(api.getEntity('a').read(Rect).width).toBe(70);
  node.fills[0].value = 'green';
  expect((api.getNodeById('a') as RectSerializedNode).fills[0].value).toBe(
    'red',
  );
  expect(node).toEqual({
    ...submitted[0],
    width: 90,
    fills: [{ type: 'solid', value: 'green' }],
  });
  expect(api.getHistoryState()).toEqual({ canUndo: false, canRedo: false });
  expect(peer.getNodesSnapshot()).toEqual([
    expect.objectContaining(rect('peer')),
  ]);
});

it('reads palette refresh positions at execution and detaches the retained factory result', async () => {
  let width = 40;
  let retained: RectSerializedNode;
  const read = jest.fn(() => [(retained = rect('a', width))]);
  const pending = commands.refresh(read);
  expect(read).not.toHaveBeenCalled();
  width = 85;
  expect(await commit(pending)).toBe(true);
  expect(read).toHaveBeenCalledWith();
  retained!.width = 999;
  retained!.fills[0].value = 'blue';
  expect(api.getEntity('a').read(Rect).width).toBe(85);
  expect((api.getNodeById('a') as RectSerializedNode).fills[0].value).toBe(
    'red',
  );
});

it('retains compound card/edge/selection packets and runtime-only batching hints', async () => {
  const packet: SerializedNode[] = [
    rect('node-new'),
    {
      id: 'edge-new',
      type: 'path',
      d: 'M 0 0 L 50 20',
      zIndex: 0,
      fills: [],
      strokes: [{ type: 'solid', value: 'red' }],
      strokeWidth: 2,
    },
    rect('selection'),
  ];
  const before = structuredClone(packet);
  const record = jest.spyOn(api, 'record');
  const changed = jest.fn();
  const stop = api.subscribe(changed);
  try {
    expect(await commit(commands.update(packet))).toBe(true);
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith('NEVER');
    expect(changed).toHaveBeenCalledTimes(1);
    expect(api.getNodeIds()).toEqual([
      'a',
      'b',
      'node-new',
      'edge-new',
      'selection',
    ]);
    for (const id of ['node-new', 'edge-new']) {
      expect(api.getEntity(id).read(Renderable).batchable).toBe(true);
      expect(api.getNodeById(id)).not.toHaveProperty('batchable');
    }
    expect(packet).toEqual(before);
    expect(api.getHistoryState()).toEqual({ canUndo: false, canRedo: false });
  } finally {
    stop();
  }
});

it('copies deletion IDs, keeps command order, and retains normal resurrection semantics', async () => {
  const ids = ['a'];
  const remove = commands.remove(ids);
  ids[0] = 'b';
  const update = commands.update([rect('a', 77)]);
  await world.frame();
  expect(await Promise.all([remove, update])).toEqual([true, true]);
  expect(api.getNodeIds()).toEqual(['b', 'a']);
  expect(api.getEntity('a').read(Rect).width).toBe(77);
  expect(api.getEntity('b').read(Rect).width).toBe(40);
});

it('detaches state input and keeps resize in the same edit ordering', async () => {
  const selected = ['a'];
  const state = commands.state({
    layersSelected: selected,
    filter: 'blur(2px)',
  });
  selected[0] = 'b';
  const resize = commands.resize(320, 240);
  await world.frame();
  expect(await Promise.all([state, resize])).toEqual([true, true]);
  selected.push('late');
  expect(api.getAppState()).toMatchObject({
    layersSelected: ['a'],
    filter: 'blur(2px)',
  });
  expect(api.getCanvas().read(Canvas)).toMatchObject({
    width: 320,
    height: 240,
  });
  expect(api.getHistoryState()).toEqual({ canUndo: false, canRedo: false });
});

it('rejects uncloneable ingress before queueing without tainting a following command', async () => {
  const unsupported = rect('a');
  Object.defineProperty(unsupported, 'custom', {
    enumerable: true,
    value: () => {},
  });
  expect(() => commands.update([unsupported])).toThrow();
  expect(api.getEntity('a').read(Rect).width).toBe(40);
  expect(await commit(commands.update([rect('a', 60)]))).toBe(true);
  expect(api.getEntity('a').read(Rect).width).toBe(60);
  expect(api.getHistoryState()).toEqual({ canUndo: false, canRedo: false });
});

it('preserves exact factory failures and permits a later write', async () => {
  const failure = new Error('refresh failed');
  const pending = commands.refresh(() => {
    throw failure;
  });
  await expect(commit(pending)).rejects.toBe(failure);
  expect(api.getEntity('a').read(Rect).width).toBe(40);
  expect(await commit(commands.update([rect('a', 65)]))).toBe(true);
});

it('defers commands queued by a refresh until the following frame', async () => {
  let nested: Promise<boolean>;
  const outer = commands.refresh(() => {
    nested = commands.update([rect('b', 95)]);
    return [rect('a', 80)];
  });
  expect(await commit(outer)).toBe(true);
  expect(api.getEntity('a').read(Rect).width).toBe(80);
  expect(api.getEntity('b').read(Rect).width).toBe(40);
  expect(await commit(nested!)).toBe(true);
  expect(api.getEntity('b').read(Rect).width).toBe(95);
});

it('keeps legacy borrowed subscriber writes observable by the next full record', async () => {
  const stop = api.subscribe(() => {
    (api.getNodeById('b') as RectSerializedNode).fills[0].value = 'blue';
  });
  try {
    expect(await commit(commands.update([rect('a', 75)]))).toBe(true);
  } finally {
    stop();
  }
  const changed = jest.fn();
  const observe = api.subscribe(changed);
  try {
    expect(await commit(commands.update([]))).toBe(true);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(
      (api.getNodesSnapshot()[1] as RectSerializedNode).fills[0].value,
    ).toBe('blue');
    expect(
      (peer.getNodeById('peer') as RectSerializedNode).fills[0].value,
    ).toBe('red');
  } finally {
    observe();
  }
});

it('cancels pending factories and rejects later work after destruction without affecting its peer', async () => {
  const read = jest.fn(() => [rect('a', 99)]);
  const destroy = api.edit((editor) => editor.destroy(), { capture: 'NEVER' });
  const pending = commands.refresh(read);
  expect(await commit(destroy)).toBe(false);
  expect(await pending).toBe(false);
  expect(await commands.refresh(read)).toBe(false);
  expect(await commands.update([rect('late')])).toBe(false);
  expect(await commands.remove(['a'])).toBe(false);
  expect(await commands.state({ filter: '' })).toBe(false);
  expect(await commands.resize(100, 100)).toBe(false);
  expect(read).not.toHaveBeenCalled();
  expect(peer.getEntity('peer').read(Rect).width).toBe(40);
});

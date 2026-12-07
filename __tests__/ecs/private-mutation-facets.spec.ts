import {
  API,
  DefaultStateManagement,
  FillLayers,
  Rect,
  type RectSerializedNode,
} from '../../packages/ecs/src';
import * as mutation from '../../packages/ecs/src/history/ElementsChange';
import type {
  ElementMutationAccess,
  PresentationAccess,
} from '../../packages/ecs/src/history/mutation-access';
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
let world: Awaited<ReturnType<typeof createDocumentWorld>>,
  api: API,
  peer: API,
  doomed: API;
beforeAll(async () => {
  world = await createDocumentWorld(3);
  [api, peer, doomed] = world.apis;
});
beforeEach(async () => {
  await world.reset(api, [rect('a'), rect('b')]);
  await world.reset(peer, [rect('peer')]);
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => world?.dispose());

it('uses stable private mutation/presentation facets in the actual API write chain, isolated per API', async () => {
  const writes: { id: string; access: ElementMutationAccess }[] = [];
  const paints: { id: string; access: PresentationAccess }[] = [];
  const write = mutation.mutateElementWithAccess,
    paint = mutation.syncInheritedPresentationWithAccess;
  jest
    .spyOn(mutation, 'mutateElementWithAccess')
    .mockImplementation((...args) => {
      writes.push({ id: args[1].id, access: args[4] });
      return write(...args);
    });
  jest
    .spyOn(mutation, 'syncInheritedPresentationWithAccess')
    .mockImplementation((...args) => {
      paints.push({ id: args[1].id, access: args[3] });
      return paint(...args);
    });
  await world.edit(api, (editor) =>
    editor.updateNodes([rect('a', 75), rect('b', 80)]),
  );
  await world.edit(api, (editor) =>
    editor.updateNode(editor.getNodeById('a'), {
      width: 90,
      fills: [{ type: 'solid', value: 'green' }],
    }),
  );
  const primaryWrites = writes.filter((call) => call.id !== 'peer');
  expect(primaryWrites).toHaveLength(3);
  const access = primaryWrites[0].access,
    presentation = paints[0].access;
  expect(primaryWrites.every((call) => call.access === access)).toBe(true);
  expect(paints.every((call) => call.access === presentation)).toBe(true);
  expect(access).not.toBe(api);
  expect(presentation).not.toBe(api);
  expect(Object.keys(access).sort()).toEqual(
    [
      'deselectNodes',
      'getAppState',
      'getCamera',
      'getCommands',
      'getEntity',
      'getNodeByEntity',
      'getNodeById',
      'getNodes',
      'runAtNextTick',
      'unhighlightNodes',
    ].sort(),
  );
  expect(Object.keys(presentation).sort()).toEqual([
    'getAppState',
    'getCommands',
    'getNodes',
  ]);
  expect(presentation.getAppState).toBe(access.getAppState);
  expect(presentation.getNodes).toBe(access.getNodes);
  expect(presentation.getCommands).toBe(access.getCommands);
  // Observer references are diagnostic only; no public getter exposes these facets.
  expect(Object.values(api)).not.toContain(access);
  expect(Object.values(api)).not.toContain(presentation);
  await world.edit(peer, (editor) =>
    editor.updateNode(editor.getNodeById('peer'), {
      width: 95,
      fills: [{ type: 'solid', value: 'blue' }],
    }),
  );
  expect(writes.find((call) => call.id === 'peer')!.access).not.toBe(access);
  expect(paints.find((call) => call.id === 'peer')!.access).not.toBe(
    presentation,
  );
  expect(api.getEntity('a').read(Rect).width).toBe(90);
  expect(peer.getEntity('peer').read(Rect).width).toBe(95);
});

it('preserves lazy public dispatch while constructing an API', () => {
  const descriptor = Object.getOwnPropertyDescriptor(
    API.prototype,
    'getNodes',
  )!;
  let reads = 0;
  Object.defineProperty(API.prototype, 'getNodes', {
    configurable: true,
    get() {
      reads++;
      return descriptor.value;
    },
  });
  try {
    // No canvas/world is created; a constructor must not acquire source data.
    new API(
      new DefaultStateManagement(),
      {} as ConstructorParameters<typeof API>[1],
    );
    expect(reads).toBe(0);
  } finally {
    Object.defineProperty(API.prototype, 'getNodes', descriptor);
  }
});

it('preserves replacement reader dispatch, receiver and metadata through the private facets', async () => {
  const node = api.getNodeById('a'),
    before = node.version ?? 0;
  const read = api.getAppState,
    calls: string[] = [];
  const getter = jest.spyOn(api, 'getAppState');
  getter.mockImplementationOnce(function (this: API) {
    expect(this).toBe(api);
    calls.push('first');
    getter.mockImplementation(function (this: API) {
      expect(this).toBe(api);
      calls.push('replacement');
      return read.call(this);
    });
    return read.call(this);
  });
  await world.edit(api, (editor) => {
    try {
      editor.updateNode(node, { width: 75 });
    } finally {
      getter.mockRestore();
    }
  });
  expect(calls).toEqual(['first', 'replacement']);
  expect(node.version).toBe(before + 1);
  expect(api.getEntity('a').read(Rect).width).toBe(75);
  await world.history(api, 'undo');
  expect(api.getEntity('a').read(Rect).width).toBe(40);
});

it('preserves independent source and paint during reentrant peer writes without ambient access', async () => {
  await world.edit(
    api,
    (editor) =>
      editor.setAppState(
        { variables: { accent: { type: 'color', value: 'red' } } },
        { replaceVariables: true },
      ),
    'NEVER',
  );
  await world.edit(
    peer,
    (editor) =>
      editor.setAppState(
        { variables: { accent: { type: 'color', value: 'blue' } } },
        { replaceVariables: true },
      ),
    'NEVER',
  );
  const read = api.getAppState;
  const getter = jest
    .spyOn(api, 'getAppState')
    .mockImplementationOnce(function (this: API) {
      expect(this).toBe(api);
      peer.updateNode(peer.getNodeById('peer'), {
        width: 95,
        fills: [{ type: 'solid', value: '$accent' }],
      });
      peer.record('NEVER');
      return read.call(this);
    });
  await world.edit(api, (editor) => {
    try {
      editor.updateNode(editor.getNodeById('a'), {
        width: 75,
        fills: [{ type: 'solid', value: '$accent' }],
      });
    } finally {
      getter.mockRestore();
    }
  });
  expect(api.getEntity('a').read(FillLayers).layers[0].value).toBe('red');
  expect(peer.getEntity('peer').read(FillLayers).layers[0].value).toBe('blue');
  expect(api.getEntity('a').read(Rect).width).toBe(75);
  expect(peer.getEntity('peer').read(Rect).width).toBe(95);
  await world.history(api, 'undo');
  expect(api.getEntity('a').read(Rect).width).toBe(40);
  expect(peer.getEntity('peer').read(Rect).width).toBe(95);
  expect(peer.getHistoryState()).toEqual({ canUndo: false, canRedo: false });
});

it('preserves a completed peer commit and the exact error after a partial outer source write', async () => {
  const node = api.getNodeById('a'),
    version = node.version;
  const failure = new Error('original outer source-reader failure');
  const getter = jest.spyOn(api, 'getAppState').mockImplementationOnce(() => {
    peer.updateNode(peer.getNodeById('peer'), { width: 95 });
    peer.record('NEVER');
    throw failure;
  });
  await expect(
    world.edit(api, (editor) => {
      try {
        editor.updateNode(node, { width: 75 });
      } finally {
        getter.mockRestore();
      }
    }),
  ).rejects.toBe(failure);
  expect(node.width).toBe(75);
  expect(node.version).toBe(version);
  expect(api.getEntity('a').read(Rect).width).toBe(40);
  expect(peer.getNodeById('peer').width).toBe(95);
  expect(peer.getEntity('peer').read(Rect).width).toBe(95);
  await world.edit(
    api,
    (editor) => editor.updateNode(node, { width: 80 }),
    'NEVER',
  );
  expect(api.getEntity('a').read(Rect).width).toBe(80);
  expect(peer.getNodeById('peer').width).toBe(95);
  expect(api.getHistoryState()).toEqual({ canUndo: false, canRedo: false });
});

it('preserves current scheduling methods and following-frame callbacks after they are replaced', async () => {
  await world.reset(api, [{ ...rect('a'), filter: 'blur(2px)' }]);
  const schedule = api.runAtNextTick,
    calls: string[] = [];
  const target = jest
    .spyOn(api, 'runAtNextTick')
    .mockImplementationOnce(function (this: API, fn) {
      expect(this).toBe(api);
      calls.push('first');
      schedule.call(this, () => {
        calls.push('first-task');
        return fn();
      });
    });
  await world.edit(api, (editor) => {
    editor.updateNode(editor.getNodeById('a'), { width: 75 });
    target.mockImplementation(function (this: API, fn) {
      expect(this).toBe(api);
      calls.push('replacement');
      schedule.call(this, () => {
        calls.push('replacement-task');
        return fn();
      });
    });
    editor.updateNode(editor.getNodeById('a'), { width: 80 });
  });
  expect(calls).toEqual(['first', 'replacement']);
  target.mockRestore();
  await world.frame();
  expect(calls).toEqual([
    'first',
    'replacement',
    'first-task',
    'replacement-task',
  ]);
  expect(api.getEntity('a').read(Rect).width).toBe(80);
});

it('preserves queued cancellation and cleanup views when a separate canvas is destroyed', async () => {
  // Reserved at bootstrap: the fixture cannot register a nested Bootstrap system.
  const target = doomed;
  await world.reset(target, [rect('isolated')]);
  let cleanup: ReturnType<API['getNodesSnapshot']>;
  target.onDestroy(() => {
    cleanup = target.getNodesSnapshot();
  });
  const apply = jest.fn((editor: API) =>
    editor.updateNodes([rect('isolated', 99)]),
  );
  const removal = target.edit((editor) => editor.destroy(), {
    capture: 'NEVER',
  });
  const pending = target.edit(apply, { capture: 'NEVER' });
  const settled = Promise.all([removal, pending]);
  await world.frame();
  const results = await settled;
  expect(results[1]).toBe(false);
  expect(apply).not.toHaveBeenCalled();
  expect(cleanup!.find((node) => node.id === 'isolated')!.width).toBe(40);
  expect(target.getNodeIds()).toEqual([]);
  expect(await target.edit(apply)).toBe(false);
  expect(api.getNodeIds()).toEqual(['a', 'b']);
  expect(peer.getNodeIds()).toEqual(['peer']);
});

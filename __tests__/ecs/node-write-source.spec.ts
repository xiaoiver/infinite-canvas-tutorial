import {
  FillLayers,
  Transform,
  Rect,
  type API,
  type RectSerializedNode,
  type SerializedNode,
} from '../../packages/ecs/src';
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
beforeAll(async () => {
  world = await createDocumentWorld(2);
  [api, peer] = world.apis;
});
beforeEach(async () => {
  await world.reset(api, [rect('a'), rect('b')]);
  await world.reset(peer, [rect('peer')]);
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => world?.dispose());

it('dispatches the current public single writer for every existing item in a mixed batch', async () => {
  const write = api.updateNode,
    install = api.setNodes;
  const events: string[] = [];
  const input = [rect('a', 75), rect('new', 60), rect('b', 90)];
  const single = jest.spyOn(api, 'updateNode');
  single.mockImplementationOnce(function (this: API, ...args) {
    expect(this).toBe(api);
    expect(args).toEqual([input[0], undefined, false]);
    expect(api.getEntity('new').read(Rect).width).toBe(60);
    events.push('first:a');
    single.mockImplementation(function (this: API, ...next) {
      expect(this).toBe(api);
      expect(next).toEqual([input[2], undefined, false]);
      events.push('second:b');
      next[0].width = 91;
      write.apply(this, next);
    });
    write.apply(this, args);
  });
  jest.spyOn(api, 'setNodes').mockImplementation(function (this: API, nodes) {
    expect(this).toBe(api);
    events.push(`set:${nodes.map((node) => node.id).join(',')}`);
    install.call(this, nodes);
  });
  await world.edit(api, (editor) => editor.updateNodes(input));
  expect(events).toEqual(['first:a', 'second:b', 'set:a,b,new']);
  expect(single).toHaveBeenCalledTimes(2);
  expect(api.getNodes().map((node) => node.width)).toEqual([75, 91, 60]);
  expect(api.getEntity('b').read(Rect).width).toBe(91);
  expect(api.getNodeById('a')).not.toBe(input[0]);
  // The mutable API still lends nested paint; the access parameter grants no ownership.
  expect((api.getNodeById('a') as RectSerializedNode).fills).toBe(
    input[0].fills,
  );
  expect(peer.getNodeIds()).toEqual(['peer']);
  single.mockRestore();
  jest.restoreAllMocks();
  await world.history(api, 'undo');
  expect(api.getNodeIds()).toEqual(['a', 'b']);
  expect(api.getNodes().map((node) => node.width)).toEqual([40, 40]);
  await world.history(api, 'redo');
  expect(api.getNodeIds()).toEqual(['a', 'b', 'new']);
});

it('reads the current setter after a public getter changes its implementation', async () => {
  const read = api.getNodes,
    install = api.setNodes;
  const setter = jest.spyOn(api, 'setNodes');
  const events: string[] = [];
  jest.spyOn(api, 'getNodes').mockImplementationOnce(function (this: API) {
    expect(this).toBe(api);
    events.push('read');
    setter.mockImplementation(function (this: API, nodes) {
      expect(this).toBe(api);
      events.push('replacement-set');
      install.call(this, nodes);
    });
    return read.call(this);
  });
  await world.edit(api, (editor) => editor.updateNodes([rect('a', 75)]));
  expect(events).toEqual(['read', 'replacement-set']);
  expect(api.getEntity('a').read(Rect).width).toBe(75);
  expect(api.getNodeById('a').width).toBe(75);
});

it('keeps a nested write made by a single-writer override before the outer batch commits', async () => {
  const write = api.updateNode;
  const retained = api.getNodeById('b');
  const single = jest.spyOn(api, 'updateNode');
  let nested = false;
  single.mockImplementation(function (this: API, ...args) {
    if (!nested) {
      nested = true;
      retained.width = 70;
      this.updateNodes([retained]);
    }
    write.apply(this, args);
  });
  await world.edit(api, (editor) => editor.updateNodes([rect('a', 80)]));
  expect(single).toHaveBeenCalledTimes(2);
  expect(api.getNodeById('b')).toBe(retained);
  expect(api.getNodeById('b').width).toBe(70);
  expect(api.getEntity('b').read(Rect).width).toBe(70);
  expect(api.getEntity('a').read(Rect).width).toBe(80);
  expect(peer.getNodeIds()).toEqual(['peer']);
});

it.each(['getter', 'writer', 'setter'] as const)(
  'retains the original %s error and restores the inherited-paint batch guard',
  async (failureAt) => {
    const solid = (value: string) => [{ type: 'solid' as const, value }];
    await world.reset(api, [
      { id: 'group', type: 'g', x: 0, y: 0, zIndex: 0, fills: solid('red') },
      {
        id: 'child',
        type: 'path',
        parentId: 'group',
        x: 0,
        y: 0,
        width: 40,
        height: 40,
        zIndex: 1,
        d: 'M0 0L40 0L40 40Z',
      },
    ] as SerializedNode[]);
    const patch = {
      ...api.getNodeById('group'),
      fills: solid('blue'),
      x: 50,
    };
    const failure = new Error(`original ${failureAt} failure`);
    const write = api.updateNode;
    if (failureAt === 'getter')
      jest.spyOn(api, 'getNodes').mockImplementationOnce(() => {
        throw failure;
      });
    if (failureAt === 'writer')
      jest
        .spyOn(api, 'updateNode')
        .mockImplementationOnce(function (this: API, ...args) {
          write.apply(this, args);
          throw failure;
        });
    if (failureAt === 'setter')
      jest.spyOn(api, 'setNodes').mockImplementationOnce(() => {
        throw failure;
      });
    const pending = world.edit(api, (editor) => editor.updateNodes([patch]));
    await expect(pending).rejects.toBe(failure);
    jest.restoreAllMocks();
    // No rollback: completed entity writes survive either later failure.
    expect(api.getEntity('group').read(Transform).translation.x).toBe(
      failureAt === 'getter' ? 0 : 50,
    );
    await world.edit(api, (editor) =>
      editor.updateNode(editor.getNodeById('group'), { fills: solid('green') }),
    );
    expect(api.getEntity('child').read(FillLayers).layers).toEqual(
      solid('green'),
    );
    expect(api.getNodeById('child')).not.toHaveProperty('fills');
    expect(peer.getNodeIds()).toEqual(['peer']);
  },
);

it('keeps render-only writes out of source installation and empty batches out of public reads', async () => {
  const before = structuredClone(api.getNodes());
  const install = jest.spyOn(api, 'setNodes');
  await world.edit(
    api,
    (editor) => editor.updateNodes([rect('a', 75)], false),
    'NEVER',
  );
  expect(install).not.toHaveBeenCalled();
  expect(api.getNodes()).toEqual(before);
  expect(api.getEntity('a').read(Rect).width).toBe(75);
  const read = jest.spyOn(api, 'getNodes'),
    state = jest.spyOn(api, 'getAppState');
  const single = jest.spyOn(api, 'updateNode');
  // An empty update does not itself record; exercise that direct public boundary.
  api.updateNodes([]);
  expect(read).not.toHaveBeenCalled();
  expect(state).not.toHaveBeenCalled();
  expect(single).not.toHaveBeenCalled();
});

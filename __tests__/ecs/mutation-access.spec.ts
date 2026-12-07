import {
  Binding,
  FillLayers,
  MaterialDirty,
  Parent,
  Rect,
  Transform,
  registerIconifyIconSet,
  unregisterIconifyIconSet,
  type API,
  type RectSerializedNode,
  type SerializedNode,
} from '../../packages/ecs/src';
import * as history from '../../packages/ecs/src/history';
import {
  mutateElement,
  syncInheritedPresentation,
} from '../../packages/ecs/src/history';
import {
  mutateElementWithAccess,
  syncInheritedPresentationWithAccess,
} from '../../packages/ecs/src/history/ElementsChange';
import type {
  ElementMutationAccess,
  PresentationAccess,
  EdgeBindingAccess,
} from '../../packages/ecs/src/history/mutation-access';
import {
  syncEdgeBindingForEntity,
  syncEdgeBindingForEntityWithAccess,
} from '../../packages/ecs/src/utils/binding/sync-edge-entity';
import { createDocumentWorld } from '../helpers/ecs-document';

const rect = (id: string, x = 0): RectSerializedNode => ({
  id,
  type: 'rect',
  x,
  y: 0,
  width: 40,
  height: 30,
  zIndex: 0,
  fills: [{ type: 'solid', value: 'red' }],
});
const solid = (value: string) => [{ type: 'solid' as const, value }];
let world: Awaited<ReturnType<typeof createDocumentWorld>>, api: API, peer: API;
beforeAll(async () => {
  registerIconifyIconSet('access-test', {
    width: 20,
    height: 20,
    icons: {
      one: { body: '<path d="M0 0L20 0L10 20Z" fill="currentColor"/>' },
      two: {
        body: '<path d="M0 0L10 0L5 10Z" fill="currentColor"/><path d="M10 10L20 10L15 20Z" fill="currentColor"/>',
      },
    },
  });
  world = await createDocumentWorld(2);
  [api, peer] = world.apis;
});
beforeEach(async () => {
  await world.reset(api, [rect('a'), rect('b', 100)]);
  await world.reset(peer, [rect('peer')]);
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  unregisterIconifyIconSet('access-test');
  await world?.dispose();
});

/** Test adapter only: the canonical source remains the real mutable API. */
function accessFor(editor: API): ElementMutationAccess {
  return {
    getAppState: () => editor.getAppState(),
    getNodes: () => editor.getNodes(),
    getCommands: () => editor.getCommands(),
    getNodeById: (id) => editor.getNodeById(id),
    getEntity: (node) => editor.getEntity(node),
    getCamera: () => editor.getCamera(),
    runAtNextTick: (fn) => editor.runAtNextTick(fn),
    getNodeByEntity: (entity) => editor.getNodeByEntity(entity),
    deselectNodes: (nodes) => editor.deselectNodes(nodes),
    unhighlightNodes: (nodes) => editor.unhighlightNodes(nodes),
  };
}
function presentationFor(editor: API): PresentationAccess {
  return {
    getAppState: () => editor.getAppState(),
    getNodes: () => editor.getNodes(),
    getCommands: () => editor.getCommands(),
  };
}
function bindingFor(editor: API): EdgeBindingAccess {
  return {
    getNodeById: (id) => editor.getNodeById(id),
    getEntity: (node) => editor.getEntity(node),
  };
}

describe.each(['legacy', 'access'] as const)('%s mutation entry', (mode) => {
  it('uses current state readers with the original receiver and generates metadata once', async () => {
    const node = api.getNodeById('a'),
      before = structuredClone(node);
    const access = accessFor(api),
      target = mode === 'legacy' ? api : access;
    const read = target.getAppState;
    const calls: string[] = [];
    const getter = jest.spyOn(target, 'getAppState');
    getter.mockImplementationOnce(function () {
      expect(this).toBe(target);
      calls.push('first');
      getter.mockImplementation(function () {
        expect(this).toBe(target);
        calls.push('replacement');
        return read.call(target);
      });
      return read.call(target);
    });
    await world.edit(api, (editor) => {
      try {
        const result =
          mode === 'legacy'
            ? mutateElement(
                editor.getEntity(node),
                node,
                { width: 75 },
                [],
                editor,
              )
            : mutateElementWithAccess(
                editor.getEntity(node),
                node,
                { width: 75 },
                [],
                access,
              );
        expect(result).toBe(node);
      } finally {
        getter.mockRestore();
      }
    });
    expect(calls).toEqual(['first', 'replacement']);
    expect(node.version).toBe((before.version ?? 0) + 1);
    expect(Number.isFinite(node.versionNonce)).toBe(true);
    expect(Number.isFinite(node.updated)).toBe(true);
    expect(api.getEntity('a').read(Rect).width).toBe(75);
    const view = api.getNodesSnapshot().find((n) => n.id === 'a')!;
    expect(view).toEqual(node);
    expect(view).not.toBe(node);
    await world.history(api, 'undo');
    expect(api.getNodeById('a').width).toBe(40);
    expect(peer.getNodeIds()).toEqual(['peer']);
  });

  it('preserves an original reader error after the input write and before components and metadata', async () => {
    const node = api.getNodeById('a'),
      before = structuredClone(node);
    const access = accessFor(api),
      target = mode === 'legacy' ? api : access;
    const read = target.getAppState,
      failure = new Error('original state-reader error');
    const getter = jest
      .spyOn(target, 'getAppState')
      .mockImplementationOnce(() => read.call(target))
      .mockImplementationOnce(() => {
        throw failure;
      });
    await expect(
      world.edit(api, (editor) => {
        try {
          if (mode === 'legacy')
            mutateElement(
              editor.getEntity(node),
              node,
              { width: 75 },
              [],
              editor,
            );
          else
            mutateElementWithAccess(
              editor.getEntity(node),
              node,
              { width: 75 },
              [],
              access,
            );
        } finally {
          getter.mockRestore();
        }
      }),
    ).rejects.toBe(failure);
    expect(node.width).toBe(75);
    expect(api.getEntity('a').read(Rect).width).toBe(40);
    expect(node.version).toBe(before.version);
    expect(node.versionNonce).toBe(before.versionNonce);
    expect(node.updated).toBe(before.updated);
    await world.edit(api, (editor) => editor.updateNode(node, { width: 80 }));
    expect(api.getEntity('a').read(Rect).width).toBe(80);
    await world.history(api, 'undo');
    expect(api.getNodeById('a').width).toBe(40);
  });

  it('applies inherited presentation without writing it or metadata back into the source', async () => {
    const node = api.getNodeById('a'),
      before = structuredClone(node);
    const access = presentationFor(api),
      target = mode === 'legacy' ? api : access;
    const state = jest.spyOn(target, 'getAppState'),
      nodes = jest.spyOn(target, 'getNodes'),
      commands = jest.spyOn(target, 'getCommands');
    await world.edit(
      api,
      (editor) => {
        try {
          if (mode === 'legacy')
            syncInheritedPresentation(
              editor.getEntity(node),
              node,
              { fills: solid('blue') },
              editor,
            );
          else
            syncInheritedPresentationWithAccess(
              editor.getEntity(node),
              node,
              { fills: solid('blue') },
              access,
            );
          expect(state).toHaveBeenCalledTimes(1);
          expect(nodes).not.toHaveBeenCalled();
          expect(commands).not.toHaveBeenCalled();
        } finally {
          state.mockRestore();
          nodes.mockRestore();
          commands.mockRestore();
        }
      },
      'NEVER',
    );
    expect(api.getEntity('a').read(FillLayers).layers).toEqual(solid('blue'));
    expect(node).toEqual(before);
    expect(api.getHistoryState()).toEqual({ canUndo: false, canRedo: false });
    await world.edit(api, (editor) =>
      editor.updateNode(node, { fills: solid('green') }),
    );
    expect(api.getEntity('a').read(FillLayers).layers).toEqual(solid('green'));
  });

  it('uses only presentation facets when rebuilding real icon primitives', async () => {
    await world.reset(api, [
      {
        id: 'icon',
        type: 'iconfont',
        x: 0,
        y: 0,
        width: 20,
        height: 20,
        zIndex: 0,
        iconFontFamily: 'access-test',
        iconFontName: 'one',
        fills: solid('red'),
      } as SerializedNode,
    ]);
    const node = api.getNodeById('icon'),
      before = structuredClone(node);
    const projected = { ...node, iconFontName: 'two' } as SerializedNode;
    const access = presentationFor(api),
      target = mode === 'legacy' ? api : access;
    const nodes = jest.spyOn(target, 'getNodes'),
      commands = jest.spyOn(target, 'getCommands');
    await world.edit(
      api,
      (editor) => {
        try {
          if (mode === 'legacy')
            syncInheritedPresentation(
              editor.getEntity(node),
              projected,
              { fills: solid('blue') },
              editor,
            );
          else
            syncInheritedPresentationWithAccess(
              editor.getEntity(node),
              projected,
              { fills: solid('blue') },
              access,
            );
          expect(nodes).toHaveBeenCalledTimes(1);
          expect(commands).toHaveBeenCalled();
        } finally {
          nodes.mockRestore();
          commands.mockRestore();
        }
      },
      'NEVER',
    );
    const children = api.getEntity('icon').read(Parent).children;
    expect(children).toHaveLength(2);
    for (const child of children)
      expect(child.read(FillLayers).layers).toEqual(solid('blue'));
    expect(node).toEqual(before);
    expect(peer.getNodeIds()).toEqual(['peer']);
  });

  async function edge() {
    await world.reset(api, [
      rect('a'),
      rect('b', 100),
      {
        id: 'edge',
        type: 'line',
        zIndex: 0,
        fromId: 'a',
        toId: 'b',
        x1: 0,
        y1: 0,
        x2: 0,
        y2: 0,
      } as SerializedNode,
    ]);
    return api.getNodeById('edge');
  }
  it('resolves both live endpoints through current lookup methods on a narrow binding context', async () => {
    const node = await edge(),
      beforeVersion = node.version;
    const access = bindingFor(api),
      target = mode === 'legacy' ? api : access;
    const lookup = target.getNodeById,
      calls: string[] = [];
    const getter = jest.spyOn(target, 'getNodeById');
    getter.mockImplementationOnce(function (id) {
      expect(this).toBe(target);
      calls.push(id);
      getter.mockImplementation(function (next) {
        expect(this).toBe(target);
        calls.push(next);
        return lookup.call(target, next);
      });
      return lookup.call(target, id);
    });
    await world.edit(
      api,
      (editor) => {
        try {
          if (mode === 'legacy')
            syncEdgeBindingForEntity(editor, editor.getEntity(node), node);
          else
            syncEdgeBindingForEntityWithAccess(
              access,
              editor.getEntity(node),
              node,
            );
        } finally {
          getter.mockRestore();
        }
      },
      'NEVER',
    );
    expect(calls).toEqual(['a', 'b']);
    const binding = api.getEntity('edge').read(Binding);
    expect(binding.from.isSame(api.getEntity('a'))).toBe(true);
    expect(binding.to.isSame(api.getEntity('b'))).toBe(true);
    const transform = api.getEntity('edge').read(Transform).translation;
    expect(transform.x).toBeCloseTo(node.x);
    expect(transform.y).toBeCloseTo(node.y);
    expect(node.version).toBe(beforeVersion);
  });

  it('keeps removed bindings and the exact lookup error when endpoint resolution throws', async () => {
    const node = await edge(),
      before = structuredClone(node),
      entity = api.getEntity(node);
    expect(entity.has(Binding)).toBe(true);
    const access = bindingFor(api),
      target = mode === 'legacy' ? api : access;
    const failure = new Error('original endpoint lookup error');
    const getter = jest
      .spyOn(target, 'getNodeById')
      .mockImplementationOnce(() => {
        throw failure;
      });
    await expect(
      world.edit(
        api,
        (editor) => {
          try {
            if (mode === 'legacy')
              syncEdgeBindingForEntity(editor, entity, node);
            else syncEdgeBindingForEntityWithAccess(access, entity, node);
          } finally {
            getter.mockRestore();
          }
        },
        'NEVER',
      ),
    ).rejects.toBe(failure);
    expect(entity.has(Binding)).toBe(false);
    expect(node).toEqual(before);
    await world.edit(
      api,
      (editor) => editor.updateNode(node, { fromId: 'a' }),
      'NEVER',
    );
    expect(entity.has(Binding)).toBe(true);
    expect(peer.getNodeIds()).toEqual(['peer']);
  });

  it('keeps delayed material work on the following real frame without regenerating metadata', async () => {
    await world.reset(api, [{ ...rect('a'), filter: 'blur(2px)' }]);
    const node = api.getNodeById('a'),
      beforeVersion = node.version ?? 0;
    const access = accessFor(api),
      target = mode === 'legacy' ? api : access;
    const schedule = target.runAtNextTick,
      calls: string[] = [];
    const task = jest
      .spyOn(target, 'runAtNextTick')
      .mockImplementation(function (callback) {
        expect(this).toBe(target);
        calls.push('schedule');
        schedule.call(target, () => {
          calls.push('task');
          return callback();
        });
      });
    await world.edit(api, (editor) => {
      try {
        if (mode === 'legacy')
          mutateElement(
            editor.getEntity(node),
            node,
            { width: 75 },
            [],
            editor,
          );
        else
          mutateElementWithAccess(
            editor.getEntity(node),
            node,
            { width: 75 },
            [],
            access,
          );
      } finally {
        task.mockRestore();
      }
    });
    expect(calls).toEqual(['schedule']);
    const metadata = {
      version: node.version,
      versionNonce: node.versionNonce,
      updated: node.updated,
    };
    await world.frame();
    expect(calls).toEqual(['schedule', 'task']);
    expect(api.getEntity('a').has(MaterialDirty)).toBe(true);
    expect(node.version).toBe(beforeVersion + 1);
    expect(node).toMatchObject(metadata);
  });
});

it('keeps explicit access functions out of the existing history barrel', () => {
  expect(history).not.toHaveProperty('mutateElementWithAccess');
  expect(history).not.toHaveProperty('syncInheritedPresentationWithAccess');
});

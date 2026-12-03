import { Rect, type API, type SerializedNode } from '../../packages/ecs/src';
import { createDocumentWorld } from '../helpers/ecs-document';
import { observeApiWriteJournal } from '../helpers/ecs-write-journal';

const rect = (id: string, width = 40): SerializedNode => ({
  id,
  type: 'rect',
  x: 0,
  y: 0,
  width,
  height: 30,
  zIndex: 0,
  fills: [],
});
let world: Awaited<ReturnType<typeof createDocumentWorld>>;
let api: API, other: API;
let observer: ReturnType<typeof observeApiWriteJournal>;
beforeAll(async () => {
  world = await createDocumentWorld(2);
  [api, other] = world.apis;
});
beforeEach(async () => {
  await world.reset(api, [rect('a'), rect('b'), rect('c')]);
  await world.reset(other, [rect('b', 80)]);
  observer = observeApiWriteJournal(world.apis, api, {
    appState: true,
    generatedDeletions: true,
  });
  await world.edit(api, () => {});
  observer.reports.length = 0;
});
afterEach(() => observer.dispose());
afterAll(async () => {
  await world?.dispose();
});
const last = () => observer.reports.at(-1)!;
async function removeB() {
  await world.edit(api, (editor) => {
    editor.deleteNodesById(['b']);
    observer.capture(['b']);
    observer.captureAppState();
  });
}

it('matches declared deletion values but preserves the real stable-omission reuse difference', async () => {
  await removeB();
  expect(last()).toMatchObject({
    equivalent: true,
    appStateEquivalent: true,
    acceptedDeletionIds: expect.arrayContaining(['b']),
    runtimeEligible: false,
  });
  const before = observer.journal.inspect().elements.get('b')!;
  expect(before).toMatchObject({ isDeleted: true, width: 40 });
  expect(Number.isFinite(before.updated)).toBe(true);
  expect(Number.isSafeInteger(before.versionNonce)).toBe(true);
  await world.edit(api, () => {});
  expect(last()).toMatchObject({
    equivalent: true,
    snapshotReuseEquivalent: false,
    runtimeEligible: false,
    reasons: expect.arrayContaining(['snapshot-reuse-divergence']),
  });
  expect(observer.journal.inspect().elements.get('b')).toEqual(before);
  expect(api.getNodeIds()).toEqual(['a', 'c']);
  expect(api.getEntity('b')).toBeUndefined();
});

it('tracks selection removal independently of generated document metadata', async () => {
  await world.edit(
    api,
    (editor) => {
      editor.selectNodes([editor.getNodeById('b')]);
      observer.captureAppState();
    },
    'NEVER',
  );
  await removeB();
  expect(last()).toMatchObject({
    equivalent: true,
    appStateEquivalent: true,
    acceptedDeletionIds: expect.arrayContaining(['b']),
  });
  expect(api.getAppState().layersSelected).toEqual([]);
  expect(other.getEntity('b').read(Rect).width).toBe(80);
});

it('does not infer undeclared deletion authority from the actual snapshot', async () => {
  await world.edit(api, (editor) => {
    editor.deleteNodesById(['b']);
    observer.captureAppState();
  });
  expect(last()).toMatchObject({
    equivalent: false,
    differingIds: expect.arrayContaining(['b']),
    reasons: expect.arrayContaining(['omitted-source-records']),
  });
  expect(last().acceptedDeletionIds).not.toContain('b');
  expect(api.getNodeIds()).toEqual(['a', 'c']);
});

it('does not conceal an undeclared live-node edit alongside a declared deletion', async () => {
  await world.edit(api, (editor) => {
    editor.updateNode(editor.getNodeById('a'), { width: 90 });
    editor.deleteNodesById(['b']);
    observer.capture(['b']);
    observer.captureAppState();
  });
  expect(last()).toMatchObject({
    equivalent: false,
    differingIds: ['a'],
    acceptedDeletionIds: expect.arrayContaining(['b']),
  });
  expect(api.getEntity('a').read(Rect).width).toBe(90);
  await world.edit(api, () => {});
  expect(last()).toMatchObject({
    equivalent: true,
    runtimeEligible: false,
    reasons: expect.arrayContaining(['write-journal-divergence']),
  });
});

it('cancels deletion intent on a declared same-frame resurrection', async () => {
  await world.edit(api, (editor) => {
    editor.deleteNodesById(['b']);
    observer.capture(['b']);
    editor.updateNodes([rect('b', 88)]);
    observer.capture(['b']);
    observer.captureAppState();
  });
  expect(last()).toMatchObject({ equivalent: true, runtimeEligible: false });
  expect(last().acceptedDeletionIds).not.toContain('b');
  expect(api.getEntity('b').read(Rect).width).toBe(88);
  expect(api.getNodeIds()).toEqual(['a', 'c', 'b']);
});

it('matches declared resurrection in a later record without retaining a deleted live node', async () => {
  await removeB();
  await world.edit(api, (editor) => {
    editor.updateNodes([rect('b', 85)]);
    observer.capture(['b']);
    observer.captureAppState();
  });
  expect(last()).toMatchObject({ equivalent: true, runtimeEligible: false });
  expect(last().acceptedDeletionIds).not.toContain('b');
  expect(api.getEntity('b').read(Rect).width).toBe(85);
  expect(observer.journal.inspect().elements.get('b')!.isDeleted).not.toBe(
    true,
  );
});

it('keeps undo/redo as explicit history fallback while preserving actual document restoration', async () => {
  await removeB();
  await world.history(api, 'undo');
  expect(api.getEntity('b').read(Rect).width).toBe(40);
  expect(last().reasons).toContain('history');
  await world.history(api, 'redo');
  expect(api.getEntity('b')).toBeUndefined();
  expect(last().runtimeEligible).toBe(false);
  expect(last().acceptedDeletionIds).not.toContain('b');
  expect(other.getEntity('b').read(Rect).width).toBe(80);
});

it('does not reuse intent from a cancelled callback or a partially failed edit', async () => {
  const controller = new AbortController();
  const pending = api.edit(
    (editor) => {
      editor.deleteNodesById(['b']);
      observer.capture(['b']);
    },
    { signal: controller.signal },
  );
  controller.abort();
  await world.frame();
  expect(await pending).toBe(false);
  await expect(
    world.edit(api, (editor) => {
      editor.deleteNodesById(['b']);
      observer.capture(['b']);
      throw new Error('partial deletion');
    }),
  ).rejects.toThrow('partial deletion');
  observer.journal.invalidate('exception');
  await world.edit(api, () => {});
  expect(last()).toMatchObject({
    equivalent: false,
    runtimeEligible: false,
    reasons: expect.arrayContaining(['exception', 'omitted-source-records']),
  });
  expect(last().acceptedDeletionIds).not.toContain('b');
  expect(api.getEntity('b')).toBeUndefined();
});

it('retires intent across remote document replacement without resurrecting removed records', async () => {
  await world.edit(
    api,
    (editor) => {
      editor.deleteNodesById(['b']);
      observer.capture(['b']);
      editor.replaceDocument([rect('remote')]);
      observer.journal.replace(
        new Map(editor.getNodes().map((node) => [node.id, node])),
      );
      observer.captureAppState();
    },
    'NEVER',
  );
  expect(last().reasons).toContain('document-replaced');
  expect(last().acceptedDeletionIds).not.toContain('b');
  expect(api.getNodeIds()).toEqual(['remote']);
  expect(api.getEntity('b')).toBeUndefined();
});

it('releases queued deletion IDs on disposal and preserves the default observer mode', async () => {
  observer.journal.remove(['b']);
  observer.dispose();
  expect(observer.journal.retainedDeletionIds()).toBe(0);
  expect(observer.journal.retainedRecords()).toBe(0);
  expect(() => observer.journal.remove([])).toThrow('Retired');
  expect(api.getNodeIds()).toEqual(['a', 'b', 'c']);
  observer = observeApiWriteJournal(world.apis, api);
  await world.edit(api, () => {});
  await world.edit(api, (editor) => {
    editor.deleteNodesById(['b']);
    observer.capture(['b']);
  });
  expect(last().acceptedDeletionIds).toBeUndefined();
  expect(last().reasons).toContain('omitted-source-records');
});

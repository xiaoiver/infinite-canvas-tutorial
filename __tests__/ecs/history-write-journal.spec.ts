import {
  Rect,
  type API,
  type RectSerializedNode,
  type SerializedNode,
} from '../../packages/ecs/src';
import { createDocumentWorld } from '../helpers/ecs-document';
import { observeApiWriteJournal } from '../helpers/ecs-write-journal';

const rect = (
  id: string,
  patch: Partial<SerializedNode> = {},
): SerializedNode =>
  ({
    id,
    type: 'rect',
    x: 0,
    y: 0,
    width: 40,
    height: 30,
    zIndex: 0,
    fills: [{ type: 'solid', value: 'red' }],
    ...patch,
  } as SerializedNode);
let world: Awaited<ReturnType<typeof createDocumentWorld>>;
let api: API, other: API;
let observer: ReturnType<typeof observeApiWriteJournal>;
beforeAll(async () => {
  world = await createDocumentWorld(2);
  [api, other] = world.apis;
});
beforeEach(async () => {
  await world.reset(api, [rect('a'), rect('b')]);
  await world.reset(other, [rect('a', { width: 80 })]);
  observer = observeApiWriteJournal(world.apis, api);
  // Existing stores retain tombstones from earlier documents. Observe that
  // previous side explicitly before checking any declared command.
  await world.edit(api, () => {});
  expect(observer.reports[0].reasons).toContain('unchecked-baseline-bootstrap');
  observer.reports.length = 0;
});
afterEach(() => {
  observer.dispose();
  api.onchange = undefined;
});
afterAll(async () => {
  await world?.dispose();
});
const last = () => observer.reports.at(-1)!;

it('mirrors normalized updates/additions and no-op commits without certifying the runtime', async () => {
  await world.edit(api, (editor) => {
    editor.updateNodes([rect('a', { width: 70 }), rect('c', { x: 90 })]);
    observer.capture(['a', 'c']);
  });
  expect(last()).toMatchObject({
    equivalent: true,
    runtimeEligible: false,
    mode: 'full-scan',
  });
  expect(api.getEntity('a').read(Rect).width).toBe(70);
  await world.edit(api, () => {});
  expect(last()).toMatchObject({
    equivalent: true,
    proposal: 'reuse-candidate',
    runtimeEligible: false,
  });
  expect(last().reasons).toEqual(
    expect.arrayContaining(['legacy-runtime-source', 'app-state-not-modelled']),
  );
  expect(api.exportIcDocument().elements.find((n) => n.id === 'a').width).toBe(
    70,
  );
});

it('finds a retained nested alias changed after unrelated and no-op commits', async () => {
  const retained = (api.getNodeById('a') as RectSerializedNode).fills[0] as {
    value: string;
  };
  await world.edit(api, (editor) => {
    editor.updateNode(editor.getNodeById('b'), { width: 90 });
    observer.capture(['b']);
  });
  await world.edit(api, () => {});
  expect(last().equivalent).toBe(true);
  retained.value = 'blue';
  await world.edit(api, () => {});
  expect(last()).toMatchObject({
    equivalent: false,
    differingIds: ['a'],
    runtimeEligible: false,
  });
  await world.edit(api, () => {});
  expect(last()).toMatchObject({
    equivalent: true,
    proposal: 'full-scan',
    reasons: expect.arrayContaining(['write-journal-divergence']),
  });
});

it('detects an omitted edit even when the same callback declares another updated node', async () => {
  await world.edit(api, (editor) => {
    editor.updateNode(editor.getNodeById('a'), { height: 75 });
    editor.updateNode(editor.getNodeById('b'), { width: 90 });
    observer.capture(['b']);
  });
  expect(last()).toMatchObject({ equivalent: false, differingIds: ['a'] });
  expect(api.getEntity('a').read(Rect).height).toBe(75);
});

it('does not confuse detached mirror records with ownership of aliased API input', async () => {
  const input = rect('a');
  await world.edit(api, (editor) => {
    editor.updateNodes([input]);
    observer.capture(['a']);
  });
  ((input as RectSerializedNode).fills[0] as { value: string }).value = 'green';
  await world.edit(api, () => {});
  expect(last()).toMatchObject({ equivalent: false, differingIds: ['a'] });
});

it('keeps generated deletion metadata on fallback and mirrors resurrection', async () => {
  await world.edit(api, (editor) => {
    editor.deleteNodesById(['b']);
    observer.capture(['b']);
  });
  expect(last().reasons).toContain('omitted-source-records');
  await world.edit(api, () => {});
  expect(last().reasons).toContain('omitted-source-records');
  await world.edit(api, (editor) => {
    editor.updateNodes([rect('b', { x: 100 })]);
    observer.capture(['b']);
  });
  expect(last().equivalent).toBe(true);
  expect(api.getEntity('b')).toBeDefined();
});

it('keeps replacement on fallback and observes real undo/redo without restoring obsolete data', async () => {
  await world.edit(api, (editor) => {
    editor.updateNode(editor.getNodeById('a'), { width: 70 });
    observer.capture(['a']);
  });
  const beforeUndo = observer.reports.length;
  await world.history(api, 'undo');
  expect(
    observer.reports
      .slice(beforeUndo)
      .some((report) => report.differingIds?.includes('a')),
  ).toBe(true);
  expect(last().reasons).toContain('history');
  expect(api.getEntity('a').read(Rect).width).toBe(40);
  await world.history(api, 'redo');
  expect(api.getEntity('a').read(Rect).width).toBe(70);
  await world.edit(
    api,
    (editor) => {
      editor.replaceDocument([rect('replacement')]);
      observer.journal.replace(
        new Map(editor.getNodes().map((node) => [node.id, node])),
      );
    },
    'NEVER',
  );
  expect(last()).toMatchObject({
    runtimeEligible: false,
    reasons: expect.arrayContaining([
      'document-replaced',
      'write-journal-divergence',
    ]),
  });
  expect(api.getNodeIds()).toEqual(['replacement']);
  expect(other.getNodeIds()).toEqual(['a']);
});

it('excludes other canvases even during nested record callbacks, and does not infer document trust from app state', async () => {
  const count = observer.reports.length;
  await world.edit(other, (editor) =>
    editor.updateNode(editor.getNodeById('a'), { width: 95 }),
  );
  expect(observer.reports).toHaveLength(count);
  api.onchange = () => other.record('NEVER');
  await world.edit(api, (editor) =>
    editor.setAppState({ filter: 'blur(1px)' }),
  );
  expect(observer.reports).toHaveLength(count + 1);
  expect(last()).toMatchObject({ equivalent: true, runtimeEligible: false });
  expect(api.getEntity('a').read(Rect).width).toBe(40);
  expect(other.getEntity('a').read(Rect).width).toBe(95);
});

it('keeps cancelled and thrown callbacks out of clean proposals and restores instrumentation on disposal', async () => {
  const cancelled = new AbortController();
  cancelled.abort();
  const pending = api.edit(
    () => {
      throw new Error('must not run');
    },
    { signal: cancelled.signal },
  );
  await world.frame();
  expect(await pending).toBe(false);
  expect(observer.reports).toHaveLength(0);
  await expect(
    world.edit(api, (editor) => {
      observer.journal.invalidate('exception');
      editor.updateNode(editor.getNodeById('a'), { width: 65 });
      throw new Error('partial write');
    }),
  ).rejects.toThrow('partial write');
  await world.edit(api, () => {});
  expect(last()).toMatchObject({
    equivalent: false,
    differingIds: ['a'],
    reasons: expect.arrayContaining(['exception']),
  });
  const reports = observer.reports.length;
  observer.dispose();
  expect(observer.journal.retainedRecords()).toBe(0);
  await world.edit(api, () => {});
  expect(observer.reports).toHaveLength(reports);
  expect(Object.hasOwn(api, 'record')).toBe(false);
});

it('preserves the real baseline error and keeps its diagnostics invalidated after repair', async () => {
  const uncloneable = () => {};
  await expect(
    world.edit(api, (editor) => {
      Object.assign(editor.getNodeById('a'), { journalTestValue: uncloneable });
    }),
  ).rejects.toThrow();
  expect(observer.reports).toHaveLength(0);
  Reflect.deleteProperty(api.getNodeById('a'), 'journalTestValue');
  await world.edit(api, () => {});
  expect(last()).toMatchObject({
    equivalent: true,
    proposal: 'full-scan',
    reasons: expect.arrayContaining(['baseline-error']),
  });
});

it('rejects overlapping observers and restores global comparison identity', () => {
  expect(() => observeApiWriteJournal(world.apis, other)).toThrow('Only one');
  observer.dispose();
  expect(() => observer.capture([])).toThrow('Retired');
  const second = observeApiWriteJournal(world.apis, other);
  second.dispose();
  expect(Object.hasOwn(api, 'record')).toBe(false);
  expect(Object.hasOwn(other, 'record')).toBe(false);
});

it("preserves a throwing document getter's exact error before any mirror inspection", async () => {
  const error = new Error('original document getter');
  await expect(
    world.edit(api, (editor) => {
      Object.defineProperty(editor.getNodeById('a'), 'journalTestValue', {
        enumerable: true,
        configurable: true,
        get() {
          throw error;
        },
      });
    }),
  ).rejects.toBe(error);
  expect(observer.reports).toHaveLength(0);
  Reflect.deleteProperty(api.getNodeById('a'), 'journalTestValue');
  await world.edit(api, () => {});
  expect(last().reasons).toContain('baseline-error');
});

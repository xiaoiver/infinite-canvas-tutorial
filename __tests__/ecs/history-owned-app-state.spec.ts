import { Rect, type API, type SerializedNode } from '../../packages/ecs/src';
import { createDocumentWorld } from '../helpers/ecs-document';
import { observeApiWriteJournal } from '../helpers/ecs-write-journal';

const rect = (id: string): SerializedNode => ({
  id,
  type: 'rect',
  x: 0,
  y: 0,
  width: 40,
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
  await world.reset(api, [rect('a'), rect('b')]);
  await world.reset(other, [rect('a')]);
  await world.edit(
    api,
    (editor) => editor.setAppState({ variables: {} }),
    'NEVER',
  );
  api.clearHistory();
  observer = observeApiWriteJournal(world.apis, api, { appState: true });
  await world.edit(api, () => {});
  observer.reports.length = 0;
});
afterEach(() => observer.dispose());
afterAll(async () => {
  await world?.dispose();
});
const last = () => observer.reports.at(-1)!;

it('mirrors normalized selection, filter and variables while remaining runtime-ineligible', async () => {
  await world.edit(api, (editor) => {
    editor.selectNodes([editor.getNodeById('a')]);
    editor.setAppState({
      filter: 'blur(1px)',
      variables: { color: { type: 'color', value: 'red' } },
    });
    // Variable refresh can normalize document records as well as state.
    observer.capture(['a', 'b']);
    observer.captureAppState();
  });
  expect(last()).toMatchObject({
    equivalent: true,
    appStateEquivalent: true,
    runtimeEligible: false,
  });
  expect(last().reasons).toEqual(
    expect.arrayContaining([
      'app-state-values-only',
      'whole-snapshot-flags-not-modelled',
    ]),
  );
  expect(api.getAppState().layersSelected).toEqual(['a']);
  await world.edit(api, () => {});
  expect(last().appStateEquivalent).toBe(true);
});

it('detects a retained variables alias after an unrelated node commit and keeps fallback after reconciliation', async () => {
  await world.edit(api, (editor) => {
    editor.setAppState({
      variables: { color: { type: 'color', value: 'red' } },
    });
    observer.captureAppState();
  });
  const alias = api.getAppState().variables.color as { value: string };
  await world.edit(api, (editor) => {
    editor.updateNode(editor.getNodeById('b'), { width: 90 });
    observer.capture(['b']);
  });
  expect(last().appStateEquivalent).toBe(true);
  alias.value = 'blue';
  await world.edit(api, () => {});
  expect(last()).toMatchObject({
    equivalent: false,
    appStateEquivalent: false,
    differingIds: [],
    reasons: expect.arrayContaining(['app-state-journal-divergence']),
  });
  await world.edit(api, () => {});
  expect(last()).toMatchObject({
    appStateEquivalent: true,
    runtimeEligible: false,
    proposal: 'full-scan',
    reasons: expect.arrayContaining(['app-state-journal-divergence']),
  });
});

it('does not let a declared state edit conceal a missing document write in the same frame', async () => {
  await world.edit(api, (editor) => {
    editor.updateNode(editor.getNodeById('a'), { width: 75 });
    editor.setAppState({ filter: 'blur(1px)' });
    observer.captureAppState();
  });
  expect(last()).toMatchObject({
    equivalent: false,
    appStateEquivalent: true,
    differingIds: ['a'],
  });
  expect(api.getEntity('a').read(Rect).width).toBe(75);
});

it('checks undeclared app-state changes independently of a declared node edit', async () => {
  await world.edit(api, (editor) => {
    editor.updateNode(editor.getNodeById('b'), { width: 90 });
    observer.capture(['b']);
    editor.setAppState({ filter: 'blur(2px)' });
  });
  expect(last()).toMatchObject({
    equivalent: false,
    appStateEquivalent: false,
    differingIds: [],
  });
  expect(api.getEntity('b').read(Rect).width).toBe(90);
});

it('retains ECS transient-state filtering and canvas isolation', async () => {
  const count = observer.reports.length;
  await world.edit(other, (editor) =>
    editor.setAppState({ filter: 'blur(3px)' }),
  );
  expect(observer.reports).toHaveLength(count);
  await world.edit(api, (editor) =>
    editor.setAppState({
      cameraX: 100,
      loading: true,
      layersHighlighted: ['a'],
    }),
  );
  expect(last()).toMatchObject({
    equivalent: true,
    appStateEquivalent: true,
    runtimeEligible: false,
  });
  expect(api.getAppState().filter).toBe('');
  expect(other.getAppState().filter).toBe('blur(3px)');
});

it('observes state undo/redo sequences without replacing the real restored state', async () => {
  await world.edit(api, (editor) => {
    editor.setAppState({ filter: 'blur(1px)' });
    observer.captureAppState();
  });
  const before = observer.reports.length;
  await world.history(api, 'undo');
  expect(api.getAppState().filter).toBe('');
  expect(
    observer.reports
      .slice(before)
      .some((report) => report.appStateEquivalent === false),
  ).toBe(true);
  expect(last().reasons).toContain('history');
  await world.history(api, 'redo');
  expect(api.getAppState().filter).toBe('blur(1px)');
  expect(last().runtimeEligible).toBe(false);
});

it('models selection changes from replacement while keeping generated deletion records on fallback', async () => {
  await world.edit(
    api,
    (editor) => {
      editor.selectNodes([editor.getNodeById('a')]);
      observer.captureAppState();
    },
    'NEVER',
  );
  await world.edit(
    api,
    (editor) => {
      editor.replaceDocument([rect('replacement')]);
      observer.journal.replace(
        new Map(editor.getNodes().map((node) => [node.id, node])),
      );
      observer.captureAppState();
    },
    'NEVER',
  );
  expect(last()).toMatchObject({
    appStateEquivalent: true,
    runtimeEligible: false,
    reasons: expect.arrayContaining([
      'document-replaced',
      'omitted-source-records',
    ]),
  });
  expect(api.getAppState().layersSelected).toEqual([]);
  expect(api.getNodeIds()).toEqual(['replacement']);
});

it('preserves cancelled and partially applied state commands without granting a clean proposal', async () => {
  const controller = new AbortController();
  controller.abort();
  expect(
    await api.edit(
      () => {
        throw new Error('must not run');
      },
      { signal: controller.signal },
    ),
  ).toBe(false);
  expect(observer.reports).toHaveLength(0);
  await expect(
    world.edit(api, (editor) => {
      observer.journal.invalidate('exception');
      editor.setAppState({ filter: 'blur(2px)' });
      throw new Error('partial state');
    }),
  ).rejects.toThrow('partial state');
  await world.edit(api, () => {});
  expect(last()).toMatchObject({
    appStateEquivalent: false,
    runtimeEligible: false,
    reasons: expect.arrayContaining([
      'exception',
      'app-state-journal-divergence',
    ]),
  });
  expect(api.getAppState().filter).toBe('blur(2px)');
});

it('restores the legacy observation mode and rejects state capture after disposal', async () => {
  observer.dispose();
  expect(() => observer.captureAppState()).toThrow('Retired');
  observer = observeApiWriteJournal(world.apis, api);
  await world.edit(api, () => {});
  expect(() => observer.captureAppState()).toThrow('Enable');
  await world.edit(api, () => {});
  expect(last().appStateEquivalent).toBeUndefined();
  expect(last().reasons).toContain('app-state-not-modelled');
});

it('does not infer document-write completeness from a declared variables update', async () => {
  await world.edit(api, (editor) => {
    editor.setAppState({
      variables: { color: { type: 'color', value: 'red' } },
    });
    observer.captureAppState();
  });
  expect(last()).toMatchObject({
    equivalent: false,
    appStateEquivalent: true,
    runtimeEligible: false,
  });
  expect(last().differingIds!.length).toBeGreaterThan(0);
  expect(last().reasons).toContain('write-journal-divergence');
});

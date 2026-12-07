import {
  FillLayers,
  Rect,
  ThemeMode,
  type API,
  type SerializedNode,
} from '../../packages/ecs/src';
import { Snapshot } from '../../packages/ecs/src/history/Snapshot';
import { createDocumentWorld } from '../helpers/ecs-document';

type Variables = NonNullable<ReturnType<API['getAppState']>['variables']>;
const variables = (value: string): Variables => {
  const color = {
    type: 'color' as const,
    value: [{ value }, { value: 'navy', theme: { Mode: 'Dark' } }],
  };
  return { color, alias: color };
};
const shape: SerializedNode = {
  id: 'a',
  type: 'rect',
  x: 0,
  y: 0,
  width: 40,
  height: 30,
  zIndex: 0,
  fills: [{ type: 'solid', value: '$color' }],
};
let world: Awaited<ReturnType<typeof createDocumentWorld>>, api: API, peer: API;
beforeAll(async () => {
  world = await createDocumentWorld(2);
  [api, peer] = world.apis;
});
beforeEach(async () => {
  for (const editor of [api, peer]) {
    await world.reset(editor, [structuredClone(shape)]);
    await world.edit(
      editor,
      (target) =>
        target.setAppState(
          { variables: variables('red'), themeMode: ThemeMode.LIGHT },
          { replaceVariables: true },
        ),
      'NEVER',
    );
    editor.clearHistory();
  }
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => world?.dispose());
const fill = (editor = api) => editor.getEntity('a').read(FillLayers).layers;
const corrupt = (table: Variables) => {
  const entries = table.color.value as {
    value: string;
    theme?: Record<string, string>;
  }[];
  entries[0].value = 'green';
  entries[1].theme!.Mode = 'Light';
};

it.each([
  ['undo', 'getter'],
  ['redo', 'getter'],
  ['undo', 'subscriber'],
  ['redo', 'subscriber'],
] as const)(
  'keeps repeated %s independent of a retained %s variables alias after it leaves live state',
  async (action, origin) => {
    const seen: Snapshot[] = [];
    const compare = Snapshot.prototype.maybeClone;
    jest
      .spyOn(Snapshot.prototype, 'maybeClone')
      .mockImplementation(function (this: Snapshot, ...args) {
        const next = compare.apply(this, args);
        seen.push(next);
        return next;
      });
    await world.edit(api, (editor) =>
      editor.setAppState({ variables: variables('blue') }),
    );
    if (action === 'redo') await world.history(api, 'undo');
    let notice: Variables | undefined;
    const stop = api.subscribe(({ appState }) => {
      notice = appState.variables;
    });
    try {
      await world.history(api, action);
    } finally {
      stop();
    }
    const expected = variables(action === 'undo' ? 'red' : 'blue');
    const retained =
      origin === 'getter' ? api.getAppState().variables : notice!;
    expect(retained).toEqual(expected);
    expect(retained.color).toBe(retained.alias);
    const opposite = action === 'undo' ? 'redo' : 'undo';
    await world.history(api, opposite);
    const live = structuredClone(api.getAppState().variables);
    const snapshotStates = seen.map((snapshot) =>
      structuredClone(snapshot.appState),
    );
    corrupt(retained);
    // The alias is inactive. It must affect neither the current source nor any
    // committed Snapshot; the repeated history traversal checks its retained delta.
    expect(api.getAppState().variables).toEqual(live);
    seen.forEach((snapshot, i) =>
      expect(snapshot.appState).toEqual(snapshotStates[i]),
    );
    await world.history(api, action);
    expect(api.getAppState().variables).toEqual(expected);
    expect(api.getAppState().variables).not.toBe(retained);
    expect(api.getAppState().variables.color).not.toBe(retained.color);
    expect(fill()).toEqual([
      { type: 'solid', value: action === 'undo' ? 'red' : 'blue' },
    ]);
    expect(api.getNodeById('a')).toMatchObject(shape);
    expect(api.getEntity('a').read(Rect).width).toBe(40);
    expect(api.getHistoryState()).toEqual({
      canUndo: action === 'redo',
      canRedo: action === 'undo',
    });
    expect(peer.getAppState().variables).toEqual(variables('red'));
    expect(fill(peer)).toEqual([{ type: 'solid', value: 'red' }]);
    expect(peer.getHistoryState()).toEqual({ canUndo: false, canRedo: false });
  },
);

it('keeps an undone variable deletion intact after a retained restored definition is changed', async () => {
  await world.edit(api, (editor) =>
    editor.setAppState({ variables: {} }, { replaceVariables: true }),
  );
  expect(api.getAppState().variables).toEqual({});
  await world.history(api, 'undo');
  const retained = api.getAppState().variables;
  await world.history(api, 'redo');
  corrupt(retained);
  expect(api.getAppState().variables).toEqual({});
  await world.history(api, 'undo');
  expect(api.getAppState().variables).toEqual(variables('red'));
  expect(fill()).toEqual([{ type: 'solid', value: 'red' }]);
});

it('preserves the current borrowed variables table for a filter-only undo and redo', async () => {
  await world.edit(api, (editor) =>
    editor.setAppState({ filter: 'blur(2px)' }),
  );
  const live = api.getAppState().variables;
  await world.history(api, 'undo');
  expect(api.getAppState().variables).toBe(live);
  expect(api.getAppState().filter).toBe('');
  await world.history(api, 'redo');
  expect(api.getAppState().variables).toBe(live);
  expect(api.getAppState().filter).toBe('blur(2px)');
});

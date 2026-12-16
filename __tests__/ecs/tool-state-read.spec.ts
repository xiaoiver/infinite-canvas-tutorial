import {
  DrawBrush,
  BrushType,
  Last,
  Pen,
  Selected,
  System,
  system,
  type API,
} from '../../packages/ecs/src';
import { registerSystemStateRead } from '../../packages/ecs/src/api-system-state';
import { createSelectionWorld } from '../helpers/ecs-selection';

let world: Awaited<ReturnType<typeof createSelectionWorld>>;
let api: API, peer: API;
let changeTool: (() => void) | undefined;
class ChangeToolAfterBrush extends System {
  execute() {
    const change = changeTool;
    changeTool = undefined;
    change?.();
  }
}
const ordinary = (owner: API) =>
  registerSystemStateRead(owner, (key) => owner.getAppState()[key]);
beforeAll(async () => {
  world = await createSelectionWorld(2, [
    () => {
      system((s) => s.after(DrawBrush).before(Last))(ChangeToolAfterBrush);
    },
  ]);
  [api, peer] = world.apis;
});
beforeEach(async () => {
  for (const owner of [api, peer]) {
    ordinary(owner);
    await world.reset(owner, []);
    owner.setAppState({ penbarSelected: Pen.SELECT });
  }
  await world.frames();
});
afterEach(() => {
  changeTool = undefined;
  ordinary(api);
  ordinary(peer);
});
afterAll(async () => world?.dispose());
const rect = (id: string) => ({
  id,
  type: 'rect' as const,
  x: 10,
  y: 10,
  width: 40,
  height: 30,
  zIndex: 0,
});

it('actual Select uses a canvas-local tool read to leave selection without rewriting the stored tool or its peer', async () => {
  for (const [owner, id] of [
    [api, 'a'],
    [peer, 'p'],
  ] as const) {
    await world.reset(owner, [rect(id)]);
    await world.edit(
      owner,
      (editor) => editor.selectNodes([editor.getNodeById(id)]),
      'NEVER',
    );
  }
  const values = { ...api.getAppState(), penbarSelected: Pen.HAND };
  registerSystemStateRead(api, (key) => values[key]);
  await world.frames();
  expect(api.getAppState().penbarSelected).toBe(Pen.SELECT);
  expect(api.getAppState().layersSelected).toEqual([]);
  expect(api.getEntity('a').has(Selected)).toBe(false);
  expect(peer.getAppState().layersSelected).toEqual(['p']);
  expect(peer.getEntity('p').has(Selected)).toBe(true);
});

it('actual DrawBrush rechecks the reader after queuing samples, then resumes ordinary drawing after restoration', async () => {
  api.setAppState({
    penbarSelected: Pen.BRUSH,
    penbarBrush: {
      ...api.getAppState().penbarBrush,
      brushType: BrushType.VANILLA,
      stamps: [],
      strokeWidth: 20,
    },
  });
  await world.frames();
  const values = { ...api.getAppState() };
  registerSystemStateRead(api, (key) => values[key]);
  const stroke = () => {
    world.dispatch(api, 'pointerdown', 20, 40);
    world.dispatch(api, 'pointermove', 80, 40);
    world.dispatch(api, 'pointerup', 120, 40);
  };
  stroke();
  changeTool = () => {
    values.penbarSelected = Pen.SELECT;
  };
  await world.frames();
  expect(api.getNodes().filter((n) => n.type === 'brush')).toEqual([]);
  expect(api.getAppState().penbarSelected).toBe(Pen.BRUSH);
  expect(api.isUndoStackEmpty()).toBe(true);
  expect(peer.getNodes()).toEqual([]);
  ordinary(api);
  await world.frames();
  stroke();
  await world.frames();
  expect(api.getNodes().filter((n) => n.type === 'brush')).toHaveLength(1);
  expect(api.getAppState().penbarSelected).toBe(Pen.SELECT);
  expect(api.isUndoStackEmpty()).toBe(false);
});

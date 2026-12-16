import { Pen } from '../../packages/ecs/src/components';
import { DrawRect } from '../../packages/ecs/src/systems/DrawRect';
import { DrawPencil } from '../../packages/ecs/src/systems/DrawPencil';

// Observable legacy getter order in mixed reads. These consumers are deliberately
// not split into a scalar read plus a second getAppState call in this migration.
const rectFields = [
  'penbarSelected',
  'penbarDrawRect',
  'penbarDrawTriangle',
  'penbarDrawPentagon',
  'penbarDrawHexagon',
  'penbarDrawEllipse',
  'penbarDrawLine',
  'penbarDrawRoughRect',
  'penbarDrawRoughEllipse',
  'penbarDrawRoughLine',
  'penbarDrawIconfont',
];
function fixture(kind: 'rect' | 'pencil', fail = false) {
  const events: string[] = [];
  const original = new Error('legacy field failure');
  const state = new Proxy(
    {},
    {
      get(_target, key) {
        events.push(String(key));
        if (key === 'penbarSelected') return Pen.SELECT;
        if (kind === 'rect' && fail) throw original;
        if (key === 'penbarPencil')
          return {
            get freehand() {
              events.push('freehand');
              if (fail) throw original;
              return false;
            },
          };
        return undefined;
      },
      ownKeys() {
        throw new Error('must not enumerate state');
      },
    },
  );
  const api = {
    getAppState: jest.fn(function () {
      expect(this).toBe(api);
      events.push('getAppState');
      return state;
    }),
  };
  const canvas = { read: () => ({ api, inputPoints: [] }) };
  const camera = { __id: 1, has: () => true, read: () => ({ canvas }) };
  const prototype = kind === 'rect' ? DrawRect.prototype : DrawPencil.prototype;
  const consumer = Object.assign(Object.create(prototype), {
    cameras: { current: [camera] },
    selections: new Map(),
  });
  return { run: () => consumer.execute(), events, original, api };
}
for (const kind of ['rect', 'pencil'] as const) {
  it(`${kind} keeps its single mixed getter and property order even when the drawing tool is inactive`, () => {
    const f = fixture(kind);
    f.run();
    expect(f.api.getAppState).toHaveBeenCalledTimes(1);
    expect(f.events).toEqual([
      'getAppState',
      ...(kind === 'rect'
        ? rectFields
        : ['penbarSelected', 'penbarPencil', 'freehand']),
    ]);
  });
  it(`${kind} preserves the original field error before the inactive-tool return`, () => {
    const f = fixture(kind, true);
    let caught: unknown;
    try {
      f.run();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBe(f.original);
    expect(f.api.getAppState).toHaveBeenCalledTimes(1);
    expect(f.events).toEqual([
      'getAppState',
      ...(kind === 'rect'
        ? ['penbarSelected', 'penbarDrawRect']
        : ['penbarSelected', 'penbarPencil', 'freehand']),
    ]);
  });
}

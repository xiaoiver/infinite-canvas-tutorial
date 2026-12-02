import {
  API,
  type Entity,
  Path,
  Stroke,
  StrokeLayers,
  FillLayers,
  Opacity,
  GlobalTransform,
  Mat3,
  Renderable,
  Rect,
  Marker,
  Filter,
  Children,
  FractionalIndex,
} from '../../packages/ecs/src';
import { StrokeBatch } from '../../packages/ecs/src/drawcalls/StrokeBatch';
import { Mesh } from '../../packages/ecs/src/drawcalls/Mesh';
import { SmoothPolyline } from '../../packages/ecs/src/drawcalls/SmoothPolyline';
import { BatchManager } from '../../packages/ecs/src/systems/BatchManager';
import * as packing from '../../packages/ecs/src/utils/stroke-batching';
import { strokePackingContract } from '../contracts/stroke-batching';

strokePackingContract(packing, 3);
function path() {
  const data = new Map<unknown, any>([
    [Path, { d: 'M0 0C10 -20 20 30 30 0' }],
    [Renderable, { batchable: true }],
    [
      Stroke,
      {
        width: 3,
        alignment: 'center',
        linecap: 'round',
        linejoin: 'round',
        miterlimit: 4,
        dashoffset: 0,
        dashcap: 'none',
        dasharray: { 0: 0, 1: 0 },
      },
    ],
    [StrokeLayers, { layers: [{ type: 'solid', value: '#123456' }] }],
    [GlobalTransform, { matrix: Mat3.copy(Mat3.IDENTITY) }],
  ]);
  const entity = {
    has: (c: unknown) => data.has(c),
    hasSomeOf: (...cs: unknown[]) => cs.some((c) => data.has(c)),
    read: (c: unknown) => {
      if (!data.has(c)) throw new Error('unexpected component');
      return data.get(c);
    },
  } as Entity;
  return { entity, data };
}
const managers: BatchManager[] = [];
function manager(intent: 'screen' | 'export' = 'screen') {
  const batch = new BatchManager(
    null,
    null,
    null,
    null,
    { getNodeByEntity: () => ({}) } as API,
    intent,
  );
  managers.push(batch);
  return batch;
}
const queued = (b: BatchManager) =>
  b.buildFlushSegments().flatMap((s) => s.drawcalls);
afterEach(() => managers.splice(0).forEach((b) => b.destroy()));
it('supports Becsy vector views and different translated geometry, with strict effect/arrow fallback', () => {
  const a = path(),
    b = path();
  b.data.get(Path).d = 'M0 0L40 20';
  b.data.get(GlobalTransform).matrix.m20 = 100;
  expect(StrokeBatch.batchKey(a.entity)).not.toBeNull();
  expect(StrokeBatch.batchKey(b.entity)).toBe(StrokeBatch.batchKey(a.entity));
  b.data.set(Marker, { start: 'none', end: 'none' });
  expect(StrokeBatch.batchKey(b.entity)).not.toBeNull();
  b.data.get(Marker).end = 'triangle';
  expect(StrokeBatch.batchKey(b.entity)).toBeNull();
  b.data.delete(Marker);
  b.data.get(Stroke).dasharray[1] = 2;
  expect(StrokeBatch.batchKey(b.entity)).toBeNull();
  b.data.get(Stroke).dasharray[1] = 0;
  b.data.get(GlobalTransform).matrix.m00 = 2;
  expect(StrokeBatch.batchKey(b.entity)).toBeNull();
});
it('defaults off, opts in on screen, respects barriers/ancestors and keeps export full', () => {
  const batch = manager(),
    a = path(),
    b = path();
  [a, b].forEach((n) => batch.add(n.entity));
  expect(queued(batch).map((d) => d.constructor)).toEqual([
    SmoothPolyline,
    SmoothPolyline,
  ]);
  batch.setPathInstancingEnabled(true);
  expect(queued(batch).map((d) => d.constructor)).toEqual([StrokeBatch]);
  const parent = path();
  parent.data.set(Filter, {});
  a.data.set(Children, { parent: parent.entity });
  batch.add(a.entity);
  expect(queued(batch).map((d) => d.constructor)).toEqual([
    Mesh,
    SmoothPolyline,
    StrokeBatch,
  ]);
  const exp = manager('export');
  exp.setPathInstancingEnabled(true);
  exp.add(b.entity);
  expect(queued(exp)[0]).toBeInstanceOf(SmoothPolyline);
  expect(queued(exp)[0]).not.toBeInstanceOf(StrokeBatch);
});
it('bounds pages, retires every empty style and never revives a queued deleted page', () => {
  const batch = manager();
  batch.setPathInstancingEnabled(true);
  const nodes = Array.from({ length: 300 }, path);
  nodes.forEach((n) => batch.add(n.entity));
  const pages = queued(batch);
  expect(pages.map((p) => p.shapes.length)).toEqual([256, 44]);
  const releases = pages.map((p) => jest.spyOn(p, 'destroy'));
  nodes.forEach((n) => batch.remove(n.entity, false));
  expect(queued(batch)).toEqual([]);
  releases.forEach((s) => expect(s).toHaveBeenCalledTimes(1));
  expect(pages.every((p) => p.destroyed)).toBe(true);
  batch.add(nodes[0].entity);
  expect(queued(batch)[0]).not.toBe(pages[0]);
});

import { strokeReuseContract } from '../contracts/stroke-reuse';
strokeReuseContract(
  () => path().entity,
  (shape, d) => {
    shape.read(Path).d = d;
  },
  (device, full) =>
    new (full ? SmoothPolyline : StrokeBatch)(
      device,
      null,
      null,
      null,
      false,
      0,
      null,
    ),
);

import { PathGeometryCache } from '../../packages/ecs/src/utils/path-rendering';
import { strokePrecisionContextContract } from '../contracts/stroke-reuse';
strokePrecisionContextContract(PathGeometryCache);

import {
  strokeSegmentCacheContract,
  strokeSegmentReuseContract,
} from '../contracts/stroke-reuse';
strokeSegmentCacheContract(packing.StrokeSegmentCache);
strokeSegmentReuseContract(
  () => path().entity,
  (shape, d) => {
    shape.read(Path).d = d;
  },
  (shape, cap, join) => {
    shape.read(Stroke).linecap = cap;
    shape.read(Stroke).linejoin = join;
  },
  (shape) => {
    shape.read(GlobalTransform).matrix.m20 = 91;
    shape.read(GlobalTransform).matrix.m21 = -30;
  },
  (device, full) =>
    new (full ? SmoothPolyline : StrokeBatch)(
      device,
      null,
      null,
      null,
      false,
      0,
    ),
);

import { strokePageBuffersContract } from '../contracts/stroke-page-buffers';
strokePageBuffersContract(
  () => path().entity,
  (device, full) =>
    new (full ? SmoothPolyline : StrokeBatch)(
      device,
      null,
      null,
      null,
      false,
      0,
      null,
    ),
);

it.each([NaN, Infinity, -Infinity])(
  'rejects nonfinite key inputs and sees their restoration (%p)',
  (invalid) => {
    const { entity, data } = path();
    data.set(Opacity, { opacity: 1 });
    const key = StrokeBatch.batchKey(entity);
    const fields: [any, string][] = [
      ...['m20', 'm21'].map(
        (k) => [data.get(GlobalTransform).matrix, k] as [any, string],
      ),
      ...['width', 'miterlimit', 'dashoffset'].map(
        (k) => [data.get(Stroke), k] as [any, string],
      ),
      [data.get(Opacity), 'opacity'],
    ];
    expect(key).not.toBeNull();
    for (const [object, field] of fields) {
      const value = object[field];
      object[field] = invalid;
      expect({ field, key: StrokeBatch.batchKey(entity) }).toEqual({
        field,
        key: null,
      });
      object[field] = value;
      expect(StrokeBatch.batchKey(entity)).toBe(key);
    }
  },
);
it('keeps finite extreme/negative-zero translations out of material identity', () => {
  const { entity, data } = path(),
    key = StrokeBatch.batchKey(entity);
  for (const value of [
    -0,
    Number.MAX_SAFE_INTEGER,
    -Number.MAX_SAFE_INTEGER,
    Number.EPSILON,
  ]) {
    data.get(GlobalTransform).matrix.m20 = value;
    data.get(GlobalTransform).matrix.m21 = -value;
    expect(StrokeBatch.batchKey(entity)).toBe(key);
  }
});
it('observes sparse/disabled paint edits, absent layers and multiple enabled strokes on every check', () => {
  const { entity, data } = path(),
    key = StrokeBatch.batchKey(entity);
  const layers: any[] = [];
  layers[2] = { type: 'solid', value: '#123456' };
  data.get(StrokeLayers).layers = layers;
  expect(StrokeBatch.batchKey(entity)).toBe(key);
  layers[0] = { type: 'gradient', value: 'unsupported', enabled: false };
  expect(StrokeBatch.batchKey(entity)).toBe(key);
  layers[0].enabled = true;
  expect(StrokeBatch.batchKey(entity)).toBeNull();
  layers[0].enabled = false;
  expect(StrokeBatch.batchKey(entity)).toBe(key);
  const fills: any[] = [];
  fills[3] = { type: 'solid', value: 'red', enabled: false };
  data.set(FillLayers, { layers: fills });
  expect(StrokeBatch.batchKey(entity)).toBe(key);
  fills[3].enabled = true;
  expect(StrokeBatch.batchKey(entity)).toBeNull();
  fills[3].enabled = false;
  expect(StrokeBatch.batchKey(entity)).toBe(key);
  data.get(StrokeLayers).layers = undefined;
  expect(StrokeBatch.batchKey(entity)).toBeNull();
  data.get(StrokeLayers).layers = [];
  expect(StrokeBatch.batchKey(entity)).toBeNull();
  data.delete(StrokeLayers);
  expect(StrokeBatch.batchKey(entity)).toBeNull();
});
it('preserves raw stroke material and opacity key bytes without normalizing layer data', () => {
  const { entity, data } = path();
  const layer = {
    type: 'solid',
    value: ' #123456 ',
    opacity: '0.25',
    blendMode: 'normal',
  };
  data.get(StrokeLayers).layers = [{ enabled: false }, layer];
  expect(StrokeBatch.batchKey(entity)).toBe(
    JSON.stringify([
      ' #123456 ',
      0.25,
      3,
      'center',
      'round',
      'round',
      4,
      0,
      'none',
      1,
    ]),
  );
  expect(layer).toEqual({
    type: 'solid',
    value: ' #123456 ',
    opacity: '0.25',
    blendMode: 'normal',
  });
  layer.blendMode = 'multiply';
  expect(StrokeBatch.batchKey(entity)).toBeNull();
  layer.blendMode = 'normal';
  expect(StrokeBatch.batchKey(entity)).not.toBeNull();
});

it('reclassifies surviving nested paint edits when another visible member leaves', () => {
  const batch = manager();
  batch.setPathInstancingEnabled(true);
  const a = path(),
    b = path(),
    c = path();
  [a, b, c].forEach((n) => batch.add(n.entity));
  expect(queued(batch).map((d) => d.shapes)).toEqual([
    [a.entity, b.entity, c.entity],
  ]);
  // Nested arrays remain mutable. No component write, dirty tag or add(a)
  // announces this edit; a dirty membership plan must still see current paint.
  a.data.get(StrokeLayers).layers[0].value = 'red';
  batch.remove(c.entity, false);
  expect(queued(batch).map((d) => d.shapes)).toEqual([[a.entity], [b.entity]]);
  a.data.get(StrokeLayers).layers[0].value = '#123456';
  batch.add(c.entity);
  expect(queued(batch).map((d) => d.shapes)).toEqual([
    [a.entity, b.entity, c.entity],
  ]);
});

import { orderedBatchPagesContract } from '../contracts/ordered-batch-pages';
orderedBatchPagesContract('ECS stroke', () => {
  const batch = manager();
  batch.setImageBatchingEnabled(true);
  batch.setPathInstancingEnabled(true);
  const data = new Map<Entity, Map<unknown, any>>();
  let previous: Entity[] = [],
    pages: any[] = [];
  return {
    nodes: (count: number) =>
      Array.from({ length: count }, (_, i) => {
        const n = path();
        n.data.set(FractionalIndex, { value: String(i).padStart(6, '0') });
        data.set(n.entity, n.data);
        return n.entity;
      }),
    frame: (nodes: Entity[]) => {
      const visible = new Set(nodes),
        old = new Set(previous);
      previous.forEach((n) => {
        if (!visible.has(n)) batch.remove(n, false);
      });
      nodes.forEach((n) => {
        if (!old.has(n)) batch.add(n);
      });
      nodes.forEach((node, i) => {
        data.get(node)!.get(FractionalIndex).value = String(i).padStart(6, '0');
      });
      batch.sort();
      pages = batch.buildFlushSegments().flatMap((s) => s.drawcalls);
      previous = nodes;
      return pages;
    },
    isBatch: (p: any) => p instanceof StrokeBatch,
    eligible: (n: Entity) => StrokeBatch.batchKey(n) !== null,
    unsupported: (n: Entity, value: boolean) => {
      data.get(n)!.get(Stroke).dasharray[0] = value ? 2 : 0;
    },
    dispose: () => batch.destroy(),
  };
});

import { strokePageCapacityContract } from '../contracts/stroke-page-buffers';
strokePageCapacityContract(
  () => path().entity,
  (shape) => {
    shape.read(GlobalTransform).matrix.m20 += 9;
  },
  (device) => new StrokeBatch(device, null, null, null, false, 0, null),
);

import { ownedBatchGeometryContract } from '../contracts/owned-batch-geometry';
ownedBatchGeometryContract(
  () => new StrokeBatch(null, null, null, null, false, 0, null),
);

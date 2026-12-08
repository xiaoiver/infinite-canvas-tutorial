import * as root from '../../packages/ecs/src';
import { API, DefaultStateManagement } from '../../packages/ecs/src/API';
import { Canvas, GPUResource, Pen } from '../../packages/ecs/src/components';
import { MeshPipeline } from '../../packages/ecs/src/systems/MeshPipeline';
import {
  readActivePen,
  readCameraZoomFactor,
  readCanvasFilter,
  registerSystemStateRead,
} from '../../packages/ecs/src/api-system-state';
import './filter-test-setup';

function fixture() {
  const manager = new DefaultStateManagement();
  const get = jest.spyOn(manager, 'getAppState');
  const api = new API(manager, {} as any);
  return { api, manager, get };
}
it('registers lazily and resolves legacy overrides with the original API receiver on every read', () => {
  const { api, get } = fixture();
  expect(get).not.toHaveBeenCalled();
  const first = api.getAppState();
  const replacement = jest.fn(function (this: API) {
    expect(this).toBe(api);
    return {
      ...first,
      penbarSelected: Pen.HAND,
      cameraZoomFactor: 0.123,
      filter: 'blur(1px)',
    };
  });
  api.getAppState = replacement;
  expect(readActivePen(api)).toBe(Pen.HAND);
  expect(readCameraZoomFactor(api)).toBe(0.123);
  expect(readCanvasFilter(api)).toBe('blur(1px)');
  expect(replacement).toHaveBeenCalledTimes(3);
  const later = jest.fn(() => ({ ...first, filter: 'rain()' }));
  api.getAppState = later;
  expect(readCanvasFilter(api)).toBe('rain()');
  expect(later).toHaveBeenCalledTimes(1);
});
it('reads only the requested property and preserves accessor receivers without enumerating state', () => {
  const { api } = fixture();
  const state = api.getAppState();
  const fields: PropertyKey[] = [];
  const enumerate = jest.fn(() => {
    throw new Error('must not enumerate');
  });
  let proxy: typeof state;
  proxy = new Proxy(state, {
    get(target, key, receiver) {
      expect(receiver).toBe(proxy);
      fields.push(key);
      return Reflect.get(target, key, receiver);
    },
    ownKeys: enumerate,
  });
  api.getAppState = () => proxy;
  expect(readActivePen(api)).toBe(state.penbarSelected);
  expect(readCameraZoomFactor(api)).toBe(state.cameraZoomFactor);
  expect(readCanvasFilter(api)).toBe(state.filter);
  expect(fields).toEqual(['penbarSelected', 'cameraZoomFactor', 'filter']);
  expect(enumerate).not.toHaveBeenCalled();
});
it('preserves legacy unsupported field values without coercion, copying or admission', () => {
  const { api } = fixture();
  const coerce = jest.fn(() => {
    throw new Error('must not coerce');
  });
  const value = { valueOf: coerce, toString: coerce };
  api.getAppState = () =>
    ({ penbarSelected: value, cameraZoomFactor: value, filter: value } as any);
  expect(readActivePen(api)).toBe(value);
  expect(readCameraZoomFactor(api)).toBe(value);
  expect(readCanvasFilter(api)).toBe(value);
  expect(coerce).not.toHaveBeenCalled();
});
it('preserves original getter/property failures', () => {
  const { api } = fixture();
  const failure = new Error('original getter failure');
  const caught = (read: () => unknown) => {
    try {
      read();
    } catch (error) {
      return error;
    }
    return undefined;
  };
  api.getAppState = () => {
    throw failure;
  };
  expect(caught(() => readActivePen(api))).toBe(failure);
  expect(caught(() => readCameraZoomFactor(api))).toBe(failure);
  expect(caught(() => readCanvasFilter(api))).toBe(failure);
  api.getAppState = () =>
    ({
      get filter() {
        throw failure;
      },
    } as any);
  expect(caught(() => readCanvasFilter(api))).toBe(failure);
});
it('supports structural legacy sources and returns undefined without a second read', () => {
  const source = { getAppState: jest.fn(() => ({ filter: undefined })) };
  expect(readCanvasFilter(source)).toBeUndefined();
  expect(source.getAppState).toHaveBeenCalledTimes(1);
  const { api } = fixture();
  const saved = api.getAppState();
  const fallback = jest.fn(() => {
    throw new Error('must not fall back');
  });
  api.getAppState = fallback;
  registerSystemStateRead(api, (key) => ({ ...saved, filter: undefined }[key]));
  expect(readCanvasFilter(api)).toBeUndefined();
  expect(fallback).not.toHaveBeenCalled();
});
it('keeps reader binding local to each instance and absent from root exports', () => {
  const first = fixture().api,
    peer = fixture().api;
  const values = {
    ...first.getAppState(),
    cameraZoomFactor: 0,
    filter: 'rain()',
  };
  registerSystemStateRead(first, (key) => values[key]);
  expect(readCameraZoomFactor(first)).toBe(0);
  expect(readCanvasFilter(first)).toBe('rain()');
  expect(readCameraZoomFactor(peer)).toBe(peer.getAppState().cameraZoomFactor);
  expect(readCanvasFilter(peer)).toBe(peer.getAppState().filter);
  for (const name of [
    'readActivePen',
    'readCameraPen',
    'readCameraZoomFactor',
    'readCanvasFilter',
    'registerSystemStateRead',
  ])
    expect(name in root).toBe(false);
});
it('uses the boundary in the actual screen render path before acquiring renderer resources', () => {
  const { api } = fixture();
  const failure = new Error('scalar filter reached');
  const state = api.getAppState();
  const keys: string[] = [];
  registerSystemStateRead(api, (key) => {
    keys.push(key);
    if (key === 'filter') throw failure;
    return state[key];
  });
  const canvas = {
    has: (type: unknown) => type === GPUResource,
    read: (type: unknown) => (type === Canvas ? { api } : {}),
  };
  const pipeline = Object.create(MeshPipeline.prototype);
  expect(() => pipeline.renderCamera(canvas, {})).toThrow(failure);
  expect(keys).toEqual(['filter']);
});
it('uses the scalar canvas filter only for whole-canvas raster export, preserving per-node export scope', () => {
  const { api } = fixture();
  const state = api.getAppState();
  const keys: string[] = [];
  registerSystemStateRead(api, (key) => {
    keys.push(key);
    return { ...state, filter: 'rain()' }[key];
  });
  const pipeline = Object.create(MeshPipeline.prototype);
  expect(pipeline.rasterExportHasRainFx(api, [])).toBe(true);
  expect(keys).toEqual(['filter']);
  keys.length = 0;
  expect(
    pipeline.rasterExportHasRainFx(api, [
      { id: 'selected', type: 'rect', filter: '' },
    ]),
  ).toBe(false);
  expect(
    pipeline.rasterExportHasRainFx(api, [
      { id: 'selected', type: 'rect', filter: 'rain()' },
    ]),
  ).toBe(true);
  expect(keys).toEqual([]);
});

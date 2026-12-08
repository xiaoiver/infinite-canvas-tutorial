import type { API } from './API';
import type { AppState } from './context';

/** Internal scalar read boundary, not source admission or ownership evidence. */
type Key = 'penbarSelected' | 'cameraZoomFactor' | 'filter';
export type SystemStateRead = <K extends Key>(key: K) => AppState[K];
const readers = new WeakMap<object, SystemStateRead>();
export function registerSystemStateRead(api: API, read: SystemStateRead): void {
  readers.set(api, read);
}
type Source<K extends Key> = { getAppState(): Pick<AppState, K> };

export function readCameraPen(api: Source<'penbarSelected'>) {
  const read = readers.get(api);
  return read ? read('penbarSelected') : api.getAppState().penbarSelected;
}
export function readCameraZoomFactor(api: Source<'cameraZoomFactor'>) {
  const read = readers.get(api);
  return read ? read('cameraZoomFactor') : api.getAppState().cameraZoomFactor;
}
export function readCanvasFilter(api: { getAppState(): { filter?: string } }) {
  const read = readers.get(api);
  return read ? read('filter') : api.getAppState().filter;
}

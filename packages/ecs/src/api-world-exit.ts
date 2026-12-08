import type { API } from './API';

// Internal package boundary, deliberately absent from the root exports. World
// termination releases entities itself; it needs only API work/scope retirement.
const exits = new WeakMap<API, () => void>();
export function registerAPIWorldExit(api: API, exit: () => void): void {
  exits.set(api, exit);
}
export function shutdownAPIForWorldExit(api: API): void {
  const exit = exits.get(api);
  exits.delete(api);
  exit?.();
}

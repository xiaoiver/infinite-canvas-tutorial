import type { framePhaseProbe } from './frame-phase-probe';

/** Diagnostic-only native operations inside the real ECS element snapshot. */
export function installSnapshotCosts(
  probe: ReturnType<typeof framePhaseProbe>,
  target: object = globalThis,
) {
  try {
    probe.wrapConstructor(target, 'Map', 'history.mapCopy', 'history.elements');
    probe.wrap(target, 'structuredClone', 'history.clone', 'history.elements');
  } catch (error) {
    probe.dispose();
    throw error;
  }
}

import { types } from 'node:util';
import { isPlainData, isPlainMap } from './owned-shadow-data';
import type { ShadowSnapshot } from './owned-snapshot-shadow';

export type SnapshotFactory<K, N, A, S extends ShadowSnapshot<K, N, A>> = (
  elements: Map<K, N>,
  appState: A,
  meta: S['meta'],
) => S;
export type SnapshotTransitionSignature<K> = {
  snapshotReused: boolean;
  elementsReused: boolean;
  appStateReused: boolean;
  metaReused: boolean;
  keys: K[];
  reusedRecordKeys: K[];
  meta: ShadowSnapshot<K, unknown, unknown>['meta'];
};
export type SnapshotCandidate<S> = {
  snapshot: S;
  kind: 'reuse' | 'stable-omission';
};

function parts<K, N, A>(snapshot: ShadowSnapshot<K, N, A>) {
  if (!snapshot || typeof snapshot !== 'object' || types.isProxy(snapshot))
    return undefined;
  const d = Object.getOwnPropertyDescriptors(snapshot);
  if (
    !['elements', 'appState', 'meta'].every(
      (key) => d[key] && 'value' in d[key],
    )
  )
    return undefined;
  const elements = d.elements.value as Map<K, N>,
    meta = d.meta.value;
  if (
    !isPlainMap(elements) ||
    !meta ||
    typeof meta !== 'object' ||
    Array.isArray(meta) ||
    !isPlainData(meta)
  )
    return undefined;
  if (
    !Reflect.ownKeys(meta).every(
      (key) =>
        typeof key === 'string' &&
        ['didElementsChange', 'didAppStateChange', 'isEmpty'].includes(key) &&
        (Object.getOwnPropertyDescriptor(meta, key)?.value === undefined ||
          typeof Object.getOwnPropertyDescriptor(meta, key)?.value ===
            'boolean'),
    )
  )
    return undefined;
  return {
    elements,
    appState: d.appState.value as A,
    meta: meta as ShadowSnapshot<K, N, A>['meta'],
  };
}

/** Hypothesis only: caller must establish an unchanged source/state revision. */
export function unchangedSnapshotCandidate<
  K,
  N,
  A,
  S extends ShadowSnapshot<K, N, A>,
>(
  previous: S,
  source: Map<K, N>,
  create?: SnapshotFactory<K, N, A, S>,
): SnapshotCandidate<S> | undefined {
  if (!isPlainMap(source)) return undefined;
  const p = parts(previous);
  if (!p) return undefined;
  let omitted = 0;
  for (const [key, node] of p.elements) {
    if (source.has(key)) continue;
    if (
      !node ||
      typeof node !== 'object' ||
      types.isProxy(node) ||
      Object.getOwnPropertyDescriptor(node, 'isDeleted')?.value !== true
    )
      return undefined;
    omitted++;
  }
  if (source.size + omitted !== p.elements.size) return undefined;
  if (!omitted) return { snapshot: previous, kind: 'reuse' };
  if (!create) return undefined;
  return {
    snapshot: create(new Map(p.elements), p.appState, {
      didElementsChange: true,
      didAppStateChange: false,
    } as S['meta']),
    kind: 'stable-omission',
  };
}

function sameKeys(a: PropertyKey[], b: PropertyKey[]) {
  return a.length === b.length && a.every((key, i) => Object.is(key, b[i]));
}
function sameShape(a: object, b: object) {
  if (
    Object.getPrototypeOf(a) !== Object.getPrototypeOf(b) ||
    Object.isExtensible(a) !== Object.isExtensible(b)
  )
    return false;
  const keys = Reflect.ownKeys(a);
  if (!sameKeys(keys, Reflect.ownKeys(b))) return false;
  return keys.every((key) => {
    const x = Object.getOwnPropertyDescriptor(a, key)!,
      y = Object.getOwnPropertyDescriptor(b, key)!;
    return (
      x.enumerable === y.enumerable &&
      x.configurable === y.configurable &&
      'value' in x === 'value' in y &&
      x.writable === y.writable &&
      x.get === y.get &&
      x.set === y.set
    );
  });
}

/** Exact references make data equality unnecessary for this unchanged subset. */
export function compareSnapshotTransition<
  K,
  N,
  A,
  S extends ShadowSnapshot<K, N, A>,
>(previous: S, candidate: S, actual: S) {
  const mismatches: string[] = [];
  if (candidate === actual) return { equal: true, mismatches };
  const p = parts(previous),
    c = parts(candidate),
    a = parts(actual);
  if (!p || !c || !a)
    return { equal: false, mismatches: ['unsupported-snapshot'] };
  if ((candidate === previous) !== (actual === previous))
    mismatches.push('snapshot-identity');
  if (!sameShape(candidate, actual)) mismatches.push('snapshot-shape');
  if ((c.elements === p.elements) !== (a.elements === p.elements))
    mismatches.push('elements-identity');
  if (!sameShape(c.elements, a.elements)) mismatches.push('elements-shape');
  const keys = [...c.elements.keys()],
    actualKeys = [...a.elements.keys()];
  if (
    keys.length !== actualKeys.length ||
    !keys.every((key, i) => Object.is(key, actualKeys[i]))
  )
    mismatches.push('element-order');
  if (
    keys.some(
      (key) =>
        !a.elements.has(key) || c.elements.get(key) !== a.elements.get(key),
    )
  )
    mismatches.push('record-identity');
  if (c.appState !== a.appState) mismatches.push('app-state-identity');
  if ((c.meta === p.meta) !== (a.meta === p.meta))
    mismatches.push('metadata-identity');
  if (
    !sameShape(c.meta, a.meta) ||
    Reflect.ownKeys(c.meta).some(
      (key) =>
        !Object.is(
          Object.getOwnPropertyDescriptor(c.meta, key)?.value,
          Object.getOwnPropertyDescriptor(a.meta, key)?.value,
        ),
    )
  )
    mismatches.push('metadata');
  return { equal: mismatches.length === 0, mismatches };
}

/** Primitive/ID diagnostics only; no snapshots or record graphs escape here. */
export function snapshotTransitionSignature<
  K,
  N,
  A,
  S extends ShadowSnapshot<K, N, A>,
>(previous: S, next: S): SnapshotTransitionSignature<K> | undefined {
  const p = parts(previous),
    n = parts(next);
  if (
    !p ||
    !n ||
    [...n.elements.keys()].some(
      (key) => typeof key !== 'string' && typeof key !== 'number',
    )
  )
    return undefined;
  return {
    snapshotReused: next === previous,
    elementsReused: n.elements === p.elements,
    appStateReused: n.appState === p.appState,
    metaReused: n.meta === p.meta,
    keys: [...n.elements.keys()],
    reusedRecordKeys: [...n.elements.keys()].filter(
      (key) =>
        p.elements.has(key) && n.elements.get(key) === p.elements.get(key),
    ),
    meta: structuredClone(n.meta),
  };
}

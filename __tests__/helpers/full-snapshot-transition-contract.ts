import {
  OwnedSnapshotShadow,
  type ShadowAdapter,
  type ShadowSnapshot,
} from './owned-snapshot-shadow';
import type { SnapshotFactory } from './snapshot-transition';

export function fullSnapshotTransitionContract<
  K,
  N extends object,
  A,
  S extends ShadowSnapshot<K, N, A>,
>(
  adapter: ShadowAdapter<K, N, A, S> & {
    createSnapshot: SnapshotFactory<K, N, A, S>;
  },
  fixture: {
    keys: [K, K, K];
    node(key: K, value?: string): N;
    value(node: N): string;
    state(phase: number): A;
    emptyReuses: boolean;
  },
) {
  const [a, b, c] = fixture.keys;
  const entries = () =>
    new Map([
      [a, fixture.node(a)],
      [b, fixture.node(b)],
    ]);
  const make = (backend = adapter) =>
    new OwnedSnapshotShadow(backend, entries());
  const deleted = (backend = adapter) => {
    const shadow = make(backend);
    shadow.commit();
    shadow.delete(b);
    shadow.commit();
    return shadow;
  };

  it("preserves each backend's empty initialization and subsequent exact reuse", () => {
    const shadow = new OwnedSnapshotShadow(adapter, new Map<K, N>());
    expect(shadow.commit()).toMatchObject({
      mode: 'full-scan',
      baselineReused: fixture.emptyReuses,
      transition: {
        snapshotReused: fixture.emptyReuses,
        elementsReused: true,
        appStateReused: true,
        keys: [],
      },
    });
    expect(shadow.commit()).toMatchObject({
      mode: 'reuse-candidate',
      baselineReused: true,
    });
    shadow.dispose();
  });
  it('creates a new Map/Snapshot for stable omissions while retaining all records and generated metadata', () => {
    const compare = jest.fn(adapter.compare),
      createSnapshot = jest.fn(adapter.createSnapshot);
    const shadow = deleted({ ...adapter, compare, createSnapshot });
    const before = shadow.inspect();
    const report = shadow.commit();
    expect(report).toMatchObject({
      mode: 'transition-candidate',
      baselineReused: false,
      changedIds: [],
      transition: {
        snapshotReused: false,
        elementsReused: false,
        appStateReused: true,
        keys: [a, b],
        reusedRecordKeys: [a, b],
        meta: { didElementsChange: true, didAppStateChange: false },
      },
    });
    expect(shadow.inspect()).toEqual(before);
    expect(compare).toHaveBeenCalledTimes(3);
    expect(createSnapshot).toHaveBeenCalledTimes(1);
    expect(shadow.commit().mode).toBe('transition-candidate');
    shadow.dispose();
  });
  it('keeps a completely omitted deleted document on the new-snapshot transition', () => {
    const shadow = make();
    shadow.commit();
    shadow.delete(a);
    shadow.delete(b);
    shadow.commit();
    expect(shadow.commit()).toMatchObject({
      mode: 'transition-candidate',
      changedIds: [],
      transition: {
        snapshotReused: false,
        keys: [a, b],
        reusedRecordKeys: [a, b],
      },
    });
    expect(
      [...shadow.inspect().elements.values()].every(
        (node) => (node as { isDeleted?: boolean }).isDeleted,
      ),
    ).toBe(true);
    shadow.dispose();
  });
  it('retains cached flags on reuse but resets app-state flags on a fresh omission transition', () => {
    const shadow = make();
    shadow.setOwnedAppState(fixture.state(1));
    shadow.commit();
    expect(shadow.commit()).toMatchObject({
      mode: 'reuse-candidate',
      transition: { meta: { didAppStateChange: true } },
    });
    shadow.delete(b);
    shadow.commit();
    shadow.setOwnedAppState(fixture.state(2));
    shadow.commit();
    expect(shadow.inspect().meta.didAppStateChange).toBe(true);
    expect(shadow.commit()).toMatchObject({
      mode: 'transition-candidate',
      transition: {
        appStateReused: true,
        meta: { didElementsChange: true, didAppStateChange: false },
      },
    });
    shadow.dispose();
  });
  it('keeps dirty transitions on the baseline and preserves prior key order after equal-size replacement', () => {
    const shadow = make();
    shadow.commit();
    shadow.replace(
      new Map([
        [c, fixture.node(c)],
        [a, fixture.node(a)],
      ]),
    );
    expect(shadow.commit().reason).toBe('uncommitted-writes');
    expect(shadow.commit()).toMatchObject({
      mode: 'transition-candidate',
      keys: [a, b, c],
      transition: { reusedRecordKeys: [a, b, c] },
    });
    shadow.set(a, fixture.node(a, 'blue'));
    expect(shadow.commit().mode).toBe('full-scan');
    expect(fixture.value(shadow.inspect().elements.get(a)!)).toBe('blue');
    expect(shadow.commit().mode).toBe('transition-candidate');
    shadow.dispose();
  });
  it('leaves legacy adapters without a transition factory on incomplete-membership fallback', () => {
    const shadow = deleted({ ...adapter, createSnapshot: undefined! });
    expect(shadow.commit()).toMatchObject({
      mode: 'full-scan',
      reason: 'incomplete-membership',
    });
    shadow.dispose();
  });
  it('binds tokens to the exact previous commit even when records were all reused', () => {
    const shadow = deleted();
    const stale = shadow.prepare();
    shadow.commit();
    expect(shadow.commit(stale).reason).toBe('stale-token');
    const other = deleted();
    expect(shadow.commit(other.prepare()).reason).toBe('untrusted-token');
    expect(shadow.commit().mode).toBe('transition-candidate');
    shadow.dispose();
    other.dispose();
  });
  it.each(['source', 'snapshot', 'state'])(
    'keeps an escaped %s on permanent full fallback',
    (escape) => {
      const createSnapshot = jest.fn(adapter.createSnapshot);
      const shadow = deleted({ ...adapter, createSnapshot });
      if (escape === 'source') shadow.escapeSource();
      else if (escape === 'snapshot') shadow.escapeSnapshot();
      else shadow.commit(undefined, fixture.state(1));
      expect(shadow.commit().mode).toBe('full-scan');
      expect(createSnapshot).not.toHaveBeenCalled();
      shadow.dispose();
    },
  );
  it.each([
    'snapshot',
    'map',
    'records',
    'state',
    'flags',
    'extra-meta',
    'meta-reuse',
    'sealed-map',
    'prototype',
  ])(
    'rejects an incorrect %s transition, adopts the oracle and never retries it',
    (wrong) => {
      let previous: S;
      const createSnapshot = jest.fn<
        S,
        Parameters<typeof adapter.createSnapshot>
      >((elements, state, meta) => {
        if (wrong === 'snapshot') return previous;
        if (wrong === 'map') elements = previous.elements;
        if (wrong === 'records')
          elements = new Map(
            [...elements].map(([key, node]) => [key, structuredClone(node)]),
          );
        if (wrong === 'state') state = structuredClone(state);
        if (wrong === 'flags') meta = { ...meta, didElementsChange: false };
        if (wrong === 'meta-reuse') meta = previous.meta;
        if (wrong === 'extra-meta') meta = { ...meta, isEmpty: false };
        if (wrong === 'sealed-map') Object.preventExtensions(elements);
        const snapshot = adapter.createSnapshot(elements, state, meta);
        if (wrong === 'prototype')
          Object.setPrototypeOf(snapshot, Object.prototype);
        return snapshot;
      });
      const backend = {
        ...adapter,
        compare(...args: Parameters<typeof adapter.compare>) {
          const actual = adapter.compare(...args);
          previous = actual;
          return actual;
        },
        createSnapshot,
      };
      const shadow = deleted(backend);
      const before = shadow.inspect();
      expect(() => shadow.commit()).toThrow('Snapshot transition diverged');
      expect(shadow.inspect()).toEqual(before);
      expect(shadow.commit().reason).toBe('shadow-divergence');
      expect(createSnapshot).toHaveBeenCalledTimes(1);
      shadow.dispose();
    },
  );
  it('preserves even falsy candidate exceptions only after running and adopting the oracle', () => {
    for (const error of [undefined, null, 0, '']) {
      const compare = jest.fn(adapter.compare);
      const shadow = deleted({
        ...adapter,
        compare,
        createSnapshot() {
          throw error;
        },
      });
      let caught = false;
      try {
        shadow.commit();
      } catch (actual) {
        caught = true;
        expect(actual).toBe(error);
      }
      expect(caught).toBe(true);
      expect(compare).toHaveBeenCalledTimes(3);
      expect(shadow.commit().reason).toBe('candidate-error');
      shadow.dispose();
    }
  });
  it('gives the original baseline error precedence over a candidate failure', () => {
    const original = new Error('original baseline'),
      proposed = new Error('candidate');
    let fail = false;
    const shadow = deleted({
      ...adapter,
      compare(...args) {
        if (fail) throw original;
        return adapter.compare(...args);
      },
      createSnapshot() {
        throw proposed;
      },
    });
    fail = true;
    expect(() => shadow.commit()).toThrow(original);
    fail = false;
    expect(shadow.commit().reason).toBe('baseline-error');
    shadow.dispose();
  });
  it('runs the oracle but discards a candidate retired by its own factory', () => {
    let shadow: ReturnType<typeof make>;
    const compare = jest.fn(adapter.compare);
    shadow = deleted({
      ...adapter,
      compare,
      createSnapshot(...args) {
        shadow.dispose();
        return adapter.createSnapshot(...args);
      },
    });
    expect(shadow.commit()).toMatchObject({
      mode: 'discarded',
      reason: 'retired',
    });
    expect(compare).toHaveBeenCalledTimes(3);
    expect(shadow.retainedRecords()).toBe(0);
    expect(shadow.retainedAppState()).toBe(false);
  });
  it('does not install a candidate superseded by a new source and state epoch', () => {
    let shadow: ReturnType<typeof make>;
    let replace = true;
    shadow = deleted({
      ...adapter,
      createSnapshot(...args) {
        if (replace) {
          replace = false;
          shadow.replace(new Map([[c, fixture.node(c)]]));
          shadow.setOwnedAppState(fixture.state(2));
        }
        return adapter.createSnapshot(...args);
      },
    });
    const token = shadow.prepare();
    expect(shadow.commit()).toMatchObject({
      mode: 'discarded',
      reason: 'superseded',
    });
    expect(shadow.commit(token).reason).toBe('stale-token');
    expect(shadow.commit()).toMatchObject({
      mode: 'transition-candidate',
      keys: [a, b, c],
    });
    shadow.dispose();
  });
}

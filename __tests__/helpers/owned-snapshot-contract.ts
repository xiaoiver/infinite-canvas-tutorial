import {
  OwnedSnapshotShadow,
  ShadowAdapter,
  ShadowSnapshot,
} from './owned-snapshot-shadow';

export function ownedSnapshotContract<
  K,
  N extends object,
  A,
  S extends ShadowSnapshot<K, N, A>,
>(
  adapter: ShadowAdapter<K, N, A, S>,
  fixture: {
    keys: [K, K, K];
    node(key: K): N;
    mutate(node: N, value: string): void;
    value(node: N): string;
    state(): A;
    unversionedChanges: boolean;
  },
) {
  const [a, b, c] = fixture.keys;
  const make = (entries = new Map([[a, fixture.node(a)]]), backend = adapter) =>
    new OwnedSnapshotShadow(backend, entries);
  const edited = (key: K, value: string, bump = true) => {
    const n = fixture.node(key);
    fixture.mutate(n, value);
    if (bump) (n as { versionNonce: number }).versionNonce++;
    return n;
  };
  const value = (shadow: ReturnType<typeof make>, key = a) =>
    fixture.value(shadow.inspect().elements.get(key)!);

  it('owns imported values, exports detached inspections, and checks every reuse against the full baseline', () => {
    const live = fixture.node(a),
      compare = jest.fn(adapter.compare);
    const shadow = make(new Map([[a, live]]), { ...adapter, compare });
    fixture.mutate(live, 'external');
    expect(shadow.commit().mode).toBe('full-scan');
    expect(value(shadow)).toBe('red');
    const before = shadow.inspect();
    const copy = shadow.inspect();
    fixture.mutate(copy.elements.get(a)!, 'inspection');
    copy.elements.clear();
    expect(shadow.commit()).toMatchObject({
      mode: 'reuse-candidate',
      baselineReused: true,
      changedIds: [],
      keys: [a],
    });
    expect(value(shadow)).toBe('red');
    expect(shadow.inspect()).toEqual(before);
    expect(compare).toHaveBeenCalledTimes(2);
    shadow.dispose();
  });

  it('detaches set inputs and keeps backend-specific unversioned edit eligibility', () => {
    const shadow = make();
    shadow.commit();
    shadow.set(a, edited(a, 'blue', false));
    const result = shadow.commit();
    expect(result.mode).toBe('full-scan');
    expect(result.changedIds).toEqual(fixture.unversionedChanges ? [a] : []);
    expect(value(shadow)).toBe(fixture.unversionedChanges ? 'blue' : 'red');
    const incoming = edited(a, 'green');
    shadow.set(a, incoming);
    fixture.mutate(incoming, 'external');
    expect(shadow.commit().changedIds).toEqual([a]);
    expect(value(shadow)).toBe('green');
    expect(shadow.commit().mode).toBe('reuse-candidate');
  });

  it('rejects stale, foreign, consumed and forged tokens without missing changes', () => {
    const shadow = make(),
      other = make();
    shadow.commit();
    other.commit();
    expect(shadow.commit(other.prepare()).reason).toBe('untrusted-token');
    expect(shadow.commit({}).reason).toBe('untrusted-token');
    const stale = shadow.prepare();
    shadow.set(a, edited(a, 'blue'));
    expect(shadow.commit(stale)).toMatchObject({
      mode: 'full-scan',
      reason: 'stale-token',
      changedIds: [a],
    });
    const token = shadow.prepare();
    expect(shadow.commit(token).mode).toBe('reuse-candidate');
    expect(shadow.commit(token).reason).toBe('untrusted-token');
    expect(value(shadow)).toBe('blue');
  });

  it('rejects a token prepared before a different commit even if the snapshot is reused', () => {
    const shadow = make();
    shadow.commit();
    const before = shadow.prepare();
    shadow.commit();
    expect(shadow.commit(before).reason).toBe('stale-token');
  });

  it('keeps a mutable source epoch tainted across unrelated and no-op commits', () => {
    const shadow = make(
      new Map([
        [a, fixture.node(a)],
        [b, fixture.node(b)],
      ]),
    );
    shadow.commit();
    const alias = shadow.escapeSource().get(a)!;
    shadow.set(b, edited(b, 'green'));
    expect(shadow.commit().reason).toBe('mutable-source');
    expect(shadow.commit().reason).toBe('mutable-source');
    fixture.mutate(alias, 'blue');
    (alias as { versionNonce: number }).versionNonce++;
    expect(shadow.commit()).toMatchObject({
      mode: 'full-scan',
      reason: 'mutable-source',
      changedIds: [a],
    });
    expect(value(shadow)).toBe('blue');
    expect(value(shadow, b)).toBe('green');
  });

  it('protects the previous side too and never re-trusts an escaped snapshot', () => {
    const shadow = make();
    shadow.commit();
    const previous = shadow.escapeSnapshot();
    (previous.elements.get(a)! as { versionNonce: number }).versionNonce = 99;
    expect(shadow.commit()).toMatchObject({
      mode: 'full-scan',
      reason: 'mutable-snapshot',
      changedIds: [a],
    });
    expect(shadow.inspect().elements.get(a)).toEqual(fixture.node(a));
    expect(shadow.commit().reason).toBe('mutable-snapshot');
  });

  it('keeps order, additions, omissions and stable-tombstone commit signals', () => {
    const shadow = make(
      new Map([
        [a, fixture.node(a)],
        [b, fixture.node(b)],
      ]),
    );
    shadow.commit();
    shadow.replace(
      new Map([
        [c, fixture.node(c)],
        [a, fixture.node(a)],
      ]),
    );
    expect(shadow.commit().keys).toEqual([a, b, c]);
    expect(shadow.inspect().elements.get(b)).toMatchObject({ isDeleted: true });
    expect(shadow.commit()).toMatchObject({
      mode: 'full-scan',
      reason: 'incomplete-membership',
      baselineReused: false,
    });
    const complete = shadow.inspect().elements;
    shadow.replace(new Map([...complete].reverse()));
    shadow.commit();
    expect(shadow.commit()).toMatchObject({
      mode: 'reuse-candidate',
      keys: [a, b, c],
    });
  });

  it('keeps empty-document initialization and later reuse correct', () => {
    const shadow = make(new Map());
    expect(shadow.commit().mode).toBe('full-scan');
    expect(shadow.commit()).toMatchObject({
      mode: 'reuse-candidate',
      keys: [],
      baselineReused: true,
    });
  });

  it('does not certify app-state commits or clear their alias risk later', () => {
    const shadow = make();
    shadow.commit();
    expect(shadow.commit(undefined, fixture.state()).reason).toBe('app-state');
    expect(shadow.commit().reason).toBe('app-state');
  });

  it('retains repeated baseline changes for NaN rather than assuming reflexivity', () => {
    const n = fixture.node(a);
    (n as { versionNonce: number }).versionNonce = NaN;
    const shadow = make(new Map([[a, n]]));
    expect(shadow.commit().reason).toBe('unsupported-source');
    expect(shadow.commit()).toMatchObject({
      mode: 'full-scan',
      baselineReused: false,
    });
    expect(shadow.commit()).toMatchObject({
      mode: 'full-scan',
      baselineReused: false,
    });
  });

  it.each([new Date(0), new Map([['x', 1]]), new Uint8Array([1]), Infinity])(
    'falls back for unsupported data %p without canonicalizing it',
    (extra) => {
      const n = Object.assign(fixture.node(a), { extra });
      const shadow = make(new Map([[a, n]]));
      expect(shadow.commit().reason).toBe('unsupported-source');
      expect(shadow.commit().mode).toBe('full-scan');
    },
  );

  it('does not invoke getters during admission and preserves a baseline exception', () => {
    const error = new Error('getter failed'),
      read = jest.fn(() => {
        throw error;
      });
    const n = fixture.node(a);
    Object.defineProperty(n, 'extra', { enumerable: true, get: read });
    const shadow = make(new Map([[a, n]]));
    expect(read).not.toHaveBeenCalled();
    expect(() => shadow.commit()).toThrow(error);
    expect(read).toHaveBeenCalledTimes(1);
    shadow.set(a, fixture.node(a));
    expect(shadow.commit().mode).toBe('full-scan');
    expect(shadow.commit().mode).toBe('full-scan');
  });

  it('rejects a custom prototype that spoofs a native constructor', () => {
    const proto = Object.assign(Object.create(null), { constructor: Object });
    const n = Object.assign(Object.create(proto), fixture.node(a));
    const shadow = make(new Map([[a, n]]));
    expect(shadow.commit().reason).toBe('unsupported-source');
  });

  it('rejects proxy prototypes before invoking their traps', () => {
    const trap = jest.fn(Reflect.getOwnPropertyDescriptor);
    const proto = new Proxy({}, { getOwnPropertyDescriptor: trap });
    const n = Object.assign(Object.create(proto), fixture.node(a));
    const shadow = make(new Map([[a, n]]));
    expect(trap).not.toHaveBeenCalled();
    shadow.dispose();
  });

  it('keeps mismatched record IDs on full comparison', () => {
    const shadow = make(new Map([[a, fixture.node(b)]]));
    expect(shadow.commit().reason).toBe('unsupported-source');
    expect(shadow.commit().mode).toBe('full-scan');
    expect(shadow.inspect().elements.has(a)).toBe(true);
  });

  it('does not run an overridden Map iterator during admission', () => {
    const entries = new Map([[a, fixture.node(a)]]);
    const iterate = jest.fn(Map.prototype[Symbol.iterator]);
    Object.defineProperty(entries, Symbol.iterator, { value: iterate });
    const shadow = make(entries);
    expect(iterate).not.toHaveBeenCalled();
    expect(shadow.commit().reason).toBe('unsupported-container');
    expect(iterate).toHaveBeenCalledTimes(1);
  });

  it('rejects Map subclasses that could validate different values from their stored slots', () => {
    const read = jest.fn(() => 'hidden');
    const stored = fixture.node(a);
    Object.defineProperty(stored, 'extra', { enumerable: true, get: read });
    class DifferentEntries extends Map<K, N> {
      [Symbol.iterator]() {
        return new Map([[a, fixture.node(a)]])[Symbol.iterator]();
      }
    }
    const shadow = make(new DifferentEntries([[a, stored]]));
    expect(read).not.toHaveBeenCalled();
    expect(shadow.commit().reason).toBe('unsupported-container');
    expect(read).not.toHaveBeenCalled();
  });

  it('does not mistake a Map prototype for a real Map container', () => {
    const shadow = make(Object.create(Map.prototype));
    expect(() => shadow.commit()).toThrow(TypeError);
    shadow.dispose();
  });

  it('rejects a Proxy Map before invoking container traps', () => {
    const trap = jest.fn(Reflect.getPrototypeOf);
    const entries = new Proxy<Map<K, N>>(new Map([[a, fixture.node(a)]]), {
      getPrototypeOf: trap,
    });
    const shadow = make(entries);
    expect(trap).not.toHaveBeenCalled();
    // The legacy baseline rejects the incompatible Map receiver itself.
    expect(() => shadow.commit()).toThrow(TypeError);
    shadow.dispose();
  });

  it('rejects proxies before invoking their traps', () => {
    const trap = jest.fn(Reflect.getOwnPropertyDescriptor);
    const n = new Proxy(fixture.node(a), { getOwnPropertyDescriptor: trap });
    const shadow = make(new Map([[a, n]]));
    expect(trap).not.toHaveBeenCalled();
    try {
      expect(shadow.commit().reason).toBe('unsupported-source');
    } catch (error) {
      expect(error.name).toBe('DataCloneError');
    }
    shadow.dispose();
  });

  it.each(['undo', 'redo', 'remote', 'cancel', 'exception', ''])(
    'uses full comparison after explicit %s invalidation',
    (reason) => {
      const shadow = make();
      shadow.commit();
      const token = shadow.prepare();
      shadow.invalidate(reason);
      expect(shadow.commit(token)).toMatchObject({ mode: 'full-scan', reason });
      expect(shadow.commit().mode).toBe('full-scan');
    },
  );

  it('retires pending proofs, releases owned records and preserves an escaped external map', () => {
    const compare = jest.fn(adapter.compare),
      shadow = make(undefined, { ...adapter, compare });
    shadow.commit();
    const token = shadow.prepare(),
      external = shadow.escapeSource();
    shadow.dispose();
    shadow.dispose();
    expect(shadow.retainedRecords()).toBe(0);
    expect(shadow.commit(token)).toEqual({
      mode: 'discarded',
      reason: 'retired',
    });
    expect(shadow.commit()).toEqual({ mode: 'discarded', reason: 'retired' });
    expect(external.size).toBe(1);
    expect(compare).toHaveBeenCalledTimes(1);
    expect(() => shadow.set(a, fixture.node(a))).toThrow('Retired');
  });

  it('discards a comparison that retires its owner before returning', () => {
    let retire = false;
    const shadow = make(undefined, {
      ...adapter,
      compare: (...args) => {
        const result = adapter.compare(...args);
        if (retire) shadow.dispose();
        return result;
      },
    });
    shadow.commit();
    retire = true;
    expect(shadow.commit()).toEqual({ mode: 'discarded', reason: 'retired' });
    expect(shadow.retainedRecords()).toBe(0);
  });

  it('discards an exception after its owner is retired', () => {
    let retire = false;
    const shadow = make(undefined, {
      ...adapter,
      compare: (...args) => {
        const result = adapter.compare(...args);
        if (retire) {
          shadow.dispose();
          throw new Error('late failure');
        }
        return result;
      },
    });
    shadow.commit();
    retire = true;
    expect(shadow.commit()).toEqual({ mode: 'discarded', reason: 'retired' });
    expect(shadow.retainedRecords()).toBe(0);
  });

  it('discards superseded work and catches a deliberately incorrect reuse candidate', () => {
    let change = false;
    const shadow = make(undefined, {
      ...adapter,
      compare: (...args) => {
        const result = adapter.compare(...args);
        if (change) shadow.set(a, edited(a, 'blue'));
        return result;
      },
    });
    shadow.commit();
    change = true;
    expect(shadow.commit()).toEqual({
      mode: 'discarded',
      reason: 'superseded',
    });
    change = false;
    expect(shadow.commit().changedIds).toEqual([a]);
    let diverge = false;
    const broken = make(undefined, {
      ...adapter,
      compare: (...args) => {
        const result = adapter.compare(...args);
        return diverge
          ? Object.assign(Object.create(Object.getPrototypeOf(result)), result)
          : result;
      },
    });
    broken.commit();
    diverge = true;
    expect(() => broken.commit()).toThrow('reuse diverged');
    expect(broken.commit().reason).toBe('shadow-divergence');
  });

  it('invalidates reentrant commits and preserves the baseline failure', () => {
    let reenter = false;
    const shadow = make(undefined, {
      ...adapter,
      compare: (...args) => {
        const result = adapter.compare(...args);
        if (reenter) shadow.commit();
        return result;
      },
    });
    shadow.commit();
    reenter = true;
    expect(shadow.commit()).toEqual({
      mode: 'discarded',
      reason: 'superseded',
    });
    reenter = false;
    expect(shadow.commit().reason).toBe('reentrant-commit');
  });

  it('rejects cyclic graphs without reading them through a recursive comparator', () => {
    const n = Object.assign(fixture.node(a), { extra: {} });
    n.extra = n;
    const shadow = make(new Map([[a, n]]));
    // Core JSON cloning throws; ECS structuredClone retains the cycle, so do
    // not compare that unsupported graph a second time (its comparator recurses).
    try {
      expect(shadow.commit().reason).toBe('unsupported-source');
    } catch (error) {
      expect(error).toBeInstanceOf(TypeError);
    }
    shadow.dispose();
  });

  it('starts a detached new owner without reviving proofs from a retired owner', () => {
    const old = make();
    old.commit();
    const token = old.prepare(),
      source = old.escapeSource();
    old.dispose();
    const fresh = make(source);
    fresh.commit();
    fixture.mutate(source.get(a)!, 'external');
    expect(fresh.commit(token).reason).toBe('untrusted-token');
    expect(fresh.commit().mode).toBe('reuse-candidate');
    expect(value(fresh)).toBe('red');
    expect(Object.keys(fresh.inspect())).toEqual([
      'elements',
      'appState',
      'meta',
    ]);
  });

  describe('privately owned app state', () => {
    it('detaches state input and checks an unchanged state proposal against the real baseline', () => {
      const compare = jest.fn(adapter.compare);
      const shadow = make(undefined, { ...adapter, compare });
      const state = fixture.state();
      const expected = structuredClone(
        adapter.compare(adapter.empty(), new Map([[a, fixture.node(a)]]), state)
          .appState,
      );
      shadow.setOwnedAppState(state);
      Object.assign(state as object, { zoom: 99, filter: 'external' });
      expect(shadow.commit().reason).toBe('uncommitted-writes');
      expect(shadow.inspect().appState).toEqual(expected);
      expect(shadow.commit()).toMatchObject({
        mode: 'reuse-candidate',
        baselineReused: true,
      });
      expect(compare).toHaveBeenCalledTimes(2);
      const copy = shadow.inspect();
      Object.assign(copy.appState as object, {
        zoom: 17,
        filter: 'inspection',
      });
      expect(shadow.inspect().appState).toEqual(expected);
      shadow.dispose();
    });

    it('invalidates an earlier token when state changes and preserves both document and state edits', () => {
      const shadow = make();
      shadow.commit();
      const token = shadow.prepare();
      shadow.setOwnedAppState(fixture.state());
      shadow.set(a, edited(a, 'blue'));
      expect(shadow.commit(token)).toMatchObject({
        reason: 'stale-token',
        changedIds: [a],
      });
      expect(shadow.inspect().meta.didAppStateChange).toBe(true);
      expect(value(shadow)).toBe('blue');
      expect(shadow.commit().mode).toBe('reuse-candidate');
      shadow.dispose();
    });

    it('does not let an owned state update conceal a retained document alias', () => {
      const shadow = make(
        new Map([
          [a, fixture.node(a)],
          [b, fixture.node(b)],
        ]),
      );
      shadow.commit();
      const alias = shadow.escapeSource().get(a)!;
      fixture.mutate(alias, 'unknown');
      (alias as { versionNonce: number }).versionNonce++;
      shadow.set(b, edited(b, 'known'));
      shadow.setOwnedAppState(fixture.state());
      expect(shadow.commit()).toMatchObject({
        reason: 'mutable-source',
        changedIds: [a, b],
      });
      expect(value(shadow)).toBe('unknown');
      expect(value(shadow, b)).toBe('known');
      expect(shadow.inspect().meta.didAppStateChange).toBe(true);
      shadow.dispose();
    });

    it('keeps the legacy app-state argument permanently on fallback without reviving older private state', () => {
      const shadow = make();
      shadow.setOwnedAppState(fixture.state());
      const legacy = Object.assign(fixture.state() as object, {
        zoom: 7,
        filter: 'legacy',
      }) as A;
      expect(shadow.commit(undefined, legacy).reason).toBe('app-state');
      const expected = shadow.inspect().appState;
      expect(shadow.retainedAppState()).toBe(false);
      expect(shadow.commit().reason).toBe('app-state');
      expect(shadow.inspect().appState).toEqual(expected);
      shadow.setOwnedAppState(fixture.state());
      expect(shadow.commit().reason).toBe('app-state');
      expect(shadow.commit().mode).toBe('full-scan');
      shadow.dispose();
    });

    it('rejects non-finite state without restoring trust after a supported update', () => {
      const shadow = make();
      shadow.setOwnedAppState(
        Object.assign(fixture.state() as object, {
          unsupportedValue: NaN,
        }) as A,
      );
      expect(shadow.commit().reason).toBe('unsupported-app-state');
      shadow.setOwnedAppState(fixture.state());
      expect(shadow.commit().reason).toBe('unsupported-app-state');
      shadow.dispose();
    });

    it('does not invoke proxy traps in state admission and preserves the baseline error', () => {
      const error = new Error('state proxy read');
      const trap = jest.fn(() => {
        throw error;
      });
      const state = new Proxy(fixture.state() as object, {
        get: trap,
        ownKeys: trap,
      });
      const shadow = make();
      shadow.setOwnedAppState(state as A);
      expect(trap).not.toHaveBeenCalled();
      expect(() => shadow.commit()).toThrow(error);
      shadow.setOwnedAppState(fixture.state());
      expect(shadow.commit().reason).toBe('unsupported-app-state');
      shadow.dispose();
    });

    it('keeps a mutable previous app state invalidated while restoring the owned value', () => {
      const shadow = make();
      shadow.setOwnedAppState(fixture.state());
      shadow.commit();
      const expected = shadow.inspect().appState;
      const previous = shadow.escapeSnapshot();
      Object.assign(previous.appState as object, {
        zoom: 17,
        filter: 'external',
      });
      expect(shadow.commit().reason).toBe('mutable-snapshot');
      expect(shadow.inspect().appState).toEqual(expected);
      expect(shadow.commit().mode).toBe('full-scan');
      shadow.dispose();
    });

    it('discards state replaced during comparison without installing the obsolete result', () => {
      let replace = false;
      let shadow: ReturnType<typeof make>;
      shadow = make(undefined, {
        ...adapter,
        compare(...args) {
          const actual = adapter.compare(...args);
          if (replace) {
            replace = false;
            shadow.setOwnedAppState(fixture.state());
          }
          return actual;
        },
      });
      shadow.commit();
      replace = true;
      expect(shadow.commit()).toMatchObject({
        mode: 'discarded',
        reason: 'superseded',
      });
      expect(shadow.commit().reason).toBe('uncommitted-writes');
      expect(shadow.commit().mode).toBe('reuse-candidate');
      shadow.dispose();
    });

    it('releases state and proofs when retired during comparison and rejects later state writes', () => {
      let retire = false;
      let shadow: ReturnType<typeof make>;
      shadow = make(undefined, {
        ...adapter,
        compare(...args) {
          const actual = adapter.compare(...args);
          if (retire) shadow.dispose();
          return actual;
        },
      });
      shadow.setOwnedAppState(fixture.state());
      shadow.commit();
      expect(shadow.retainedAppState()).toBe(true);
      retire = true;
      expect(shadow.commit()).toMatchObject({
        mode: 'discarded',
        reason: 'retired',
      });
      expect(shadow.retainedAppState()).toBe(false);
      expect(shadow.retainedRecords()).toBe(0);
      expect(() => shadow.setOwnedAppState(fixture.state())).toThrow('Retired');
    });
  });
}

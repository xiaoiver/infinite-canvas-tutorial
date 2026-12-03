import { OwnedWriteJournal } from './owned-write-journal';
import type { ShadowAdapter, ShadowSnapshot } from './owned-snapshot-shadow';

export function generatedDeletionContract<
  K extends string | number,
  N extends object,
  A,
  S extends ShadowSnapshot<K, N, A>,
>(
  adapter: ShadowAdapter<K, N, A, S>,
  fixture: {
    keys: [K, K];
    node(key: K, value?: string, bump?: boolean): N;
    change(node: N): void;
  },
) {
  const [a, b] = fixture.keys;
  const make = () => {
    const source = new Map([
      [a, fixture.node(a)],
      [b, fixture.node(b)],
    ]);
    const journal = new OwnedWriteJournal(adapter, source, source, undefined, {
      generatedDeletions: true,
    });
    let snapshot = adapter.compare(adapter.empty(), source, undefined);
    return {
      source,
      journal,
      run(tamper?: (actual: S) => void) {
        const previous = snapshot;
        snapshot = adapter.compare(snapshot, source, undefined);
        tamper?.(snapshot);
        return {
          actual: snapshot,
          report: journal.observe(snapshot, source, previous),
        };
      },
    };
  };
  it('reconstructs declared tombstones with exact generated values and exposes stable-omission reuse differences', () => {
    const { source, journal, run } = make();
    source.delete(b);
    journal.remove([b]);
    const first = run();
    expect(first.report).toMatchObject({
      equivalent: true,
      acceptedDeletionIds: [b],
      rejectedDeletionIds: [],
      snapshotReuseEquivalent: true,
      runtimeEligible: false,
    });
    const expected = structuredClone(first.actual.elements.get(b));
    expect(journal.inspect().elements.get(b)).toEqual(expected);
    const next = run();
    expect(next.report).toMatchObject({
      equivalent: true,
      acceptedDeletionIds: [b],
      snapshotReuseEquivalent: false,
      reasons: expect.arrayContaining([
        'snapshot-reuse-divergence',
        'generated-values-observed-after-baseline',
      ]),
    });
    expect(structuredClone(next.actual.elements.get(b))).toEqual(expected);
    expect(source.has(b)).toBe(false);
    journal.dispose();
  });
  it('does not infer a missing deletion declaration from the real result', () => {
    const { source, journal, run } = make();
    source.delete(b);
    const { report } = run();
    expect(report).toMatchObject({
      equivalent: false,
      acceptedDeletionIds: [],
      reasons: expect.arrayContaining(['omitted-source-records']),
    });
    expect(source.has(b)).toBe(false);
    journal.dispose();
  });
  it('rejects a changed payload rather than copying the whole generated record', () => {
    const { source, journal, run } = make();
    source.delete(b);
    journal.remove([b]);
    const { actual, report } = run((snapshot) =>
      fixture.change(snapshot.elements.get(b)!),
    );
    expect(report).toMatchObject({
      equivalent: false,
      acceptedDeletionIds: [],
      rejectedDeletionIds: [b],
      reasons: expect.arrayContaining(['generated-deletion-divergence']),
    });
    const before = structuredClone(actual.elements);
    journal.inspect().elements.clear();
    expect(structuredClone(actual.elements)).toEqual(before);
    journal.dispose();
  });
  it.each([
    ['version', -1],
    ['updated', Infinity],
    ['versionNonce', 1.25],
    ['isDeleted', false],
  ])(
    'rejects invalid generated %s without changing the real record',
    (field, value) => {
      const { source, journal, run } = make();
      source.delete(b);
      journal.remove([b]);
      const { actual, report } = run((snapshot) =>
        Object.assign(snapshot.elements.get(b)!, { [field as string]: value }),
      );
      expect(report).toMatchObject({
        equivalent: false,
        rejectedDeletionIds: [b],
        runtimeEligible: false,
      });
      expect(
        (actual.elements.get(b)! as Record<string, unknown>)[field as string],
      ).toBe(value);
      journal.dispose();
    },
  );
  it('keeps an unknown live-node edit visible alongside a declared deletion', () => {
    const { source, journal, run } = make();
    source.delete(b);
    journal.remove([b]);
    source.set(a, fixture.node(a, 'unknown', true));
    const { report } = run();
    expect(report).toMatchObject({
      equivalent: false,
      acceptedDeletionIds: [b],
      differingIds: [a],
    });
    expect(run().report).toMatchObject({
      equivalent: true,
      runtimeEligible: false,
      reasons: expect.arrayContaining(['write-journal-divergence']),
    });
    journal.dispose();
  });
  it('cancels old deletion intent when a declared write resurrects the same ID', () => {
    const { source, journal, run } = make();
    source.delete(b);
    journal.remove([b]);
    const { actual } = run();
    const next = fixture.node(b, 'resurrected', true);
    Object.assign(next, {
      versionNonce:
        (actual.elements.get(b)! as { versionNonce: number }).versionNonce + 1,
    });
    source.set(b, next);
    journal.write(new Map([[b, next]]));
    expect(run().report).toMatchObject({
      equivalent: true,
      acceptedDeletionIds: [],
      rejectedDeletionIds: [],
    });
    source.delete(b);
    journal.remove([b]);
    source.set(b, next);
    journal.write(new Map([[b, next]]));
    expect(run().report).toMatchObject({
      equivalent: true,
      acceptedDeletionIds: [],
      rejectedDeletionIds: [],
    });
    journal.dispose();
  });
  it('rejects a stale intent when the actual source still contains the live record', () => {
    const { source, journal, run } = make();
    journal.remove([b]);
    expect(run().report).toMatchObject({
      equivalent: false,
      rejectedDeletionIds: [b],
      reasons: expect.arrayContaining(['stale-deletion-intent']),
    });
    expect(source.has(b)).toBe(true);
    journal.dispose();
  });
  it.each(['history', 'exception', 'cancel'])(
    'does not revive deletion intents after %s invalidation',
    (reason) => {
      const { source, journal, run } = make();
      source.delete(b);
      journal.remove([b]);
      journal.invalidate(reason);
      expect(journal.retainedDeletionIds()).toBe(0);
      expect(run().report).toMatchObject({
        equivalent: false,
        acceptedDeletionIds: [],
        reasons: expect.arrayContaining([reason, 'omitted-source-records']),
      });
      journal.dispose();
    },
  );
  it('clears pending intents across whole-document replacement', () => {
    const { source, journal, run } = make();
    source.delete(b);
    journal.remove([b]);
    journal.replace(source);
    expect(journal.retainedDeletionIds()).toBe(0);
    expect(run().report).toMatchObject({
      acceptedDeletionIds: [],
      runtimeEligible: false,
      reasons: expect.arrayContaining([
        'document-replaced',
        'omitted-source-records',
      ]),
    });
    journal.dispose();
  });
  it('bootstraps retained tombstones explicitly without certifying original snapshot reuse', () => {
    const source = new Map([
      [a, fixture.node(a)],
      [b, fixture.node(b)],
    ]);
    let actual = adapter.compare(adapter.empty(), source, undefined);
    source.delete(b);
    actual = adapter.compare(actual, source, undefined);
    const journal = new OwnedWriteJournal(
      adapter,
      source,
      actual.elements,
      undefined,
      { generatedDeletions: true },
    );
    const previous = actual;
    actual = adapter.compare(actual, source, undefined);
    expect(journal.observe(actual, source, previous)).toMatchObject({
      equivalent: true,
      acceptedDeletionIds: [b],
      snapshotReuseEquivalent: false,
      runtimeEligible: false,
    });
    expect(journal.inspect().elements.get(b)).toEqual(
      structuredClone(actual.elements.get(b)),
    );
    journal.dispose();
  });
  it('keeps a missing-ID removal a no-op and releases pending intents on retirement', () => {
    const { source, journal, run } = make();
    journal.remove([(typeof a === 'number' ? -1 : 'missing') as K]);
    expect(run().report).toMatchObject({
      equivalent: true,
      acceptedDeletionIds: [],
      rejectedDeletionIds: [],
    });
    journal.remove([b]);
    journal.dispose();
    expect(journal.retainedDeletionIds()).toBe(0);
    expect(journal.retainedRecords()).toBe(0);
    expect(source.has(b)).toBe(true);
    expect(() => journal.remove([])).toThrow('Retired');
  });
}

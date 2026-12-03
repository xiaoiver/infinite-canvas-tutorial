import { generatedDeletionContract } from './generated-deletion-contract';
import { OwnedWriteJournal } from './owned-write-journal';
import type { ShadowAdapter, ShadowSnapshot } from './owned-snapshot-shadow';

export function writeJournalContract<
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
    unversionedChanges: boolean;
  },
) {
  const [a, b] = fixture.keys;
  const make = () => {
    const source = new Map([
      [a, fixture.node(a)],
      [b, fixture.node(b)],
    ]);
    const journal = new OwnedWriteJournal(adapter, source);
    let snapshot = adapter.compare(adapter.empty(), source, undefined);
    return {
      source,
      journal,
      baseline() {
        snapshot = adapter.compare(snapshot, source, undefined);
        return snapshot;
      },
    };
  };
  it('checks declared normalized writes and unchanged proposals against an independently run baseline', () => {
    const { source, journal, baseline } = make();
    source.set(b, fixture.node(b, 'blue', true));
    journal.write(new Map([[b, source.get(b)!]]));
    const actual = baseline(),
      before = structuredClone(actual.elements);
    const map = actual.elements;
    const roots = [...map.values()];
    expect(journal.observe(actual, source)).toMatchObject({
      equivalent: true,
      runtimeEligible: false,
      mode: 'full-scan',
      proposal: 'full-scan',
    });
    expect(journal.observe(baseline(), source)).toMatchObject({
      equivalent: true,
      runtimeEligible: false,
      proposal: 'reuse-candidate',
    });
    expect(actual.elements).toBe(map);
    expect(
      [...actual.elements.values()].every((node, i) => node === roots[i]),
    ).toBe(true);
    expect(structuredClone(actual.elements)).toEqual(before);
    journal.dispose();
  });
  it('detects an unknown edit alongside a declared write and stays invalidated after reconciliation', () => {
    const { source, journal, baseline } = make();
    source.set(a, fixture.node(a, 'unknown', true));
    source.set(b, fixture.node(b, 'known', true));
    journal.write(new Map([[b, source.get(b)!]]));
    expect(journal.observe(baseline(), source)).toMatchObject({
      equivalent: false,
      differingIds: [a],
      reasons: expect.arrayContaining(['write-journal-divergence']),
    });
    expect(journal.observe(baseline(), source)).toMatchObject({
      equivalent: true,
      proposal: 'full-scan',
      runtimeEligible: false,
      reasons: expect.arrayContaining(['write-journal-divergence']),
    });
    journal.dispose();
  });
  it('keeps omitted records on fallback and mirrors resurrection without lending records', () => {
    const { source, journal, baseline } = make();
    source.delete(b);
    journal.remove([b]);
    expect(journal.observe(baseline(), source)).toMatchObject({
      mode: 'full-scan',
      runtimeEligible: false,
      reasons: expect.arrayContaining(['omitted-source-records']),
    });
    source.set(b, fixture.node(b, 'resurrected', true));
    journal.write(new Map([[b, source.get(b)!]]));
    expect(journal.observe(baseline(), source).equivalent).toBe(true);
    const copy = journal.inspect();
    copy.elements.clear();
    expect(journal.inspect().elements.size).toBe(2);
    journal.dispose();
  });
  it('detaches command inputs and detects later mutations through their retained aliases', () => {
    const { source, journal, baseline } = make();
    const input = fixture.node(a, 'submitted', true);
    source.set(a, input);
    journal.write(new Map([[a, input]]));
    fixture.change(input);
    expect(journal.observe(baseline(), source)).toMatchObject({
      equivalent: false,
      differingIds: [a],
      runtimeEligible: false,
    });
    journal.dispose();
  });
  it("preserves each backend's unversioned content eligibility", () => {
    const { source, journal, baseline } = make();
    source.set(a, fixture.node(a, 'unversioned', false));
    expect(journal.observe(baseline(), source).equivalent).toBe(
      !fixture.unversionedChanges,
    );
    journal.dispose();
  });
  it('checks ordered snapshot keys independently of Map value equality', () => {
    const { source, journal, baseline } = make();
    const actual = baseline();
    const reordered = Object.assign(
      Object.create(Object.getPrototypeOf(actual)),
      actual,
      { elements: new Map([...actual.elements].reverse()) },
    );
    expect(journal.observe(reordered, source)).toMatchObject({
      equivalent: false,
      differingIds: [],
      orderMismatch: true,
    });
    journal.dispose();
  });
  it('observes mutable previous-snapshot divergence without changing the real result', () => {
    const { source, journal, baseline } = make();
    const actual = baseline();
    fixture.change(actual.elements.get(a)!);
    const before = structuredClone(actual.elements);
    const map = actual.elements;
    const roots = [...map.values()];
    expect(journal.observe(actual, source)).toMatchObject({
      equivalent: false,
      differingIds: [a],
    });
    expect(actual.elements).toBe(map);
    expect(
      [...actual.elements.values()].every((node, i) => node === roots[i]),
    ).toBe(true);
    expect(structuredClone(actual.elements)).toEqual(before);
    journal.dispose();
  });
  it('releases records and rejects late commands including empty batches', () => {
    const { source, journal, baseline } = make();
    const actual = baseline();
    journal.dispose();
    expect(journal.retainedRecords()).toBe(0);
    expect(journal.observe(actual, source)).toMatchObject({
      mode: 'discarded',
      reasons: ['retired'],
    });
    expect(() => journal.write(new Map())).toThrow('Retired');
    expect(() => journal.remove([])).toThrow('Retired');
    expect(source.size).toBe(2);
  });
  it('discards an observation retired during its candidate comparison', () => {
    let retire = false;
    let journal: OwnedWriteJournal<K, N, A, S>;
    const source = new Map([[a, fixture.node(a)]]);
    const actual = adapter.compare(adapter.empty(), source, undefined);
    journal = new OwnedWriteJournal(
      {
        ...adapter,
        compare(...args) {
          const result = adapter.compare(...args);
          if (retire) journal.dispose();
          return result;
        },
      },
      source,
    );
    retire = true;
    expect(journal.observe(actual, source)).toMatchObject({
      mode: 'discarded',
      reasons: ['retired'],
    });
    expect(journal.retainedRecords()).toBe(0);
  });
  describe('baseline-generated deletion model', () =>
    generatedDeletionContract(adapter, fixture));
}

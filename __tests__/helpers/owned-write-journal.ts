import { reconstructDeletionRecord } from './generated-deletion-record';
import { isDeepStrictEqual } from 'node:util';
import {
  OwnedSnapshotShadow,
  isPlainData,
  isPlainMap,
  type ShadowAdapter,
  type ShadowSnapshot,
  type ShadowReport,
} from './owned-snapshot-shadow';

export type WriteJournalReport<K> = {
  runtimeEligible: false;
  mode: 'full-scan' | 'discarded';
  proposal?: ShadowReport<K>['mode'];
  equivalent?: boolean;
  differingIds?: K[];
  orderMismatch?: boolean;
  appStateEquivalent?: boolean;
  acceptedDeletionIds?: K[];
  rejectedDeletionIds?: K[];
  snapshotReuseEquivalent?: boolean;
  reasons: string[];
};

/**
 * Node-only diagnostic: compare an owned command mirror with an ALREADY RUN
 * real baseline. It cannot authorize reuse of the mutable runtime source.
 * State values can be explicitly modelled; whole-snapshot flags and runtime
 * ownership remain outside this gate.
 */
export class OwnedWriteJournal<
  K extends string | number,
  N extends object,
  A,
  S extends ShadowSnapshot<K, N, A>,
> {
  #shadow: OwnedSnapshotShadow<K, N, A, S>;
  #reasons = new Set<string>();
  #disposed = false;
  #appStateModelled = false;
  #generatedDeletions = false;
  #pendingDeletes = new Set<K>();
  #knownTombstones = new Set<K>();

  constructor(
    adapter: ShadowAdapter<K, N, A, S>,
    source: Map<K, N>,
    previousElements: Map<K, N> = source,
    ownedState?: { previous: A },
    options: { generatedDeletions?: boolean } = {},
  ) {
    this.#generatedDeletions =
      options.generatedDeletions === true &&
      isPlainMap(source) &&
      isPlainMap(previousElements);
    const unsupportedContainer =
      options.generatedDeletions === true && !this.#generatedDeletions;
    if (this.#generatedDeletions) {
      for (const [key, node] of previousElements) {
        if (
          !source.has(key) &&
          isPlainData(node) &&
          Object.getOwnPropertyDescriptor(node, 'isDeleted')?.value === true
        )
          this.#knownTombstones.add(key);
      }
    }
    this.#shadow = new OwnedSnapshotShadow(adapter, previousElements);
    if (ownedState) {
      this.#appStateModelled = true;
      this.#shadow.setOwnedAppState(ownedState.previous);
    }
    this.#shadow.commit();
    if (previousElements !== source)
      this.#shadow.replace(this.completeSource(source, previousElements));
    if (unsupportedContainer) this.invalidate('unsupported-deletion-container');
  }

  private alive() {
    if (this.#disposed) throw new Error('Retired write journal');
  }

  write(records: Map<K, N>) {
    this.alive();
    for (const [key, node] of records) {
      this.#pendingDeletes.delete(key);
      this.#knownTombstones.delete(key);
      this.#shadow.set(key, node);
    }
  }

  setOwnedAppState(state: A) {
    this.alive();
    this.#appStateModelled = true;
    this.#shadow.setOwnedAppState(state);
  }

  remove(keys: K[]) {
    this.alive();
    for (const key of keys) {
      if (this.#generatedDeletions) this.#pendingDeletes.add(key);
      this.#shadow.delete(key);
    }
  }

  replace(source: Map<K, N>) {
    this.invalidate('document-replaced');
    this.#knownTombstones.clear();
    this.#shadow.replace(source);
  }

  invalidate(reason: string) {
    this.#shadow.invalidate(reason);
    this.#reasons.add(reason);
    this.#pendingDeletes.clear();
  }

  private completeSource(source: Map<K, N>, previous: Map<K, N>) {
    if (!this.#generatedDeletions) return source;
    const complete = new Map(source);
    for (const key of this.#knownTombstones) {
      const node = previous.get(key);
      if (!source.has(key) && node) complete.set(key, node);
    }
    return complete;
  }

  private observeDeletions(actual: S, source: Map<K, N>) {
    const accepted: K[] = [],
      rejected: K[] = [];
    if (!this.#generatedDeletions) return { accepted, rejected };
    const declared = new Set(this.#pendingDeletes);
    this.#pendingDeletes.clear();
    const previous = this.#shadow.inspect().elements;
    for (const key of new Set([...declared, ...this.#knownTombstones])) {
      if (source.has(key)) {
        rejected.push(key);
        this.invalidate(
          declared.has(key)
            ? 'stale-deletion-intent'
            : 'untracked-resurrection',
        );
        continue;
      }
      const before = previous.get(key),
        after = actual.elements.get(key);
      if (!before && !after && declared.has(key)) continue;
      const expected =
        before && after && reconstructDeletionRecord(before, after);
      if (!expected) {
        rejected.push(key);
        this.invalidate('generated-deletion-divergence');
        continue;
      }
      this.#shadow.set(key, expected);
      this.#knownTombstones.add(key);
      accepted.push(key);
    }
    return { accepted, rejected };
  }

  observe(
    actual: S,
    source: Map<K, N>,
    previousSnapshot?: S,
  ): WriteJournalReport<K> {
    if (this.#disposed)
      return {
        runtimeEligible: false,
        mode: 'discarded',
        reasons: ['retired'],
      };
    const deletion = this.observeDeletions(actual, source);
    // Omission creates runtime-specific random nonce/timestamp metadata. Keep
    // it explicitly ineligible instead of normalizing away a real difference.
    if (
      [...actual.elements.keys()].some(
        (key) => !source.has(key) && !this.#knownTombstones.has(key),
      )
    )
      this.invalidate('omitted-source-records');
    const proposal = this.#shadow.commit();
    if (proposal.mode === 'discarded')
      return {
        runtimeEligible: false,
        mode: 'discarded',
        reasons: [proposal.reason!],
      };
    const snapshotReuseEquivalent =
      !this.#generatedDeletions || previousSnapshot === undefined
        ? undefined
        : proposal.baselineReused === (actual === previousSnapshot);
    if (snapshotReuseEquivalent === false)
      this.invalidate('snapshot-reuse-divergence');
    const inspection = this.#shadow.inspect();
    const candidate = inspection.elements;
    // Both copies use the same clone realm. Compare full values without
    // mistaking Jest/host prototypes for document changes.
    const actualValues = structuredClone(actual.elements);
    const differingIds = [
      ...new Set([...candidate.keys(), ...actualValues.keys()]),
    ].filter(
      (key) =>
        candidate.has(key) !== actualValues.has(key) ||
        !isDeepStrictEqual(candidate.get(key), actualValues.get(key)),
    );
    const orderMismatch = !isDeepStrictEqual(
      [...candidate.keys()],
      [...actualValues.keys()],
    );
    const appStateEquivalent = this.#appStateModelled
      ? isDeepStrictEqual(inspection.appState, structuredClone(actual.appState))
      : undefined;
    const equivalent =
      !differingIds.length &&
      !orderMismatch &&
      appStateEquivalent !== false &&
      !deletion.rejected.length;
    if (!equivalent) {
      this.invalidate('write-journal-divergence');
      if (appStateEquivalent === false)
        this.invalidate('app-state-journal-divergence');
      // Recover diagnostic values only. Permanent invalidation survives this
      // copy; neither this snapshot nor the real runtime becomes certified.
      if (this.#appStateModelled)
        this.#shadow.setOwnedAppState(actual.appState);
      for (const key of this.#knownTombstones) {
        if (source.has(key)) this.#knownTombstones.delete(key);
      }
      this.#shadow.replace(this.completeSource(source, candidate));
      this.#shadow.commit();
    }
    return {
      runtimeEligible: false,
      mode: 'full-scan',
      proposal: proposal.mode,
      equivalent,
      differingIds,
      orderMismatch,
      appStateEquivalent,
      ...(this.#generatedDeletions
        ? {
            acceptedDeletionIds: deletion.accepted,
            rejectedDeletionIds: deletion.rejected,
          }
        : {}),
      snapshotReuseEquivalent,
      reasons: [
        ...new Set([
          'legacy-runtime-source',
          'runtime-previous-snapshot-unprotected',
          this.#appStateModelled
            ? 'app-state-values-only'
            : 'app-state-not-modelled',
          ...(this.#appStateModelled
            ? ['whole-snapshot-flags-not-modelled']
            : []),
          ...(this.#generatedDeletions
            ? [
                'generated-values-observed-after-baseline',
                'whole-snapshot-flags-not-modelled',
              ]
            : []),
          ...this.#reasons,
          ...(proposal.reason ? [proposal.reason] : []),
        ]),
      ],
    };
  }

  inspect() {
    return this.#shadow.inspect();
  }

  dispose() {
    this.#disposed = true;
    this.#shadow.dispose();
    this.#reasons.clear();
    this.#appStateModelled = false;
    this.#pendingDeletes.clear();
    this.#knownTombstones.clear();
  }

  retainedDeletionIds() {
    return this.#pendingDeletes.size + this.#knownTombstones.size;
  }

  retainedRecords() {
    return this.#shadow.retainedRecords();
  }
}

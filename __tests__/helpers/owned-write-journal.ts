import { isDeepStrictEqual } from 'node:util';
import {
  OwnedSnapshotShadow,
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

  constructor(
    adapter: ShadowAdapter<K, N, A, S>,
    source: Map<K, N>,
    previousElements: Map<K, N> = source,
    ownedState?: { previous: A },
  ) {
    this.#shadow = new OwnedSnapshotShadow(adapter, previousElements);
    if (ownedState) {
      this.#appStateModelled = true;
      this.#shadow.setOwnedAppState(ownedState.previous);
    }
    this.#shadow.commit();
    if (previousElements !== source) this.#shadow.replace(source);
  }

  private alive() {
    if (this.#disposed) throw new Error('Retired write journal');
  }

  write(records: Map<K, N>) {
    this.alive();
    for (const [key, node] of records) this.#shadow.set(key, node);
  }

  setOwnedAppState(state: A) {
    this.alive();
    this.#appStateModelled = true;
    this.#shadow.setOwnedAppState(state);
  }

  remove(keys: K[]) {
    this.alive();
    for (const key of keys) this.#shadow.delete(key);
  }

  replace(source: Map<K, N>) {
    this.invalidate('document-replaced');
    this.#shadow.replace(source);
  }

  invalidate(reason: string) {
    this.#shadow.invalidate(reason);
    this.#reasons.add(reason);
  }

  observe(actual: S, source: Map<K, N>): WriteJournalReport<K> {
    if (this.#disposed)
      return {
        runtimeEligible: false,
        mode: 'discarded',
        reasons: ['retired'],
      };
    // Omission creates runtime-specific random nonce/timestamp metadata. Keep
    // it explicitly ineligible instead of normalizing away a real difference.
    if ([...actual.elements.keys()].some((key) => !source.has(key)))
      this.invalidate('omitted-source-records');
    const proposal = this.#shadow.commit();
    if (proposal.mode === 'discarded')
      return {
        runtimeEligible: false,
        mode: 'discarded',
        reasons: [proposal.reason!],
      };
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
      !differingIds.length && !orderMismatch && appStateEquivalent !== false;
    if (!equivalent) {
      this.invalidate('write-journal-divergence');
      if (appStateEquivalent === false)
        this.invalidate('app-state-journal-divergence');
      // Recover diagnostic values only. Permanent invalidation survives this
      // copy; neither this snapshot nor the real runtime becomes certified.
      if (this.#appStateModelled)
        this.#shadow.setOwnedAppState(actual.appState);
      this.#shadow.replace(source);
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
      reasons: [
        'legacy-runtime-source',
        'runtime-previous-snapshot-unprotected',
        this.#appStateModelled
          ? 'app-state-values-only'
          : 'app-state-not-modelled',
        ...(this.#appStateModelled
          ? ['whole-snapshot-flags-not-modelled']
          : []),
        ...this.#reasons,
        ...(proposal.reason ? [proposal.reason] : []),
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
  }

  retainedRecords() {
    return this.#shadow.retainedRecords();
  }
}

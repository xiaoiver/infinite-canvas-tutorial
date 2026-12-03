import { types } from 'node:util';
import { isPlainMap, isPlainData, protect } from './owned-shadow-data';
export { isPlainMap, isPlainData } from './owned-shadow-data';
import {
  unchangedSnapshotCandidate,
  compareSnapshotTransition,
  snapshotTransitionSignature,
  type SnapshotFactory,
  type SnapshotCandidate,
  type SnapshotTransitionSignature,
} from './snapshot-transition';

/** Node-only experiment. Never imported by a runtime package or browser fixture. */
export interface ShadowSnapshot<K, N, A> {
  elements: Map<K, N>;
  appState: A;
  meta: {
    didElementsChange: boolean;
    didAppStateChange: boolean;
    isEmpty?: boolean;
  };
}
export interface ShadowAdapter<K, N, A, S extends ShadowSnapshot<K, N, A>> {
  empty(): S;
  compare(previous: S, source: Map<K, N>, appState: A | undefined): S;
  admits(key: K, node: N): boolean;
  createSnapshot?: SnapshotFactory<K, N, A, S>;
}

// Tokens retain opaque stamps only, never a document or previous snapshot.
type Proof = {
  source: object;
  revision: object;
  previous: object;
};
export type ShadowReport<K> = {
  mode: 'reuse-candidate' | 'transition-candidate' | 'full-scan' | 'discarded';
  reason?: string;
  baselineReused?: boolean;
  changedIds?: K[];
  keys?: K[];
  transition?: SnapshotTransitionSignature<K>;
};

/**
 * Proposes reuse or a stable-omission transition on certified unchanged input.
 * Dirty commits use the
 * existing algorithm. EVERY commit still executes that algorithm as an oracle.
 */
export class OwnedSnapshotShadow<
  K,
  N extends object,
  A,
  S extends ShadowSnapshot<K, N, A>,
> {
  #adapter: ShadowAdapter<K, N, A, S> | undefined;
  #source: Map<K, N>;
  #snapshot: S | undefined;
  #appState: A | undefined;
  #appStateOwned = false;
  #proofs = new WeakMap<object, Proof>();
  #sourceIdentity = {};
  #snapshotIdentity = {};
  #revision = {};
  #committedRevision: object | undefined;
  #taint: string | undefined;
  #disposed = false;
  #comparing = false;

  constructor(adapter: ShadowAdapter<K, N, A, S>, entries: Map<K, N>) {
    this.#adapter = adapter;
    this.#source = this.own(entries);
    this.#snapshot = adapter.empty();
  }
  private own(entries: Map<K, N>) {
    // Validate the container before iterating: a subclass/own iterator must not
    // validate different records from the Map slots structuredClone copies.
    if (!isPlainMap(entries)) {
      this.#taint ??= 'unsupported-container';
      return entries;
    }
    if (
      ![...entries].every(
        ([key, node]) => isPlainData(node) && this.#adapter!.admits(key, node),
      )
    ) {
      this.#taint ??= 'unsupported-source';
      return new Map(entries);
    }
    const owned = structuredClone(entries);
    for (const node of owned.values()) protect(node);
    return owned;
  }
  private alive() {
    if (this.#disposed) throw new Error('Retired snapshot shadow');
  }
  set(key: K, node: N) {
    this.alive();
    this.#source.set(key, this.own(new Map([[key, node]])).get(key)!);
    this.#revision = {};
  }
  setOwnedAppState(state: A) {
    this.alive();
    if (isPlainData(state)) {
      this.#appState = structuredClone(state);
      protect(this.#appState);
      this.#appStateOwned = true;
    } else {
      this.#taint ??= 'unsupported-app-state';
      this.#appState = state;
      this.#appStateOwned = false;
    }
    this.#revision = {};
  }
  delete(key: K) {
    this.alive();
    this.#source.delete(key);
    this.#revision = {};
  }
  replace(entries: Map<K, N>) {
    this.alive();
    this.#source = this.own(entries);
    this.#sourceIdentity = {};
    this.#revision = {};
  }
  invalidate(reason: string) {
    this.alive();
    this.#taint ??= reason;
    this.#revision = {};
  }
  escapeSource() {
    this.invalidate('mutable-source');
    // Switch to a mutable legacy view. Its aliases stay untrusted across commits.
    for (const [key, node] of this.#source) {
      if (
        !types.isProxy(node) &&
        Object.isFrozen(node) &&
        Object.getPrototypeOf(node) === null
      )
        this.#source.set(key, structuredClone(node));
    }
    return this.#source;
  }
  escapeSnapshot() {
    this.invalidate('mutable-snapshot');
    return this.#snapshot!;
  }
  prepare(): object {
    this.alive();
    const token = Object.freeze(Object.create(null));
    this.#proofs.set(token, {
      source: this.#sourceIdentity,
      revision: this.#revision,
      previous: this.#snapshotIdentity,
    });
    return token;
  }
  commit(token?: object, appState?: A): ShadowReport<K> {
    if (this.#disposed) return { mode: 'discarded', reason: 'retired' };
    token ??= this.prepare();
    if (this.#comparing) {
      this.invalidate('reentrant-commit');
      throw new Error('Reentrant snapshot shadow commit');
    }
    if (appState !== undefined) {
      this.#taint ??= 'app-state';
      // A legacy input becomes the baseline's current state. Later undefined
      // arguments must keep it, not restore an older privately owned input.
      this.#appState = undefined;
      this.#appStateOwned = false;
    }
    const proof = this.#proofs.get(token);
    this.#proofs.delete(token);
    const previous = this.#snapshot!,
      source = this.#source,
      revision = this.#revision;
    let reason =
      this.#taint ??
      (!proof
        ? 'untrusted-token'
        : proof.source !== this.#sourceIdentity ||
          proof.revision !== revision ||
          proof.previous !== this.#snapshotIdentity
        ? 'stale-token'
        : this.#committedRevision !== revision
        ? 'uncommitted-writes'
        : undefined);
    this.#comparing = true;
    const adapter = this.#adapter!;
    let candidate: SnapshotCandidate<S> | undefined;
    let candidateError: unknown;
    let candidateFailed = false;
    let actual: S;
    try {
      // Stored arrays have null prototypes. Give the trusted adapter a fresh
      // private copy so normal backend iteration/projection still works.
      const state =
        appState !== undefined
          ? appState
          : this.#appStateOwned
          ? structuredClone(this.#appState)
          : this.#appState;
      if (reason === undefined) {
        try {
          candidate = unchangedSnapshotCandidate(
            previous,
            source,
            adapter.createSnapshot,
          );
          if (!candidate) reason = 'incomplete-membership';
        } catch (error) {
          candidateError = error;
          candidateFailed = true;
        }
      }
      // Even a failed/retired candidate still runs the captured original oracle.
      actual = adapter.compare(previous, source, state);
    } catch (error) {
      if (
        this.#disposed ||
        revision !== this.#revision ||
        source !== this.#source
      )
        return {
          mode: 'discarded',
          reason: this.#disposed ? 'retired' : 'superseded',
        };
      this.#taint ??= 'baseline-error';
      throw error;
    } finally {
      this.#comparing = false;
    }
    if (
      this.#disposed ||
      revision !== this.#revision ||
      source !== this.#source
    )
      return {
        mode: 'discarded',
        reason: this.#disposed ? 'retired' : 'superseded',
      };
    this.#snapshot = actual;
    this.#snapshotIdentity = {};
    this.#committedRevision = revision;
    if (candidateFailed) {
      this.#taint ??= 'candidate-error';
      throw candidateError;
    }
    if (
      candidate &&
      !compareSnapshotTransition(previous, candidate.snapshot, actual).equal
    ) {
      // Adopt only the oracle result, including when the candidate was wrong.
      this.#taint = 'shadow-divergence';
      throw new Error(
        candidate.kind === 'reuse'
          ? 'Unchanged reuse diverged from the full snapshot baseline'
          : 'Snapshot transition diverged from the full snapshot baseline',
      );
    }
    return {
      mode:
        reason !== undefined
          ? 'full-scan'
          : candidate?.kind === 'stable-omission'
          ? 'transition-candidate'
          : 'reuse-candidate',
      reason,
      baselineReused: actual === previous,
      changedIds: [...actual.elements]
        .filter(([key, node]) => previous.elements.get(key) !== node)
        .map(([key]) => key),
      keys: [...actual.elements.keys()],
      ...(adapter.createSnapshot
        ? { transition: snapshotTransitionSignature(previous, actual) }
        : {}),
    };
  }
  inspect() {
    this.alive();
    return structuredClone({
      elements: this.#snapshot!.elements,
      appState: this.#snapshot!.appState,
      meta: this.#snapshot!.meta,
    });
  }
  dispose() {
    this.#disposed = true;
    this.#source = new Map();
    this.#sourceIdentity = {};
    this.#snapshotIdentity = {};
    this.#snapshot = undefined;
    this.#appState = undefined;
    this.#appStateOwned = false;
    this.#adapter = undefined;
    this.#proofs = new WeakMap();
  }
  retainedAppState() {
    return this.#appState !== undefined;
  }
  retainedRecords() {
    return this.#source.size + (this.#snapshot?.elements.size ?? 0);
  }
}

# Snapshot change tracking: ownership before incremental comparison

## Decision and scope

Keep the existing complete comparison for mutable inputs. Prototype a privately
owned producer before considering an incremental runtime path. This document and
the accompanying regression tests change no Core/ECS runtime behavior, document
format, dependency, default, or performance claim.

[#778](https://github.com/xiaoiver/infinite-canvas-tutorial/pull/778) captured the
actual 4801-record Workflow inputs: 49 records have finite versions/nonces, zero
previous/incoming record roots share identity, and an unchanged comparison makes
72162 comparator calls and 33606 key enumerations. The separate browser CPU
sample places substantial work inside element snapshot processing. These are
reasons to investigate the scan, not proof that identity or versions can replace
it. See [inputs, timing boundaries and raw evidence](./snapshot-values.md).

The next implementation experiment should establish the ownership boundary and
compare its result against the existing algorithm. It should not first optimize
another traversal loop or enable a shortcut on the public mutable API.

## Existing contracts and escape points

| Boundary                                                          | Current behavior                                                | Requirement for a future producer                                                        |
| ----------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| ECS `DefaultStateManagement.getNodes`, `API.getNodes/getNodeById` | Expose live arrays/records, including nested mutable values     | Preserve legacy behavior; those inputs remain on complete comparison                     |
| ECS `notifyChange` and `subscribe`                                | Pass live document references to state management and callbacks | Treat callback exposure as an escape; audit reentrancy and retained references           |
| ECS `exportIcDocument`                                            | Copies record roots but retains nested references               | Do not treat an export as a deeply detached view or an ownership certificate             |
| ECS `record`                                                      | Builds a new Map of live nodes and commits it                   | A new Map does not prove that its records are immutable                                  |
| ECS `Store.snapshot` / both `Snapshot.elements`                   | Expose mutable Maps/values to direct helper callers             | Protect both comparison sides; source-only tracking cannot certify the previous snapshot |
| Internal drawing/selection/export systems                         | Also call public getters                                        | Migrate controlled internal access explicitly; do not infer trust from a caller stack    |

Relevant sources: [ECS API](../packages/ecs/src/API.ts),
[IC export](../packages/ecs/src/format/ic-document-core.ts),
[ECS Store](../packages/ecs/src/history/Store.ts),
[ECS Snapshot](../packages/ecs/src/history/Snapshot.ts),
[Core Snapshot](../packages/core/src/history/store.ts), and the callers under
[ECS systems](../packages/ecs/src/systems).

A reference exposed once can be mutated after multiple commits. Clearing an
"escaped" flag at the next commit would be incorrect. An escaped epoch remains
ineligible until a new owned epoch deeply detaches every retained alias. A safe
implementation can fall back permanently for that epoch. If ordinary internal
reads immediately trigger fallback, there is no useful fast path yet; measure
coverage rather than weakening the escape rule.

The ECS API's private store is a possible integration point, not an established
ownership guarantee. Its notifications, exports, custom StateManagement,
import/replacement, history and queued edits still need an alias audit. Standalone
Snapshot helpers retain their complete comparison for arbitrary callers.

## What a trustworthy proof would bind

A private producer would own an immutable document representation and issue an
unforgeable internal proof, such as a closure/WeakMap association. Serialized
versions, timestamps, hashes, public object identity and caller-provided changed
ID sets are not proofs.

A proof must bind all of the following:

-   Exact source identity, document epoch and a private monotonically tracked revision.
-   Exact previous snapshot identity and its protected revision, not merely the incoming source revision.
-   Complete membership/order and all edits, including nested writes, additions,
    omissions, deletion/resurrection and tombstone transitions.
-   The backend's own eligibility, clone ownership and metadata semantics.

Imports must detach caller aliases. Every admitted mutation must pass through the
producer; copy on write can retain untouched immutable records. Public mutable
views require fallback or explicitly detached copies at a separately agreed API
boundary. No public API name or data structure is committed by this design.

Deep freeze alone is insufficient. The admitted representation must be narrow,
owned and data-only: accessors, custom prototypes, inherited metadata, Date,
Map/Set and typed arrays need explicit treatment. Freezing an ordinary record
does not freeze Object.prototype. Preserve existing validation and error behavior
by falling back where ownership or semantic equivalence is unproven; do not
silently canonicalize or discard unsupported values.

Even an owned frozen value need not compare equal to its previous clone. ECS's
comparator uses `===`, so a nested NaN is non-reflexive and causes a new snapshot
on repeated unchanged input. Core's NaN nonce becomes null under JSON cloning and
also keeps signaling changes. Reject such values from incremental eligibility or
continue baseline comparison for their records. Do not replace the existing
comparator with Object.is as part of this optimization.

## Keep Core and ECS semantics separate

| Concern            | Core history helper                                   | ECS history helper                                                  |
| ------------------ | ----------------------------------------------------- | ------------------------------------------------------------------- |
| Keys               | Numeric Map keys; record uid may differ               | String Map keys; record id may differ                               |
| Change eligibility | uid/nonce detection followed by nonce-based cloning   | Deep document-value comparison, including unversioned nested writes |
| Cloning            | JSON cloning                                          | structuredClone                                                     |
| State              | Existing shallow app-state comparison and ownership   | Observed app state with owned nested values                         |
| Omissions/order    | Preserve current tombstones, order and change signals | Preserve current tombstones, order and change signals               |

Use backend-specific adapters and differential controls. Do not make Core detect
all unversioned content edits merely to match ECS, or make ECS depend on public
nonces. Core Canvas does not currently call this history Snapshot helper; passing
the Core helper tests would not establish a Core Canvas performance improvement.

## Commit and lifecycle rules for the prototype

A candidate proof is usable only against the exact expected previous store
snapshot. Queued/nested edits, missed revisions, remote replacement, undo/redo,
callback reentrancy and app-state-only boundaries must either be modeled fully or
invalidate the proof and run the current comparison. Do not skip pending element
changes just because a known operation changed only app state.

Thrown callbacks do not currently guarantee rollback. A partially mutated source
cannot retain a "clean" proof. Cancellation, destruction and document replacement
invalidate pending tokens. Retired work is discarded through the existing
lifecycle contract; fallback must never commit an obsolete source and resurrect
old document state. A new document uses a new epoch. Camera state, visibility,
Culled and rendering LOD do not serve as document revisions.

Keep history/collaboration deltas and exported documents unchanged. Tracking
metadata stays private and must not leak through serialization. Release tokens,
retired epochs and observer references when their owner is disposed.

## Stages and acceptance gates

1. **Current PR: lock down the legacy boundary.** Add executable controls for
   external mutations at a no-op commit, an untracked node edited alongside a known
   node, references retained across commits, mutable previous snapshots, and
   repeated NaN inputs. No runtime fast path is introduced.
2. **Next PR: isolated owned-producer prototype.** Implement private ownership and
   invalidation, with Core/ECS adapters and differential tests. In shadow mode,
   still run the complete baseline and compare content, metadata, membership,
   order, clone/reuse ownership and errors on every transition. Shadow mode has no
   performance claim and remains outside normal UI behavior.
3. **Then qualify one controlled integration.** Audit/migrate its internal reads and
   writes, leaving legacy mutable inputs on fallback. Check imports, exports,
   queued edits, cancellation, exceptions, reentrancy, undo/redo, remote commits,
   canvas isolation and disposal. Record how often a real Workflow commit is
   actually eligible, with explicit fallback reasons.
4. **Enable only after evidence.** Repeat the qualified 2400-node Workflow controls
   and relevant shared Core/ECS scenarios. Separate no-op commit cost, completed
   native drag, continuous navigation and native/GPU/resource counters. Report CPU
   p50/p95, heap/resource retention and eligibility alongside correctness. Do not
   infer interaction smoothness from fewer comparisons or allocations. Stop or
   withdraw the fast path if the ownership costs erase a reproducible benefit.

Differential acceptance also includes equal-size ID replacement, reordered keys,
missing/stable tombstones, changed source and previous snapshots, nested edits
without a nonce bump, long-lived aliases, non-JSON values, getter/error ordering
and app-state-only commits. Existing history, collaboration, export and browser
lifecycle suites remain required when a runtime integration is added.

## Executable controls in this PR

[Core snapshot tests](../__tests__/unit/core-history-snapshot.spec.ts) cover a
modified previous snapshot and repeated NaN nonce inputs, preserving JSON clone
behavior. [ECS snapshot tests](../__tests__/ecs/history-delta.spec.ts) cover a
modified previous nested value and repeated nested NaN inputs, preserving
structured cloning and deep comparison.

[Real ECS document tests](../__tests__/ecs/history-document.spec.ts) cover an
external nested edit recorded by a no-op callback, an unknown edit included with
a known edit to another node, and an alias retained through unrelated/no-op
commits. They verify undo/redo and canvas isolation; the first also checks IC
exported content. They do not assert that mutating a raw alias immediately updates
ECS rendering components: that is not a guarantee established by the recorder.

These controls pass against the existing complete comparison. They constrain a
future optimization rather than demonstrating a new optimization today.

The [isolated owned-producer experiment](./owned-snapshot-prototype.md) implements
the first unchanged-document shadow control. It keeps every full comparison and
does not integrate with a runtime producer or qualify a speedup.

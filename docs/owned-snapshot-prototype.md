# Owned snapshot shadow prototype

## Scope and decision

This implements the isolated experiment from the
[change-tracking plan](./snapshot-change-tracking-plan.md) after
[#779](https://github.com/xiaoiver/infinite-canvas-tutorial/pull/779).
The producer and trusted internal adapters live exclusively under `__tests__`; no runtime package,
Workflow entry point, document API, history/collaboration format, dependency or
production default changes.

The candidate is deliberately limited to **an unchanged owned document**. Dirty
commits run the current snapshot algorithm. Every commit, including a proposed
reuse, still runs that algorithm as an oracle. A reuse candidate must return the
exact same previous snapshot as the oracle, which also proves identical Map,
record, app-state, order and metadata ownership for that transition. Divergence
adopts the oracle result, permanently invalidates the candidate and throws a
specific diagnostic error. There is no timing result or claimed speedup.

## Ownership and proof

[The Node-only producer](../__tests__/helpers/owned-snapshot-shadow.ts) admits a
narrow finite plain-data graph, detaches imports/set inputs, removes inherited
lookup paths on its owned objects/arrays and recursively freezes them. Map
storage and the actual snapshot remain private. Inspections return detached
copies. Backend adapters additionally require own matching IDs; Core requires an
own finite nonce. ECS retains deep-value eligibility and structured cloning;
Core retains nonce eligibility and JSON cloning, including ignoring an
unversioned nested edit.

Admission rejects accessors without invoking them. Node's built-in `isProxy`
rejects proxies before their traps. Non-finite numbers, cycles, symbol keys,
non-enumerable data and custom prototypes/Date/Map/typed arrays are not admitted.
Custom/proxy Map containers and overridden iterators also use the original
container on fallback; admission must not inspect one iterator while cloning
different internal slots. Unsupported records stay on the full baseline without
being canonicalized; its
return values and exceptions remain observable. This admission mechanism is a
Node experiment, not a browser-ready ownership implementation.

Opaque one-use tokens are registered in an owner-private WeakMap. They bind the
source identity/revision, previous snapshot/commit identity. Revision stamps are fresh opaque objects,
so correctness does not depend on a numeric counter avoiding overflow. The
registered values retain only opaque stamps, not old document graphs. A token
from another owner, a forged token, a token predating a write/commit or a consumed
token uses full comparison. Both sides must remain protected. The original exact-reuse candidate requires
complete snapshot/source membership: an omitted tombstone can intentionally cause
a new Map and change signal even on repeated input. The optional
[full transition extension](full-snapshot-transition-shadow.md) independently
constructs that fresh transition for stable omissions; adapters without its
trusted factory retain the original incomplete-membership fallback.

Exposing a mutable source or previous snapshot permanently taints that owner.
Later unrelated or no-op commits cannot restore trust. New writes also detach
their input aliases. The legacy app-state argument permanently selects fallback. The subsequent
[private app-state shadow](owned-app-state-shadow.md) adds an explicit owned input
path and optional real API value checks, while retaining all full comparisons. A fresh owner can detach an old escaped source;
it never accepts the old owner's tokens.

Retirement clears internal source/snapshot/adapter references and proof records.
An outstanding token cannot retain a document through its proof. Retirement does
not clear a Map already owned by an external caller. A comparison that retires its
owner or is superseded during a callback is discarded; it never restores a stale
snapshot. Reentrant commits invalidate and reject the inner operation; the outer superseded
comparison is discarded, including late errors. Explicit undo/redo, remote,
cancel and exception invalidations keep full comparison selected.

## Validation and limits

[Shared controls](../__tests__/helpers/owned-snapshot-contract.ts) execute against
[Core](../__tests__/unit/core-owned-snapshot.spec.ts) and
[ECS](../__tests__/ecs/owned-snapshot.spec.ts) actual snapshot implementations.
They cover ownership, backend eligibility, metadata preservation, token scope and
replay, retained aliases, the previous-snapshot boundary, empty initialization,
equal-size ID replacement/order/tombstones, app state, NaN and unsupported inputs,
getter exceptions, reentrancy, stale completion, disposal and a deliberately
incorrect candidate to prove that the oracle rejects divergence.

The lifecycle checks are synchronous unit controls on this producer, not a claim
that real API queues, collaboration, undo/redo or browser retirement have been
integrated. Internal record-slot checks after disposal are not a heap/native
resource benchmark. The baseline still scans every input, and admission/ownership
costs have not been measured. Dirty-ID incremental snapshots are not implemented.
No performance comparison or browser/GPU/resource result is inferred from these
small deterministic fixtures; they do not establish real Workflow eligibility.

The next gate is to audit one controlled real producer's internal access and
notification/export aliases, then measure eligibility and costs in a separately
qualified integration. Keep public mutable inputs on complete comparison. Core
Canvas still does not call the Core history helper, so these controls do not imply
a Core Canvas performance change. A browser integration must replace the Node-only
proxy admission and repeat history, collaboration, export and lifecycle checks.

The [real Workflow boundary audit](./workflow-snapshot-boundary-audit.md) traces
those call paths and adds real API and serialization controls for Core and ECS.

The [controlled-write journal](owned-write-journal.md) now compares an independent
owned command mirror against real ECS record results, while keeping Core/ECS
eligibility separate and all runtime reports explicitly unqualified. It exposes
retained Store tombstones and generated deletion metadata as further integration
gates; it does not enable a runtime shortcut.

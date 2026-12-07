# Private prepared-record commit entry

The first implementation slice following the
[controlled-source contract](controlled-workflow-source.md) separates public
record preparation from actual Store submission inside
[API.ts](../packages/ecs/src/API.ts). Every existing API.record call now submits
its prepared Map, app state and already-chosen capture policy through the
runtime-private #commitPreparedRecord method. It schedules the same Store action,
runs the same Store.commit and returns the exact current Store Snapshot after
its synchronous capture callbacks, which may themselves record reentrantly.

Public record still selects its previous Snapshot and capture policy before
reading the public source getters. It reads getNodes, builds the same Map, then
reads getAppState before scheduling anything. The explicit
NEVER notification block stays after the private call. Capture notifications
still originate synchronously inside Store.commit and may run before the private
method returns. Their public reads, dispatch and order remain unchanged. The
entry is not callback-free and does not detach or suppress legacy notifications. Getter failures
therefore cannot leave a scheduled action merely by entering this private path.
A getter may also complete a nested record: the Store compares the outer input
against its actual current commit, not a reconstructed or stale previous side.

This adds a private prepared-input entry, not a controlled source constructor.
The Map values and app state still have their existing legacy identity. There
is no new source owner, admission, receipt, public export, mode switch, cloning
pass or comparison bypass. The entry is private at runtime, not an exported
callback that accepts an API or a caller-supplied ownership flag. It adds no
extra Map or document copy to existing recording.

## Behavioral controls

The real two-canvas
[ECS boundary suite](../__tests__/ecs/history-runtime-boundary.spec.ts) checks
preparation reads before full comparison and the two notification policies:
NEVER notifications follow Store.commit, while immediate-capture notifications
run inside it. Both retain their public reads and exact single delivery.
New cases record from a public getter before the outer input is ready, then
verify exact Store receiver/result identity, independent capture policy and real
Rect/undo behavior. A getter that throws after a successful nested NEVER record
must retain that commit and its source changes; the next NEVER edit must remain
non-undoable. Original errors and no-rollback semantics remain observable.

The existing
[Core suite](../__tests__/unit/core-owned-snapshot.spec.ts) adds corresponding
real Shape getter reentry controls. A getter can complete a nested serialization
before the outer view, or complete it and then throw after a partial Shape write.
Completed views stay detached, the error object and live write survive, and a
later normal serialization still works. Core Canvas has no matching API Store
record scheduler; no artificial queue, nonce or private Store entry is added.
Its standalone history and actual Shape boundary remain separate controls.

These checks observe original results; they neither replace a comparator nor
certify ownership. The new behavioral controls also pass with the pre-refactor
implementation. This is a preparation/commit separation, not a bug-fix claim.

## Remaining implementation

The next slice still needs private construction, one authoritative normalized
source, closed primitive commands and the reviewed mutation/read handoffs.
Those components must bind to the actual Store while preserving legacy getter
and custom-manager dispatch. This private method alone cannot qualify its caller
or revoke retained references. The normal Workflow constructor, Core/ECS
rendering defaults, document formats, history, collaboration and exports remain
unchanged. Every original full comparison remains enabled.

The local scene fixture uses real document/history systems with no-op GPU
systems. Native interaction and resource evidence belongs to exact-head browser
CI and later controlled-source qualification. No performance measurement or
2400-node ownership percentage is claimed by this refactor.

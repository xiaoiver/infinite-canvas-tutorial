# Explicit access for mutation and presentation

After the [node-write entry](private-node-write-source.md), mutation,
inherited-presentation and edge-binding helpers now have package-private entries
that accept their actual dependencies instead of requiring the entire API type.
ElementMutationAccess contains the ten existing read, command, selection and
scheduling operations used by mutation. PresentationAccess contains only state,
scene and command reads; EdgeBindingAccess contains only node/entity lookup.
The helper extraction adds no facade allocation itself. Subsequent
[private facet wiring](private-mutation-facets.md) connects the shipped API and
records its per-instance construction costs.

The existing mutateElement, syncInheritedPresentation and
syncEdgeBindingForEntity signatures remain compatibility wrappers. They pass the
same legacy API receiver to the new entries, which run the original bodies in
the original order. Public methods are looked up at each call, so an earlier
read can still replace a later method. The exact updated element is returned;
version, nonce and timestamp generation remains in one place. Deferred work
retains its actual following-frame schedule. Errors preserve already-completed
wire/component writes and the original error object.

The history barrel explicitly retains its previous value/type exports and does
not re-export the access entries or access types. The package export map and
root exports do not change. These structural interfaces and export boundaries
are not runtime ownership proofs: a fabricated context cannot qualify a source.
The legacy wrapper still passes a mutable API. Private construction, canonical
storage, closed writers/readers, callback retirement and actual Store receipts
remain required by the [controlled-source contract](controlled-workflow-source.md).
No controlled caller is installed by this change.

## Real boundary controls

The [ECS suite](../__tests__/ecs/mutation-access.spec.ts) runs the same seven
scene/history scenarios through both entries on two actual canvases. Its narrow
adapters delegate to the real mutable source and are test instrumentation, not
owned producers. The cases check current reader replacement/receiver identity,
one metadata update, original errors before component writes, inherited paint
without source mutation, real icon primitive creation through command facets,
endpoint lookup and removal before failure, recovery, next-frame material work,
undo and canvas isolation. A further check retains the history barrel boundary.
Legacy cases also run against the pre-refactor implementation.

Core uses actual mutable Shapes and has no equivalent API context to migrate.
Its [boundary suite](../__tests__/unit/core-owned-snapshot.spec.ts) adds two real
bitmap-encoding callback scenarios. An encoding handoff can finish a nested view,
write another Shape's paint, then either complete or throw. The nested and earlier
views remain detached, the live bitmap/pattern is never replaced or annotated,
the source write and exact error survive, and a later ordinary read still works.
No synthetic Core commit slot or queue is added.

## Remaining work

The [private facet wiring](private-mutation-facets.md) now connects the shipped
API to these entries. Standalone compatibility wrappers retain their legacy
signatures. The supported Workflow constructor must supply
privately created facets, isolate canonical records at render/asset handoffs,
and retire before unsupported methods or callbacks. Default-system reads and
actual Store commit identity must be bound to that same source. These entries do
not establish any of those properties merely by accepting a narrower type.

All original full comparisons stay enabled. Native interaction, rendering,
collaboration, exports and resource cleanup are checked by exact-head browser and
packed-package CI. This preparation makes no new 2400-node performance claim and
does not enable a new runtime mode.

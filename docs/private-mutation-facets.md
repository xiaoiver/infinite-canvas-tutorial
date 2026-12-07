# Private facets in the actual API write chain

The [explicit mutation helpers](element-mutation-access.md) are now connected to
API.updateNode, API.updateNodes and inherited-presentation refresh. The shipped
API passes per-instance runtime-private forwarding facets to those helpers,
instead of passing itself through the compatibility wrappers. The standalone
wrappers keep their existing signatures and behavior for legacy callers.

Three private fields hold mutation, presentation and node-list access. Mutation
has ten methods, presentation has three, and the node-list writer has four.
Presentation/source reads reuse the same forwarding functions. Construction
adds three small facade objects and twelve forwarding functions per API; compiler
and engine storage costs are not measured here. They are reused across writes.
There is no new per-write facet object, bound-method allocation, rest-argument
array or document copy. Existing copies and default arguments remain unchanged.

Forwarders look up the current public method when called and invoke it on the
original API receiver. They do not bind/capture overridden methods at
construction. Batch node dispatch keeps exactly its original three arguments.
Initialization reads no public source getter. Explicit arguments carry access
through private write methods; there is no ambient privileged-edit flag shared
with reentrant code or another canvas.

## Behavioral controls

The [actual-chain suite](../__tests__/ecs/private-mutation-facets.spec.ts) observes
the original helper calls on real scene/history systems. It verifies stable,
separate mutation/presentation objects per API and reused reader functions. Those
observer references are diagnostic instrumentation, not an admission mechanism
or a proof of source ownership. No new public facet getter is added.

The remaining cases preserve public behavior: lazy construction; a replaced state
reader with the original receiver and one metadata update; nested peer writes
with distinct variables/paint; a completed peer commit before an outer getter
throws; replaced scheduling methods with following-frame work; and queued edit
cancellation with a cleanup view before destruction clears the document. The
existing batch-isolation mock now targets the actual internal helper seam; real
component behavior stays covered by this suite and the existing inheritance and
mutation suites.

Core has no matching API coordinator. Its
[Shape boundary suite](../__tests__/unit/core-owned-snapshot.spec.ts) adds two
independent-root paint-read controls. A read can complete a peer-root view, mutate
that peer and either finish or throw, without replacing either root's source or
changing completed views. The original error and peer write survive. No
artificial Core queue, nonce or commit slot is introduced.

## Scope and qualification

These are privately constructed **legacy forwarding facets**, not a privately
owned document. Their functions still dispatch mutable public APIs, commands and
callbacks. The canonical records remain in the same state manager; aliases are
not revoked. There is no additional source mirror, owner, receipt, revision,
mode switch or comparison bypass. Every original full comparison remains active.

The [controlled-source contract](controlled-workflow-source.md) still requires
private construction of one authoritative normalized source, closed commands,
reviewed data/render handoffs, default-system projections and retirement before
unsupported access. The new private write parameters allow that future source
and its facets to be supplied explicitly. This wiring does not certify it or
enable it in the Workflow page.

Native interactions, exports, collaboration and resource teardown remain
exact-head browser/package CI controls. Facet reuse and canceled callbacks are
not heap-collection evidence. No performance or new 2400-node qualification
result is claimed by this wiring.

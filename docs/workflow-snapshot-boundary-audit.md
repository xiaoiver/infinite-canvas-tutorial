# Workflow snapshot boundary audit

## Decision

The real Workflow producer is not yet qualified for the owned snapshot shortcut.
This audit follows [the isolated Core/ECS shadow experiment](./owned-snapshot-prototype.md)
and adds controls using the existing document API and actual Core serialization.
It changes no runtime source, public API, document format or rendering default and
makes no new performance claim.

Source inspection starts at #780 head
`35d999f77ab7c5088e2a0398ba5a9d20a9ca45af`. The observations below describe the
current implementation, rather than promising that shallow export/clone aliases
must remain public behavior forever. An intentional ownership migration should
update these negative controls together with its compatibility decision.

## Trace the actual Workflow path

[engine.ts](../examples/workflow-canvas/engine.ts) constructs an API with
DefaultStateManagement and DefaultPlugins. Its local `mutate` queues edits with
capture NEVER. Load creates cards/edges in batches of 128; move constructs one
card, its connected edges and an optional selection record. `updateNodes` also
uses the direct ID form of `getEntity` for the runtime batching hint.

The same engine now reads a detached `getNodeIds` array for scalar counts and
uses `getEntity(id)` for sampled connection geometry. These primitive queries
remove unnecessary borrowed records and array scans; they do not establish
source ownership or qualify a Snapshot shortcut. See
[the projection contract](workflow-document-projections.md). The normal [main entry](../examples/workflow-canvas/main.ts)
returns numbers, copied view/position objects and connection samples through
window.workflowDemo. These entry points do not return the document array. A
public getter call at these sites is therefore not by itself proof that a caller
outside the controlled engine retained a document reference.

The [diagnostic entry](../examples/workflow-canvas/benchmark-entry.ts) separately
retains the API and has a `replayDocument` method that returns live nodes. Its
snapshot acquisition invokes real API.edit/record boundaries. Qualification of a
normal UI producer cannot silently include this diagnostic mutable exposure.

Inside [API.record](../packages/ecs/src/API.ts), even an unchanged edit builds its
Map through the public getNodes method. Initialization, updates, deletion,
history restoration and selection systems also call public getters. Marking
**every getter invocation** as a public escape would cause internal operations to
disqualify themselves. Conversely, exempting calls just because a stack looks
internal would not establish ownership. The internal access path must be designed
explicitly, preserving custom StateManagement and existing getter dispatch.

## Concrete ECS boundaries

| Entry                                                        | Current ownership                                                         | Consequence                                                                                          |
| ------------------------------------------------------------ | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| API.getNodes/getNodeById and DefaultStateManagement.getNodes | Borrow live arrays/records                                                | Retained nested writes can appear after unrelated commits                                            |
| notifyChange, subscribe, onchange, onNodesChange             | Deliver live document references                                          | Unsubscribing or clearing a callback does not revoke references already delivered                    |
| API.exportIcDocument / buildIcDocumentFromState              | New record roots; nested fills/styles may alias live nodes                | A new exported root is not a deep ownership certificate                                              |
| API.cloneNodes / cloneSerializedNodes                        | New IDs/parent IDs and record roots; nested values are shallow copies     | This duplication helper is neither an immutable snapshot nor a detached same-ID view                 |
| API.setNodes / existing-node updateNodes                     | Slice the array / copy record roots while nested inputs can remain shared | A submitted update packet does not prove exclusive ownership                                         |
| API.replaceDocument                                          | structuredClone of received records before validation/application         | Receipt detaches caller inputs; later getters/notifications can still expose the resulting live data |
| Store/Snapshot                                               | Private store within API; standalone snapshot Maps/records remain mutable | A future proof must bind/protect both source and previous snapshot                                   |

Relevant implementation details are in [API.ts](../packages/ecs/src/API.ts),
[IC document construction](../packages/ecs/src/format/ic-document-core.ts),
[cloneSerializedNodes](../packages/ecs/src/utils/cloneSerializedNodes.ts),
[Store](../packages/ecs/src/history/Store.ts) and
[selection systems](../packages/ecs/src/systems/Select.ts).

The new [real ECS history controls](../__tests__/ecs/history-document.spec.ts)
retain a nested reference through each of the three notification channels, stop
observation, perform an unrelated/no-op boundary, mutate that old reference, and
verify capture plus undo/redo and canvas isolation. Separate cases cover the
current IC-export, cloneNodes and updateNodes-input aliases, including detached
root fields and clone ID changes. A positive input-replacement control verifies
that the received copy is detached but later public views are still mutable.

These are document/history controls. They do not claim that a raw nested write
immediately synchronizes ECS render components, or that callback removal makes a
producer owned. None of the current shallow copies is used to certify a shortcut.

## Core uses a different live model

[Core Canvas](../packages/core/src/Canvas.ts) exposes its root Shape tree and uses
Shape setters/dirty flags. It does not call the Core history Snapshot helper.
[serializeNode](../packages/core/src/utils/serialize.ts) serializes a real Shape's
uid, attributes, transform and descendants; it does not supply a finite history
nonce. The shadow adapter therefore rejects that output as a nonce-certified
producer. Adding an arbitrary nonce or equating render dirtiness with history
revision would change the eligibility contract without proving completeness.

The new [Core controls](../__tests__/unit/core-owned-snapshot.spec.ts) use real
Circle/Group serialization. They show that a live Shape and a fresh serialization
can change while the standalone history helper retains its existing nonce-based
eligibility. They also verify that Core's existing JSON deepClone owns nested
serialized children/transforms without freezing or changing the live Shapes.
This is not a claim that every serializer style/image object is detached, nor a
Core Canvas performance result.

## Smallest next integration gate

Choose the normal built-in Workflow engine as the first prospective producer,
with an explicit owned mode separate from the current mutable API contract.
Before enabling even unchanged-document reuse:

1. Specify private source and previous-snapshot ownership, a fresh document epoch,
   and controlled internal reads/writes. Do not reinterpret getNodes calls by stack.
2. Keep public getters, legacy callbacks, exports, duplication helpers and custom
   StateManagement on their current behavior or an explicitly agreed detached
   interface. Any actual alias exposure permanently selects fallback for that epoch.
3. Account for nested edits, additions/omissions/tombstones, queued operations,
   exceptions, replacement, history/remote updates and disposal. Camera-only work
   and renderer flags cannot serve as document revisions.
4. Shadow the exact real producer and report observed eligibility and fallback
   reasons before trying to remove a full comparison. Include the diagnostic entry
   as a deliberately ineligible control; do not silently relabel its timings.
5. Measure ownership/admission costs and the full interaction workload. Core needs
   a separate producer tied to its real Shape model; the helper's passing controls
   do not create that integration automatically.

The additional tests certify these observed boundaries only. No browser timing,
heap/native resource count, eligibility percentage or speedup is inferred from
source inspection and small deterministic API tests.

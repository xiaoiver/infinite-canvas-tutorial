# Controlled Workflow source: interface and migration contract

## Decision and status

The [source qualification](workflow-source-qualification.md) in
[#795](https://github.com/xiaoiver/infinite-canvas-tutorial/pull/795) did not
establish an owned runtime producer. The next implementation should use a
**separate package-private construction path with one authoritative normalized
source**, a closed command facade, and private access to the actual Store.
The existing mutable API remains the compatibility path. Source references
and scope are reviewed against master `6291eb62f1e270ff0d562b817b20c0582c7994ac`.

This document specifies that boundary; it does not implement it. The shipped
page, runtime packages, public exports, defaults and full comparisons remain
unchanged. A merged design does not qualify an owner, enable a shortcut or
establish a performance improvement. The
[runtime plan](workflow-owned-runtime-plan.md) remains the acceptance gate.

Do not add an ownership flag to DefaultStateManagement, silently return readonly
values from legacy getters, or wrap a second document mirror and certify its
contents instead of the application's source. Qualification must run the
original comparator and adopt its exact result at every record boundary.

## First candidate and outward interface

Start with the first-party ECS Workflow: its generated image rectangles, simple
solid-stroked paths, selection rectangle and existing appearance settings.
Use the existing first-party graph/card/path factories, IDs, normalization and
128-record load batches. The initial construction path accepts reviewed recipes
and primitive commands. It does not accept arbitrary runtime Graph objects,
SerializedNode packets, caller-provided dirty IDs or API-receiving callbacks.

The following is a proposed interface shape, not a new export or committed name:

```ts
interface ControlledWorkflow {
    replace(count: number): Promise<boolean>;
    positionIntent(id: string, x: number, y: number): void;
    move(id: string, x: number, y: number): Promise<boolean>;
    select(id?: string): Promise<boolean>;
    appearance(mode: 'light' | 'dark'): Promise<boolean>;
    counts(): { nodes: number; edges: number };
    connections(): ConnectionSnapshot[];
    documentSnapshot(): SerializedNode[];
    dispose(): Promise<void>;
}
```

`replace` constructs the supported graph inside the producer. `positionIntent`
updates only private UI intent, not the canonical document or its committed
revision. `move` captures one event's primitive coordinates and uses the existing
write phase; theme refresh reads the latest private intent during its existing
queued phase. `select` derives the visual selection record from private data.
The first-party UI retains its current move coalescing and ordering barriers;
this contract does not introduce a new event scheduling policy.

This is the document part of the engine facade. Existing transient camera,
resize and frame-metric routes retain their ordering and receive no source
writer capability. Any route that can lend or mutate source data, or invoke
unmodelled external code, must use the retirement boundary.

Commands preserve the existing completion boundary: true after application and
recording, false after cancellation/destruction, rejection on failure. Completion
is not a rendered frame or a rollback guarantee. Primitive validation must not
coerce objects or execute accessors. Invalid narrow-facade requests are rejected
before queueing; they do not become eligible through normalization. Existing
object-valued API calls continue to use their unchanged legacy entry points.

Counts are fresh scalar results, connections contain detached coordinate data,
and documentSnapshot is an explicit complete mutable copy with unchanged IDs,
order and metadata. These methods never return the API, App/World, Entity,
canonical records, Maps, Store Snapshot, history entries or proof tokens.
Controlled observations read the private source directly through the private
reader. Existing detached API helpers still dispatch public getters and do not
grant private access. UI hit-testing can retain a detached logical graph; that
view is not the source.

Arbitrary JSON import is a later admission contract: parse primitive text inside
the producer without a caller reviver, validate the complete supported schema,
and retain the original request for any legacy import path. It must not quietly
turn unsupported existing runtime values into an eligible sanitized document.
No browser proxy detector or Node-only admission helper is proposed here.

## Storage, normalization and authority

```mermaid
flowchart LR
  UI[Primitive UI commands] --> W[Private command writer]
  W --> S[One normalized source]
  S --> R[Private record path: full comparison]
  R --> P[Actual Store commit]
  S --> D[Detached render data and observations]
  L[Legacy API entry] --> T[Retire epoch before dispatch]
  T --> B[Original mutable baseline]
```

There is one active serialized source. In controlled construction, a closure or
runtime-private field owns its live records, membership/order and observed
state. It replaces the document storage role of DefaultStateManagement for that
construction; it is not an additional Map synchronized beside the legacy source.
Render components and UI views are derived consumers, never ownership evidence.

The owner and private reader/writer capabilities must not be reachable through
TypeScript-only private fields, Canvas components, the public CapabilityRegistry,
window diagnostics, serialized flags or an exported get-owner helper. Creating a
similarly named object, obtaining an API reference, or entering an edit callback
cannot manufacture authority for an existing source.

Use a dedicated private record entry for controlled commands. Public record and
public mutation methods keep the legacy dispatch path. Internal normalization
must receive an explicit private access object; do not use an ambient
inside-controlled-edit flag that also grants authority to reentrant user code.
Extract only the reviewed shared mutation core needed for this workload, keeping
legacy public method/getter overrides and custom-manager dispatch intact.

That core must preserve existing mutation order and exact normalized values.
It reports actual writes, additions, removals, descendants, selection effects,
observed-state effects and order changes to its private caller. The declaration
comes from authoritative mutations, not an IDs list supplied by the UI or a
post-hoc full scan used to discover what should have been declared.

Generate versions, nonces and timestamps exactly once through the existing
operation. During initial qualification, keep deletion/tombstone generation in
the original full path, consume its exact committed result and report deletion
as requiring the full comparator. Do not run a second deletion to produce a
candidate's metadata. Stable omissions retain their original fresh Map/Snapshot
signal, cached metadata and order even when record values are identical.

Canonical nested values must not be lent to ECS components or asset callbacks.
Copy the required render data at the reviewed handoff, or build component data
from primitive projections. Do not freeze legacy records or Snapshot objects to
repair an escape. All copy, normalization and render-handoff costs belong to
qualification measurements.

## Internal readers and default systems

The current [Canvas component](../packages/ecs/src/components/Canvas.ts) stores
an API, and [DefaultPlugins](../packages/ecs/src/index.ts) installs more than the
command adapter. Merely hiding an API in the engine closure is insufficient.
A raw API reference is not itself a source view; its public operations must retire
the controlled epoch before they can lend state or apply an unmodelled mutation.
No owned source may be stored behind the existing TypeScript-private
stateManagement property where an untyped caller can retrieve it.

Review every first-entry route of the retained default systems. Give reviewed
readers narrow primitive/detached projections, such as filter, camera settings,
selection IDs and the required render styles. Public getNodes/getAppState remain
legacy operations; their overrides are not an exception that grants private
access. A global full-document copy on every frame is not the planned reader.

Keep the current plugin set initially. Do not remove Pen/Animation/Event plugins
just to make ownership counters positive, and do not claim that an unused tool
cannot execute a state read. Migrate bounded reader/writer facets explicitly;
an unreviewed route keeps the candidate on fallback. If this requires a broad
API/plugin rewrite, split the prerequisite and retain the baseline rather than
claiming a partially closed producer.

Custom managers/plugins, raw entity/command access, complex styles, unmodelled
system writes and mutable diagnostics are outside initial admission. The
controlled factory must reject unsupported construction or use the original
baseline. It must not claim it can detect arbitrary ECS writes after handing out
an App/World/Entity capability. Selection, hit-testing, bounds, snapping, exports,
LOD overrides and resource ownership retain their current rendering contracts.

## Bind the actual previous commit

The existing [Store](../packages/ecs/src/history/Store.ts) is authoritative.
The controlled private record entry passes the actual source and observed-state
projection to its original full comparison, then adopts the returned Snapshot.
Do not replace that result with a value-equal mirror or reconstructed Snapshot.

A private, single-use receipt binds the owner, document epoch, source revision,
observed-state revision, exact previous Store commit identity and command
completion generation. A public versionNonce, timestamp, hash, camera revision
or successful Promise is not that receipt. Consume it only against the same
current private slots; stale receipts cannot reinstall an earlier commit.

Observed ECS state remains filter, selection and variables, as defined by
[ObservedAppState](../packages/ecs/src/history/ObservedAppState.ts). Element-Map
identity cannot authorize whole-Snapshot reuse after a state change. Camera and
UI-intent revisions remain separate from committed document/state revisions.

Keep source, previous Snapshot and inverse history payloads private through
comparison, delta construction, notification and restoration. Existing history
restoration detachment remains required for both node graphs and variables.
A source-only certificate is insufficient if a previous-side alias escapes.
Readonly types and Object.freeze(Map) do not protect Map slots; exclusive
private access must protect the actual previous side.
The qualification implementation has no branch that skips the comparator and
makes no runtime reuse proposal; sparse-dirty proposals belong to a later change.

## Retirement, callbacks and queues

An epoch is either qualifying, retired to baseline, or disposed. Retirement is
terminal for that epoch. A new owned epoch requires fresh construction/admission,
not clearing an escape flag after a listener is removed.

| Event                                               | Required sequence                                                                                                                                                 |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Legacy getter, callback, edit or mutable diagnostic | Retire all receipts before invoking external code or lending mutable data; use original dispatch and argument values.                                             |
| Fallback storage materialization                    | Copy current normalized live records and state to the mutable baseline, keep the exact Store commit/history, and do not replay ECS writes or regenerate metadata. |
| Unknown mutation or declaration mismatch            | Preserve the actual baseline result/error and permanently retire; reconciliation must not restore authority.                                                      |
| Partial mutation followed by error                  | Retire before outward error handling; preserve the existing partial state, original error and no-rollback semantics.                                              |
| Reentrant notification or superseding operation     | Consume only the current completion generation; retain newer commits and queue policy.                                                                            |
| Canceled queued work                                | Do not call its factory, mutate the source or resurrect a receipt.                                                                                                |
| Undo/redo, remote replacement or import             | Retire before the existing operation in the first implementation; preserve all original history/transport behavior.                                               |
| Disposal                                            | Retire before teardown, cancel pending work, release owner/receipt/observer references and use existing resource cleanup once.                                    |

Materialization is a trusted internal install before external dispatch, not an
extra invocation of user-defined getters/setters. It reuses the same canvas,
API and Store. If allocation/install fails, retain the current data privately
without authority; do not lose it, replay writes or declare fallback ready.

Fallback must be implemented at an interception point that precedes user code,
not inferred afterwards from a stack, caller name, API subclass or changed value.
Do not execute an unsupported operation once under control and then replay it
on fallback. If a safe preceding interception point does not exist, that route
cannot be admitted. Materialization failures remain retired; no receipt survives.

Controlled observations may notify with detached data. Their listener receives
no private writer capability. Legacy listeners retain their existing mutable
contract only after retirement. Removing a listener cannot revoke a reference
already delivered. Neither callbacks nor exports can reset ownership.

## UI and export timing that must survive migration

The current [input loop](../examples/workflow-canvas/main.ts) changes a UI node
before its queued move finishes. The controlled bridge must submit those latest
positions as primitive private intents before queued appearance refreshes read
them. Event-specific moves keep their copied coordinates, while refreshes read
latest intent at execution. Do not capture palette positions earlier or change
the current move loop's coalescing/order to hide a mismatch.

Test rapid pointer input while a prior move is pending, appearance changes
between batches, selection changes, replacement and destruction. Intent may
advance without a document commit; only actual normalized writes advance the
source revision. Old completions cannot overwrite the newer intent register.
Failure to preserve the baseline interleavings blocks admission.

The example's logical JSON download keeps its existing format, settings, camera
and latest UI positions. It is distinct from an explicit applied-document view.
Library raster/vector exports keep full precision, existing pending-operation
semantics and force-full rendering rules. No cached owned Snapshot becomes an
export substitute or a subtree bitmap cache.

## Core and ECS contracts

| Concern         | ECS candidate                                                                                                   | Core requirement                                                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Actual source   | Private normalized records and observed state replace the source role of the mutable manager for the candidate. | A future controller must own the actual Shape root and mutation capabilities; a detached serialization is not source ownership.        |
| Writes          | Reviewed private normalized mutation core and exact affected records.                                           | Actual Shape setters/tree operations, numeric uids and derived transform effects; no artificial ECS edit queue.                        |
| Previous commit | Bind the actual private Store Snapshot.                                                                         | Canvas does not use the standalone history Snapshot helper; do not invent a runtime commit slot or nonces merely to fit this protocol. |
| Outward views   | Primitive projections and explicit detached copies.                                                             | Preserve actual getter dispatch and serializeNodeSnapshot on the mutable path.                                                         |
| Escape          | Retire before legacy API/entity/callback access.                                                                | A later controlled Shape path must retire before handing out mutable Shapes/root/plugin capabilities.                                  |
| Acceptance      | Full transition/history/state/collaboration controls plus native interaction and cleanup.                       | Existing real Shape/bitmap/history controls plus matched native rendering/export/lifecycle checks; report the backend separately.      |

The initial Store migration is ECS-specific. Core remains an explicitly
unqualified source, not a relabelled ECS owner or a claimed beneficiary. A Core
runtime shortcut needs its own actual-source contract and evidence. Rendering
changes accompanying either migration still require both backend paths and the
same qualified workload. Preserve the actual
[Core boundary controls](../__tests__/unit/core-owned-snapshot.spec.ts) and
[ECS controls](../__tests__/ecs/workflow-source-boundary.spec.ts).

## Implementation slices and go/no-go

1. Implement private construction, the single active source slot, closed commands
   and actual Store access in a qualification-only path. Keep the mutable path
   and every original comparison. Validate retained aliases, exact commit reuse,
   state-only edits, tombstones, failures, reentrancy and two-canvas isolation.
2. Migrate the bounded default-system/UI handoffs. Prove that a frame without a
   command cannot acquire a mutable source alias, and that unsupported routes
   retire before dispatch. Keep the shipped page on its existing constructor.
3. Use the same first-party page/input pipeline with the controlled constructor
   explicitly recorded for qualification. The mutable diagnostic entry remains
   baseline. Observe only detached/scalar metrics; a test observer is not an
   admission capability. Run completed drags, continuous zoom/pan, selection,
   replacement, appearance, export, transport/history fallback and disposal.
4. Collect serial exact-commit ordinary and separately probed 2400-card /
   2400-edge captures with matched lockfiles, browser versions and workloads.
   Include admission, per-write copies, normalization, render handoff, full
   comparison, notifications/history and fallback materialization costs.
5. Decide whether the measured source remains worth pursuing. A sparse-dirty
   proposal and any removal of a full comparison need a separate reviewed change
   after this qualification; the unchanged-only replay is not a drag speedup.

Record all boundaries, owned-qualified boundaries and proposed-shortcut
boundaries separately; the first implementation has zero proposed shortcuts by
construction. Report dirty and unchanged commits and all fallback reasons.
Record actual visible cards/edges, complete engine elapsed p50/p95, completed
input latency, full sample counts, drawcalls/indices/uploads/allocated buffer
bytes and actual teardown observations. Counter retirement alone is not heap
collection evidence. Keep CPU profiling, GPU time and presentation latency
separate from engine elapsed time.

Stop if private access cannot be bounded, transitions differ, fallback dominates
useful operations, or ownership/copy costs erase repeatable benefit. Preserve
failed captures and the baseline. User-observed smooth interaction at 2400 nodes
is valuable context; it does not replace matched measurements for a new mode.

## Prepared-input entry implementation

The [private prepared-record entry](private-prepared-record.md) now separates
legacy public preparation and explicit NEVER notification from the actual API
Store commit. Synchronous capture notifications inside Store.commit remain
unchanged; this is not a callback-free entry.
Private construction, authoritative storage, closed commands and ownership
qualification remain subsequent work; the shipped constructor still uses the
original full-comparison path.

The [explicit node-write source entry](private-node-write-source.md) is the next
prerequisite. Single and batch writes now take explicit node-list access inside
runtime-private methods while preserving legacy dispatch. Lower-level mutation
and presentation helpers still receive the legacy API; private construction and
closed handoffs remain necessary before source qualification.

The [mutation/presentation access entries](element-mutation-access.md) extend
that prerequisite through mutation, inherited presentation and edge binding.
They retain compatibility wrappers and full comparison; a narrow structural type
does not qualify the legacy producer or install a privately owned source.

The [private forwarding-facet wiring](private-mutation-facets.md) now connects
those helper entries to the actual API write chain. These are per-instance
legacy dispatch objects, not owned document storage. The controlled constructor,
closed data handoffs and reader migration remain required before qualification.

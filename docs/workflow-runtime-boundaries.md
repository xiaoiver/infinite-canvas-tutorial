# Record preparation and Workflow runtime boundary controls

The first boundary check from the
[controlled runtime plan](workflow-owned-runtime-plan.md) exposed a real ECS
history error. API.record scheduled capture **before** reading public node and
app-state getters. If either getter threw, Store.commit never ran and its finally
cleanup could not clear the scheduled IMMEDIATELY action. The next NEVER edit
then entered undo history incorrectly.

The fix prepares the input Map and app state before scheduling capture. It keeps
getter order and the original thrown error, then performs the existing Store
commit with prepared inputs. Full comparison, history deltas, notifications and
normal successful capture behavior remain in place. Failures inside Store.commit
retain its existing finally cleanup. No rollback guarantee is added.

Both failing-getter cases were reproduced before the fix: the following NEVER
edit reported canUndo:true. The other four ECS boundary controls already passed.
The corrected controls require no undo entry for that edit, undo to leave its
value intact, and a subsequent ordinary edit/undo to work normally. They also
check the actual Rect width and independent peer history.

This adds no owned runtime producer, new tracking metadata or full-scan bypass.
It does not qualify a dirty-ID shortcut. Core has no matching API record/capture
scheduler: its Canvas uses the Shape model, while its history helper has separate
Snapshot semantics. Core's real getter/error and serialization controls are run
alongside this ECS fix; no artificial Core scheduler is introduced.

## Reviewed first-entry routes

The normal [Workflow engine](../examples/workflow-canvas/engine.ts) keeps its API
in a closure. Its public observations are scalar/copied values. This reduces
exposure, but does not establish that all internal reads and writes are owned.
The following inventory describes the engine's direct routes and their relevant
API continuations, not an exhaustive inventory of every default plugin.

| Route                            | Actual continuation                                                                              | Ownership consequence                                                                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Bootstrap                        | DefaultStateManagement, API.createCanvas/createCamera/setAppState                                | The ECS Canvas component stores the API for default systems; closure scope alone is not an exclusive-access certificate.                |
| Load and theme batches           | engine updateNodes → API.updateNodes → updateNode/serialization → setNodes                       | Fresh card/path packets originate in the engine, but API reads the live array and copies record roots while retaining nested values.    |
| Pointer move                     | engine move builds the card, attached edges and selection packet → queued API.edit → updateNodes | Command IDs are available before mutation; that does not prove no other write occurs before or after comparison.                        |
| Selection                        | engine select → API.edit → selection-node update                                                 | The selected border is a real document record. Its membership/visibility changes belong in the journal.                                 |
| Record                           | API.record → public getNodes/getAppState → Store.commit → Snapshot.maybeClone                    | Public dispatch is observable, including user code and exceptions; a private read replacement must not silently change legacy behavior. |
| Commit notification              | Store capture → history record → API.notifyChange → callbacks/subscribers                        | A callback can write a live record after the first comparison and before the operation resolves.                                        |
| Undo/redo                        | History.perform → ElementsChange.applyTo → API.replaceDocument → record                          | replaceDocument detaches received nodes before application; delta references alone do not prove an escape back to the live graph.       |
| Navigation                       | engine view → API.setCameraView                                                                  | This existing transient path does not record history; navigation is not a document revision certificate.                                |
| Resize, late load view, disposal | queued resize/setAppState; app.exit and texture release                                          | Queue ordering, API references in default systems and retirement remain part of future qualification.                                   |

[API.ts](../packages/ecs/src/API.ts),
[ElementsChange.ts](../packages/ecs/src/history/ElementsChange.ts),
[History.ts](../packages/ecs/src/history/History.ts) and
[Canvas.ts](../packages/ecs/src/components/Canvas.ts) contain those continuations.
The normal engine does not install the diagnostic entry's mutable API observer.
Neither absence of that observer nor these small controls measures runtime
eligibility for the normal 2400-node page.

## Executable ECS controls

[history-runtime-boundary.spec.ts](../__tests__/ecs/history-runtime-boundary.spec.ts)
uses the existing real scene/history fixture with two APIs and no-op GPU systems.
It keeps the production Store, original comparator, document changes and history
operations. Diagnostic references are retained only inside each test; they are
not an ownership proof or a production observer.

The new cases check:

-   A public getNodes override can write an undeclared nested paint during an
    otherwise empty operation; the full recorder captures it and undo/redo restores
    the real values. The peer canvas remains unchanged.
-   A throwing source getter preserves its original error object. Restoring it
    permits a subsequent real edit and undo without corrupting the peer history.
-   Undo and redo keep restored live paint detached from both an earlier historical
    Snapshot and the current Store Snapshot. Mutating that live paint does not
    mutate either retained snapshot; the next real full comparison captures it.
-   A subscriber writes another node after the first element comparison. That
    first snapshot retains the old value; a following empty edit captures the
    deferred write, with separate undo steps for it and the original node edit.

The history controls deliberately test reference identity as well as values.
Although Delta.calculate can retain nested property references, the real restore
path goes through replaceDocument's deep detachment. Do not infer an existing
history alias defect just from the delta's shallow construction. That positive
boundary is already present and should be preserved by a future producer.

The subscriber case is a separate source-side constraint: declaring one command's
IDs is insufficient if a callback can mutate another record after comparison.
An owned mode must prevent that exposure or invalidate its epoch before handing
out data. Removing a subscriber later cannot revoke an alias already delivered.

## Core is checked at its actual source boundary

The additional [Core controls](../__tests__/unit/core-owned-snapshot.spec.ts)
serialize an actual Circle with an overridden geometry getter, then restore it.
They check normal getter dispatch, its returned geometry, absence of an invented
history nonce, and the exact error object from a throwing getter. A later normal
serialization must succeed without freezing or replacing the live Shape.

These run alongside Core's real Group/Circle serialization, JSON-clone ownership
and standalone Snapshot controls. Core Canvas still does not call that helper.
This is a separate live Shape boundary, not an ECS fixture relabelled as Core,
a Core runtime shortcut, or a rendering performance measurement.

## Decision and remaining implementation

The existing engine/API path still cannot be certified by adding a dirty-ID list
to API.record. Public read dispatch and post-comparison source writes require an
explicit internal access/notification boundary. The positive history detachment
control narrows what needs changing; it does not supply source ownership.

Keep the full baseline and the existing defaults. The next runtime implementation
must introduce the closed command/internal-read adapter and explicitly exclude
legacy getters, callbacks and custom managers before claiming owned eligibility.
It must also account for authoritative normalized/generated records and exact
previous-commit identity. The inventory above does not cover every default-system
mutation or establish a complete owned epoch, so no shortcut is enabled here.

No new browser interaction capture, 2400-node qualification, eligibility
percentage, heap/resource benchmark or speedup is reported. The ECS fixture's GPU
systems are disabled; its passes cannot substitute for native rendering,
collaboration transport, export or lifecycle qualification in the runtime plan.

## Validation and reproduction

Before the fix, the focused ECS suite had two failing getter-error cases and
four passing boundary controls. After the fix, seven related ECS suites pass
170/170 tests; four Core suites pass 113/113. Separate Core/ECS test typechecks
and full repository ESLint pass. All 278 tooling controls, Markdown/format checks
and 20 local Markdown targets also pass. The added coverage is six ECS cases and two
Core cases. Both real historical paint restoration cases pass without changing
history restoration or cloning.

The worktree uses Node 24.22.3 and a pnpm 9.15.9 frozen installation of the
unchanged lockfile, with install scripts disabled locally. Tests reuse an
existing same-version Canvas 3.1.0 native build. The API fixture uses real
scene/history systems with no-op GPU systems. These results are correctness
controls; they do not establish rendering, collaboration transport, GPU/heap
retention or interaction performance. Full native/browser regressions remain
part of exact-head CI; no new formal benchmark was run.

Focused reproduction after normal workspace installation:

```sh
pnpm exec jest -c jest.ecs.config.js --runInBand --coverage=false \
  --runTestsByPath __tests__/ecs/history-runtime-boundary.spec.ts \
  __tests__/ecs/history-document.spec.ts \
  __tests__/ecs/history-snapshot-transition.spec.ts \
  __tests__/ecs/history-write-journal.spec.ts \
  __tests__/ecs/history-delta.spec.ts __tests__/ecs/snapshot-transition.spec.ts \
  __tests__/ecs/owned-snapshot.spec.ts
pnpm exec jest -c jest.config.js --runInBand --coverage=false \
  --runTestsByPath __tests__/unit/core-owned-snapshot.spec.ts \
  __tests__/unit/core-history-snapshot.spec.ts \
  __tests__/unit/core-snapshot-transition.spec.ts \
  __tests__/unit/core-write-journal.spec.ts
```

## Publication and reentrant recording follow-up

The next check exposed a separate Store boundary. Capture notified listeners
before adopting its next Snapshot, while the outer scheduled capture action was
still pending. A synchronous subscriber could record another change against the
old previous side, inherit IMMEDIATELY despite asking for NEVER, and then have its
newer Snapshot overwritten when the outer notification returned. A throwing
subscriber could also leave already-recorded history paired with the old Store
Snapshot, so a later empty edit recorded the same delta again.

Store now consumes the current policy into local flags and clears pending actions
before comparison or callbacks. It still computes the full Snapshot and original
deltas. After successful preparation it adopts that Snapshot **before** notifying
listeners, and never writes the older result back after notification. Nested
records therefore get their own policy and the latest committed previous side.
The finally cleanup still clears pending actions on failure.

An exception before successful comparison/delta preparation does not adopt a new
Snapshot. An exception from a synchronous publication callback propagates its
original error after adoption: document writes and history already recorded are
not rolled back. A completed nested record also remains current if the outer
subscriber subsequently throws. This matches API.edit's existing lack of a
rollback guarantee and prevents retry history duplication; it does not make a
failed operation transactional. Fail-fast listener delivery is unchanged: a
throwing callback can prevent later listeners in that emission from running;
this change adds no automatic callback replay.

Five new ECS controls use actual change/history subscribers, record, updateNode
and undo: nested IMMEDIATELY and NEVER, ordinary subscriber failure, failure after
a nested NEVER, and history-availability callback reentry. They check exact
previous/next Snapshot references, notification counts, independent undo steps,
non-undoable values and peer isolation. Before the fix, the first four new
controls failed while the six earlier cases passed. The fifth was added as a
separate positive control for the second notification channel.

Core's standalone Snapshot has no matching Store notification/capture scheduler.
Two new Core controls instead exercise its actual construction boundary: an
app-state getter failure after element preparation and a JSON-clone getter
failure must preserve the previous Snapshot's owned record and exact error,
then permit a later successful construction. These use the existing versioned
helper fixture, not a nonce invented for a live Shape producer.

This corrects synchronous publication ownership only. Arbitrary getter reentry
while preparing/comparing untrusted data, complete default-system write coverage
and private source admission are not qualified by these tests. The full scan
remains enabled; no owned runtime epoch, dirty-ID shortcut or performance result
is added.

Follow-up local verification passes 175/175 ECS tests across the same seven
related suites and 115/115 Core tests across the same four suites, plus separate
backend test typechecks, full repository ESLint and Markdown/format checks. An
additional, disjoint ten-suite run passes 213/213 API publication/edit/batch,
state, generated-deletion, property, rough/inheritance and 3D history controls;
the two focused ECS runs total 388 tests across 17 suites. The new worktree shares the previous frozen installation only after byte-checking
all package manifests and pnpm-lock.yaml; it reuses the same Canvas 3.1.0 native
build. There is no dependency or lockfile change. Native-GL/browser suites and
live transport/interaction remain exact-head CI or separately qualified work;
no additional benchmark was run.

## Detached read interface follow-up

The [explicit detached document views](detached-document-views.md) provide opt-in
outward data copies in both backends. They preserve mutable legacy reads and do
not certify private source ownership or enable a comparison bypass.

## Workflow command packets

The normal engine now uses an example-private
[command packet boundary](workflow-command-boundary.md). It detaches submitted
data without granting ownership authority; execution-time theme reads and the
full comparison remain in place.

## Restored variable definitions

The [state restoration boundary](history-restored-state.md) identifies and fixes
a nested definition alias into retained ECS history. Committed Snapshot copies
were already detached; repeated undo/redo controls now cover the history side as
well. Core's actual scalar AppState replay remains a separate positive control.

## Actual command source and previous-commit qualification

The [source qualification](workflow-source-qualification.md) now follows the
production Workflow commands into the actual Store receiver and returned
Snapshot. Core controls use actual Shape serialization. The check preserves
full comparison, generated tombstones, public getter dispatch and no-rollback
semantics. Detached inputs and exact commit identity still do not establish a
closed source, so no owned mode or shortcut is enabled.

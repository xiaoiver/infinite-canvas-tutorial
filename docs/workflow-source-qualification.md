# Workflow source and exact-commit qualification

Following [the restored-variable repair](history-restored-state.md), the first
entry check of the [runtime plan](workflow-owned-runtime-plan.md) follows the
normal [Workflow command adapter](../examples/workflow-canvas/commands.ts) into
the actual API Store. **The current adapter does not establish an owned runtime
producer. Keep the full comparator and the shipped defaults.** This is a
bounded qualification result, not an ownership implementation or speedup.

## Reviewed first-entry capability chain

| Entry               | Actual read/write route                                                      | Unresolved ownership condition                                                                                            |
| ------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Engine bootstrap    | DefaultStateManagement and API, stored on the ECS Canvas component           | Keeping the engine API in a closure does not remove the API capability held by default systems.                           |
| update / refresh    | copied packet → API.edit → updateNodes/updateNode → setNodes                 | Normalization still reads public getters. A copied input is not exclusive control over the live serialized graph.         |
| remove              | copied IDs → deleteNodesById → getNodes, deselection/highlight and setNodes  | Removing a group can affect descendants and observed state; the actual normalized result must define coverage.            |
| state               | copied patch → setAppState → public getAppState and optional binding refresh | Observed state is separate from element identity; a variable refresh may also update document records.                    |
| resize / navigation | resizeCanvas / setCameraView and existing frame queues                       | Camera/frame progress is not a source revision or an observed-state certificate.                                          |
| record              | getNodes → arrayToMap; getAppState → Store.commit → Snapshot.maybeClone      | Map values still borrow the live records. Public getter dispatch can run code before the comparison.                      |
| NEVER notification  | record → notifySubscribers with the current public node/state reads          | A retained callback value can outlive subscription removal and can be changed after comparison.                           |
| previous commit     | Store's exact Snapshot → the original comparator's receiver                  | Identity can be observed, but such a reference is not proof of exclusive ownership or protected Map slots.                |
| default systems     | Canvas.api → normal public API state/record operations                       | A command closure does not mediate these accesses. Renderer/export, drawing and animation paths require their own review. |

The continuations are in [API.ts](../packages/ecs/src/API.ts),
[Store.ts](../packages/ecs/src/history/Store.ts),
[Snapshot.ts](../packages/ecs/src/history/Snapshot.ts),
[Canvas.ts](../packages/ecs/src/components/Canvas.ts),
[MeshPipeline.ts](../packages/ecs/src/systems/MeshPipeline.ts) and
[Animation.ts](../packages/ecs/src/systems/Animation.ts). This table reviews the
first-entry boundary and names remaining default-system routes. It is not an
exhaustive migration or an allowlist of every plugin operation. In particular,
it must not be used to grant authority to an API.edit callback.

## Executable ECS evidence

[workflow-source-boundary.spec.ts](../__tests__/ecs/workflow-source-boundary.spec.ts)
uses the production Workflow commands with the real scene, Store, history,
normalization and default non-GPU systems. It wraps the original comparator only
to retain its actual receiver, incoming Map and returned Snapshot. The original
runs once at each observed record boundary and its result is returned unchanged.
There is no independent mirror, candidate proposal or value-normalizing oracle.

The seven cases establish these distinct facts:

-   A command's record Map contains live API records, while the committed changed
    records are detached. The next boundary receives the exact prior Store result.
    A no-op can reuse it; changing a retained live nested paint makes a later empty
    command produce a new result. Prior Snapshot values remain unchanged.
-   A public getter override can write an undeclared node during record preparation.
    Updating only node `a` does not prove that node `b` is unchanged. The original
    full comparison captures the write; the peer canvas remains independent.
-   A subscriber write after the comparison stays outside that committed Snapshot.
    The following empty command captures it. Dropping the subscriber does not
    revoke the delivered nested alias.
-   Removing a node generates one authoritative tombstone. A subsequent stable
    omission preserves its exact record, order and metadata but still returns a
    fresh Map/Snapshot with the original change flags. Value equality is not an
    authorization to replace that result with the previous Snapshot.
-   A filter-only command changes the whole Snapshot while retaining the element
    Map. Element reuse alone cannot certify the observed app-state side.
-   A zero-argument refresh factory can close over an external source alias. A
    partial write followed by an exception is not rolled back; a later full record
    captures it. The factory's signature is not a capability boundary.
-   A frame with no queued command still invokes public state reads from the real
    default non-GPU systems. A nested variables reference obtained there remains
    shared with the live state; the next real record captures its mutation.

The getter, subscriber and refresh writes are deliberate negative probes, not a
claim that the shipped UI currently performs those mutations. The last case
observes actual default-system reads, but its retained write is also a probe.
These tests establish missing separation, not an application eligibility rate.
The test-only references to Store Snapshots are observations, never certificates.

## Corresponding Core boundary

[core-owned-snapshot.spec.ts](../__tests__/unit/core-owned-snapshot.spec.ts)
uses actual Group/Circle objects and serializeNodeSnapshot. A retained transform
can change another Shape after an unrelated Shape update. A real serialization
getter can also mutate another Shape while a new view is produced. Earlier
views stay detached and the next serialization captures the real changes.
Shape identities/order and ordinary getter dispatch remain intact; no history
nonce is invented.

Core Canvas owns a live Shape tree and does not call the standalone Snapshot
helper. Its existing scalar history, nonce-sensitive helper, serialized views
and bitmap controls are run separately. The ECS command queue or its Store
receiver is not attributed to Core. Neither backend gains an ownership mode or
comparison bypass in this change.

## Go/no-go and the next boundary

**No-go for a runtime comparison shortcut through the current command adapter.**
Detached packets and exact previous-commit identity are useful prerequisites;
neither closes the live source or protects all previous-side continuations.
This check therefore stops before widening public getter dispatch across the API
and default plugin graph in a single change, as required by the runtime plan.

A subsequent ownership implementation needs an explicitly bounded source API:
private normalized storage, internal reads that do not lend records, detached
public observations, and invalidation before legacy callbacks, unknown system
writes, history/remote replacement or retirement. It must bind that source and
observed state to the exact Store commit using private capabilities. The default
mutable API must keep its getter overrides/custom-manager behavior. An explicit
new mode requires a separate reviewed contract; silently making existing
getters readonly or freezing legacy Snapshot objects is not this migration.

Dirty IDs must come from complete authoritative mutations, including derived
records, descendants, generated deletion metadata, state and order. The original
comparator remains the oracle during qualification. Only a closed producer that
passes those conditions can proceed to the runtime plan's matched 2400-card /
2400-edge native interaction and cost measurements. No shortcut, eligibility
percentage, ownership certificate, frame speedup or heap evidence is inferred
from these fixture results.

## Validation scope

Validation results are recorded in the pull request for its exact submitted
commit. The ECS fixture disables GPU allocation; Core cases serialize actual
Shapes without a live Canvas renderer. They cannot certify native pixels,
resource lifetime, physical input or interaction smoothness. Existing browser
Workflow tests continue to cover dragging, connections, theme switches, scene
replacement, exports and disposal in CI. No new performance baseline is claimed.

The next [controlled-source interface contract](controlled-workflow-source.md)
proposes separate private construction, one authoritative source, explicit
internal capabilities and retirement before legacy dispatch. It scopes the
first ECS integration and keeps Core's actual Shape boundary separate. This is
an interface design, not a qualified runtime implementation.

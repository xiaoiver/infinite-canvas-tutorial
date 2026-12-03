# Private app state in the snapshot shadow

This extends [the owned producer](owned-snapshot-prototype.md) and
[real write journal](owned-write-journal.md) with an explicit app-state value
model. It remains Node-only test code. Every comparison still executes the
original Core/ECS baseline, and real API reports remain runtime-ineligible.

## Owned input versus legacy input

`OwnedSnapshotShadow.setOwnedAppState(state)` admits the same narrow finite plain
data as the document prototype, deep-copies it into private storage, removes
inherited lookup paths and freezes the copy. A state write changes the private
revision, so an old token or a concurrent comparison cannot certify an earlier
state. Inspections are detached; retirement releases the state and proof slots.
The retained-state counter checks that private slot only, not garbage collection
or heap retention.

Before each baseline call the producer creates a fresh private copy for the
backend. This lets ECS's normal selection-array iteration and observed-state
projection work with ordinary arrays, while stored values remain protected.
This adds cloning cost. The unchanged proposal still requires the baseline to
return the exact previous snapshot; disagreement is an error/fallback, never an
optimized result.

Unsupported values and proxy/accessor inputs stay on the original full baseline.
Admission does not invoke proxy traps or getters. The existing public
`commit(token, appState)` argument keeps its permanent `app-state` fallback, even
if a later privately owned state is supplied. A legacy argument clears the
older private state slot so a later omitted argument retains the latest baseline
state, matching the existing API instead of restoring an older private value. A supported update cannot clear an
older unsupported/escaped epoch. Source/snapshot escape, exceptions and retired
comparisons retain their existing rules.

## Core and ECS retain different state semantics

Core's actual helper compares its mode/zoom AppState shallowly and can retain the
submitted state object itself. Its source alias can therefore mutate a prior
snapshot; the new journal control observes this without changing that contract.
Core Canvas continues to use its direct Shape/camera model and does not acquire
this snapshot integration.

ECS observes filter, layersSelected and variables, with owned selection and
variable copies. Camera/loading/highlight fields remain outside history state.
The optional real API observer captures this existing projection only after an
explicitly declared state command. It does not infer declarations by scanning all
real changes after recording.

## Optional real API value checks

The journal accepts an owned previous-state value at its explicit unchecked
bootstrap, alongside the previous elements. A declared state command supplies
its normalized value through `captureAppState()`. This mode must be explicitly
enabled and primed. The default observer keeps its previous element-only behavior
and `app-state-not-modelled` reason.

The original Snapshot comparator runs first. The journal then reports
`appStateEquivalent` independently of differing element IDs and key order. A
missed state declaration or retained variables alias selects permanent
`app-state-journal-divergence`; diagnostic synchronization copies values only and
never clears that invalidation. Conversely, a correctly declared state edit
cannot conceal a missing document write in the same callback/frame.

Agreement is still **value agreement only**. Enabled reports retain
`runtimeEligible: false`, `app-state-values-only` and
`whole-snapshot-flags-not-modelled`, as well as the existing mutable-source and
previous-snapshot ownership limits. Neither whole-snapshot flags nor the runtime
source/previous snapshot are certified by this experiment.

## Deletion remains an explicit gate

In the default state-value observer, retained Store tombstones and independently
generated deletion nonce/timestamp values remain on `omitted-source-records`
fallback. The new replacement control
can verify the resulting selection state while keeping those element records
ineligible. No metadata is removed from equality or replaced with a deterministic
stub. Authoritative normalized/generated writes still need a separate ownership
contract before runtime reuse can be considered.

## Controls and measurement boundary

Nine new shared controls run against each backend's actual Snapshot: state input
isolation, stale tokens, joint document/state changes, legacy fallback, non-finite
values, proxy errors, mutable previous state, superseded results and retirement.
Additional Core journal controls check combined values, a missed state declaration
and the legacy borrowed state object.

[Real ECS API controls](../__tests__/ecs/history-owned-app-state.spec.ts) cover
selection/filter/variables, a retained nested alias after an unrelated node edit,
both directions of missing document/state declarations, variable-refresh writes
that also require explicit node declarations, transient filtering,
canvas isolation, undo/redo, replacement/deletion, cancellation, partial exceptions
and default-mode/disposal behavior. They use real edit/history boundaries with
no-op GPU systems. They are not a normal Workflow or browser-owned producer.

This change supplies no new frame-time, GPU/resource or heap benchmark. The
extra state copies and full comparisons are intentional diagnostic work. Browser
qualification, collaboration transport, application callback reentrancy and
complete snapshot ownership remain required before a production shortcut.

Local verification passed 152 ECS tests across seven suites, 81 Core tests across
four suites, 267 tooling tests, full ESLint, separate backend-test typechecks,
existing browser-test typechecking and Markdown checks. This adds 31 controls:
18 shared producer cases, three Core journal cases and ten real ECS API cases.
Local Jest used an existing Canvas 3 binary; GPU systems in the real API fixture
are no-op implementations. No new browser or performance result is claimed.

Focused reproduction after the normal workspace installation:

```sh
pnpm exec jest -c jest.ecs.config.js --runInBand --coverage=false \
  --runTestsByPath __tests__/ecs/owned-snapshot.spec.ts \
  __tests__/ecs/history-owned-app-state.spec.ts __tests__/ecs/history-write-journal.spec.ts
pnpm exec jest -c jest.config.js --runInBand --coverage=false \
  --runTestsByPath __tests__/unit/core-owned-snapshot.spec.ts \
  __tests__/unit/core-write-journal.spec.ts
```

The subsequent [generated deletion shadow](generated-deletion-shadow.md) checks
explicit removal payloads and exact observed metadata. It retains whole-snapshot
fallback and exposes the difference between equal values and stable-omission
commit/reuse behavior.

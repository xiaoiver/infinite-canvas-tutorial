# Full snapshot transitions for unchanged owned input

This continues [the deletion value model](generated-deletion-shadow.md) after
[#785](https://github.com/xiaoiver/infinite-canvas-tutorial/pull/785). Value equality
alone does not preserve the original commit signal: repeatedly omitting an
already deleted record creates a fresh Map and Snapshot in both implementations.

The extension lives exclusively in Node test helpers and documentation. It does
not change runtime packages, enable an optimization, add dependencies or skip a
comparison. Dirty-ID incremental snapshots are not implemented.

## Independent candidate and full oracle

[The owned producer](../__tests__/helpers/owned-snapshot-shadow.ts) retains its
private source/state, opaque revision tokens and permanent escape invalidation.
Only a token proving unchanged protected input may propose a transition:

-   Complete membership proposes exact reuse of the previous Snapshot.
-   If every omitted previous record has an own `isDeleted: true`, an optional
    trusted factory constructs a fresh Snapshot and Map. All records, key order and
    app state retain their previous identities. Metadata is exactly
    `didElementsChange: true` and `didAppStateChange: false`; no generated deletion
    metadata is regenerated or normalized.
-   New IDs, dirty revisions, stale/foreign tokens, escaped inputs and unsupported
    containers remain on full comparison. Adapters without the optional factory
    keep the existing incomplete-membership fallback.

[The candidate helper](../__tests__/helpers/snapshot-transition.ts) constructs
this proposal before running the oracle. It uses no actual-result payload or
actual-result metadata. Trusted adapters execute each real Snapshot class's
constructor through `Reflect.construct`, without adding a runtime factory API.
Plain-data admission/protection is extracted unchanged into
[one shared Node helper](../__tests__/helpers/owned-shadow-data.ts); existing
exports remain available to earlier controls.

Every commit still runs the actual backend's original `maybeClone`. Comparison
checks Snapshot/Map reuse relative to the previous commit, prototype,
extensibility and own descriptor shape, ordered keys, exact record and app-state
references, and metadata reuse plus exact fields/values. A value-equal clone is insufficient.
A true reuse preserves cached metadata, while a new stable-omission transition
resets its app-state-change flag exactly as the baseline does.

The producer adopts only the oracle result. A mismatch permanently invalidates
the candidate and throws a diagnostic after adopting that result. Candidate
factory exceptions, including falsy thrown values, do not suppress the original
comparison; original baseline exceptions take precedence. Retirement or a
superseding source/state epoch discards the completed result and cannot reinstall
an old snapshot. Diagnostic signatures contain primitive IDs and flags, not
snapshots or record graphs.

## Real ECS Store signals, with a test-only delivery gate

[The API observer](../__tests__/helpers/ecs-snapshot-transition.ts) wraps actual
ECS `record` and Snapshot comparison in a fixture with real scene/history systems
and no-op GPU systems. Its mutable source/state inputs are not qualified owned
inputs. It constructs only an unchanged-input hypothesis and always reports
`runtimeEligible: false`.

The observer always runs the full original comparator first. Default observation
returns its result. The explicit fixture-only `useCandidateForTests` option may
deliver a candidate to the real Store only after complete oracle agreement. A
separate unmodified canvas is the control for notifications and history state.
This tests the consequence of the fresh transition without bypassing validation.
It does not establish that real Workflow comparison can safely be skipped.

Dirty node edits, retained nested document aliases and changed app state reject
that hypothesis and keep the original result. Existing generated-deletion value
checks remain separate; first-time deletions requiring generated metadata do not
qualify here. Nested other-canvas records are scoped independently. Disposal
restores exact record method descriptors and the original Snapshot method;
a retired factory result is never delivered.

## Validation and limits

[The shared contract](../__tests__/helpers/full-snapshot-transition-contract.ts)
adds 23 controls against each actual backend:
[Core](../__tests__/unit/core-snapshot-transition.spec.ts) retains numeric IDs,
nonce admission and JSON cloning;
[ECS](../__tests__/ecs/snapshot-transition.spec.ts) retains string IDs, deep-value
comparison and structured cloning. Controls cover backend-specific empty
initialization, complete reuse, repeated/all omissions, cached flags, replacement
order, dirty writes, optional factory fallback, stale proofs, escapes, wrong
identity/shape/flags, error precedence, retirement and superseded epochs.

[Eleven real ECS API controls](../__tests__/ecs/history-snapshot-transition.spec.ts)
cover both `NEVER` and `IMMEDIATELY` capture signals, unchanged history increments,
live-only document export, dirty components, retained aliases, state undo/redo,
default observation, wrong flags, original errors, nested canvases and retirement.
These add 57 controls in total. The new Core suite is explicitly registered in
the existing CI regression job; ECS continues to collect its complete suite.
Core Canvas does not call its Snapshot helper;
shared contract parity does not imply a Core Canvas runtime performance change.

There is no new browser, GPU, resource, heap, eligibility-rate or frame-time
benchmark. Private record-slot assertions are lifecycle controls, not heap
measurements. Full comparison and candidate construction both still execute.
The next gate is qualifying one controlled runtime producer's source and previous
snapshot ownership, then repeating browser/history/export/lifecycle checks and
measuring eligibility and costs before any baseline scan can be removed.

Local verification passed 212 ECS tests across ten suites, 125 Core/pure-helper
tests across six suites, 267 tooling tests, full ESLint, separate backend-test
typechecks, existing browser-test typechecking and Markdown checks. Local Jest
mapped Canvas to an existing Canvas 3 native binary because this checkout used a
frozen install with scripts disabled; the real API fixture uses no-op GPU systems.
The frozen lockfile is unchanged. Native rendering and production browser
interaction were not exercised by these local controls.

Focused reproduction after normal workspace installation:

```sh
pnpm exec jest -c jest.config.js --runInBand --coverage=false \
  --runTestsByPath __tests__/unit/core-snapshot-transition.spec.ts
pnpm exec jest -c jest.ecs.config.js --runInBand --coverage=false \
  --runTestsByPath __tests__/ecs/snapshot-transition.spec.ts \
  __tests__/ecs/history-snapshot-transition.spec.ts
```

The [captured-element cost replay](owned-snapshot-replay.md) now measures the
existing Node shadow's admission, unchanged, stable-omission and dirty-write costs.
It keeps the full oracle and does not qualify a live Workflow shortcut.

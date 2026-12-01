# Separate element snapshot work

This diagnostic follows #769. A Workflow drag used 133.5 ms in 21 element-snapshot calls, but that aggregate did not distinguish scanning from owned Map copying and changed-node cloning. No production snapshot or renderer algorithm changes here.

## Scope and interpretation

`BENCH_SNAPSHOT_PHASES=1` selects the optional `snapshot` detail mode and includes the existing commit scopes. Default behavior remains standard; `BENCH_COMMIT_PHASES=1` retains its previous commit mode. Both flags accept only `0` or `1`; snapshot detail takes precedence when requested.

Only diagnostic entries install native wrappers, and only while profiling is enabled. A constructor proxy forwards Map arguments and `new.target`; the function wrapper forwards `structuredClone` arguments, transfer options, return values and exceptions. They time calls only inside the existing real ECS `history.elements` scope. Reinstallation, disabling, destruction and partial-installation failure restore the original property descriptors. Production packages and the shipped Workflow entry remain unchanged.

| Scope                        | Meaning                                                                                                                |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `history.elements` inclusive | Original element snapshot, including owned copying and cloning                                                         |
| `history.mapCopy`            | JavaScript Map construction inside that snapshot; the current ECS implementation copies its owned Map lazily           |
| `history.clone`              | Existing `structuredClone` calls inside that snapshot, including changed-node ownership work                           |
| `history.elements` exclusive | Scanning, comparisons, omission/tombstone handling and remaining bookkeeping, after subtracting the timed native calls |

The residual is **not pure comparison time**. Native implementations may perform internal work that does not invoke JavaScript constructors. No per-node comparator or unchanged-node timer is installed. Wrappers still add overhead, including a conditional check on native operations outside the snapshot. Keep ordinary controls and use phase timings for attribution, not as an uninstrumented speedup estimate. Report call counts and active frames separately; small measured calls can be timer-resolution noise.

Core Canvas edits mutate scene properties directly and do not call its exported Snapshot helper. The same Core/ECS mixed edit workload therefore retains Core's existing mutation/render scopes; Core installs no snapshot native wrappers and must report no history scopes. This does not establish the cost of Core's standalone Snapshot helper or justify bypassing ECS history/snapshot contracts.

## Reproduce

Use a clean commit and run one capture at a time, with identical dependencies/browser settings. The repository's default browser configuration uses software rendering; engine wall time, browser completion intervals and physical presentation/input latency have different boundaries.

```bash
BENCH_SNAPSHOT_PHASES=1 WORKFLOW_BENCH_IMAGES=1 WORKFLOW_BENCH_PROFILE=0 WORKFLOW_BENCH_OUTPUT=.test-results/snapshot-ordinary.json pnpm bench:workflow
BENCH_SNAPSHOT_PHASES=1 WORKFLOW_BENCH_IMAGES=1 WORKFLOW_BENCH_PROFILE=1 WORKFLOW_BENCH_OUTPUT=.test-results/snapshot-workflow.json pnpm bench:workflow
BENCH_SNAPSHOT_PHASES=1 EDIT_PHASES_BENCH_OUTPUT=.test-results/snapshot-mixed.json pnpm bench:edit-phases
node scripts/commit-phase-report.mjs .test-results/snapshot-workflow.json .test-results/snapshot-workflow-report.json
node scripts/commit-phase-report.mjs .test-results/snapshot-mixed.json .test-results/snapshot-mixed-report.json
```

Workflow retains 2,400 cards/2,400 edges, cold transition, steady overview, time-driven navigation and native pointer dragging. Mixed retains 1,000 visible primitives, ten edits/frame, 15 warmups/30 measured frames per Core/ECS text-batching pair. Existing native, resource, position, connection and teardown assertions remain required. No sample or workload is dropped to improve a percentile.

The report accepts both prior commit-detail captures and explicitly marked snapshot-detail captures, and rejects mixed detail levels within one mixed capture. It retains exclusive versus overlapping inclusive time, per-call/active-frame totals, slow-frame data and source provenance. All report percentiles use nearest rank; the legacy raw mixed summary keeps its existing convention.

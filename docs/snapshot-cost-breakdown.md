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

## Qualified capture

All three serial captures completed on clean local commit `b4bf3da2eccdb0cde2ff4f6331505d0efca4645d`, tree `e74ba5d4c11fb9a8d25b9e94c43a53b091616c01`. Published source commit `3b82b21b361a9126f7dd3968503f7e2c14caa84f` has the identical tree. The final report commit adds only documentation and raw evidence. Environment: Node 24.22.3, pnpm 9.15.9, Playwright 1.61.1, Chromium 149.0.7827.55, Linux SwiftShader. No other local test, install or source edit ran during capture.

[All three raw inputs](./snapshot-cost-breakdown-captures.jsonl) retain native counters, resources, visible counts, timing samples, endpoints and provenance. Each JSONL record contains `capture`, the original input's `inputSha256`, and parsed `data`. Extract `data` into JSON to rerun the report CLI; reserialization changes the input checksum, not the retained measurements.

Workflow results in milliseconds (nearest rank):

| Operation                | Ordinary frames | Ordinary elapsed p50/p95 | Detailed frames | Detailed elapsed p50/p95 | Ordinary completion interval p50/p95 | Detailed interval p50/p95 |
| ------------------------ | --------------: | -----------------------: | --------------: | -----------------------: | -----------------------------------: | ------------------------: |
| Cold overview transition |               8 |              0.6 / 214.6 |               7 |              0.7 / 181.2 |                         13.0 / 235.4 |              15.5 / 198.6 |
| Steady overview          |              30 |                1.0 / 1.9 |              30 |                1.0 / 1.4 |                          16.6 / 17.4 |               16.6 / 17.7 |
| Time-driven tour         |             130 |               5.3 / 52.7 |             126 |               7.6 / 78.1 |                         28.0 / 376.1 |              50.2 / 281.5 |
| Native pointer drag      |              34 |               9.8 / 19.0 |              41 |               9.9 / 22.1 |                         25.9 / 281.9 |              23.6 / 279.2 |

Cold transition is unprofiled in both runs. Engine elapsed includes ECS waits, and completion intervals include automation/outside-engine work. Equal pointer commands produced different coalesced frames. The worse profiled tour/drag p95 values are retained; these observer off/on runs do not measure a production change or establish an FPS/input-latency improvement.

Detailed drag attribution:

| Scope              | Calls | Active frames | Inclusive total ms | Exclusive total ms | Exclusive ms/call |
| ------------------ | ----: | ------------: | -----------------: | -----------------: | ----------------: |
| Element snapshot   |    21 |            21 |              159.7 |              149.8 |             7.133 |
| Map copy           |    21 |            21 |                7.2 |                7.2 |             0.343 |
| Changed-node clone |    81 |            21 |                2.7 |                2.7 |             0.033 |

The 149.8 ms scan/remaining total includes comparison, iteration, bookkeeping and observer overhead. It must not be described as pure comparison time. Copying and cloning account for 9.9 ms of the 159.7 ms inclusive total in this single capture. No snapshot scopes ran during steady overview or the tour: this finding concerns sparse editing, not camera-navigation work. Undo capture/delta scopes remained absent for `capture: NEVER`.

Both drags started with 36 visible cards and 30 edges in a 4,801-record document and ended at `{x:17440,y:9068}` with zero connection error. Rendered drag frames submitted four drawcalls, 12,912/12,942 indices and four array vertices, creating/deleting two buffers. Focused allocation was 82,388 buffer bytes with 14 main buffers/14 textures, plus an auxiliary buffer/five textures. Overview retained 2,400 cards/2,400 edges, 1,525,468 buffer bytes and 68 main buffers/14 textures plus the same auxiliary resources. Idle and slow frames remain in the raw inputs.

Mixed edit results (milliseconds, nearest rank):

| Backend | Text batching | Control elapsed p50/p95 | Detailed elapsed p50/p95 | Element scan/remaining total | Map total / calls | Clone total / calls | Drawcalls | Allocated buffer bytes |
| ------- | ------------- | ----------------------: | -----------------------: | ---------------------------: | ----------------: | ------------------: | --------: | ---------------------: |
| Core    | off           |              5.9 / 11.1 |               5.8 / 13.1 |                       absent |            absent |              absent |       603 |              1,931,220 |
| Core    | on            |              6.6 / 11.1 |               8.0 / 14.5 |                       absent |            absent |              absent |       407 |              1,893,724 |
| ECS     | off           |             22.2 / 28.0 |              23.9 / 32.1 |                         41.2 |          1.7 / 30 |           3.6 / 300 |       602 |              2,206,188 |
| ECS     | on            |             22.9 / 41.4 |              19.3 / 24.2 |                         36.7 |          1.1 / 30 |           4.9 / 300 |       407 |              2,159,388 |

Every pair retained 1,000 visible primitives, ten edits/frame, 395,280 indices/four array vertices, LOD off, native/resource parity and successful teardown. ECS had 30 element snapshots, with inclusive totals 46.5/42.7 ms (batching off/on). Core direct mutation totals were 4.2/2.1 ms over 30 calls, without history/native snapshot scopes. These backends have different synchronous/asynchronous frame boundaries. Mixed control/profile variations in both directions are not evidence of a stable batching or probe benefit. Small leaf timings can be dominated by timer resolution.

This evidence favors investigating the full sparse-edit scan before changing owned Map copying or immutable clone contracts. A next optimization must preserve in-place mutation detection, omission/tombstone ordering and subscriber/undo behavior; it cannot assume unchanged versions prove unchanged external data. Core's direct Canvas path and its standalone Snapshot helper must continue to be assessed separately.

## Validation

-   Tooling: 226/226 passed, including five native-probe tests and one additional report test. Constructor/iterator/subclass behavior, transfer options, original errors, sparse accounting, inherited/exact descriptor restoration and partial-install rollback are covered.
-   Repository lint, browser typecheck, mixed benchmark typecheck and Workflow benchmark typecheck passed.
-   Chromium 6/6 and WebKit 6/6 profile parity cases passed: both backends, standard/commit/snapshot modes, repeated installation, exact pixels, native work, disabled profiling, global descriptors and resource teardown. Local cached WebKit bypassed host preflight only; no case/assertion was skipped.
-   Three serial clean-source captures passed all benchmark assertions and report qualification. No failed capture was discarded.
-   #769 production deployment and publishing completed successfully. Published English/Chinese Workflow smoke passed 2/2 (initialization, zoom, 120-node scale, theme/state synchronization and standalone entry). Local managed proxy access required a certificate override; this is not a statement about public TLS configuration.
-   Normal commit hooks passed. Local native-GL suites were not rerun (installation lifecycle scripts disabled); exact-head PR CI results are recorded in the PR description.
-   No production package, shipped Workflow entry, dependency, lockfile or public API changed. Physical hardware, GPU completion, presentation and end-to-end input latency remain unmeasured.

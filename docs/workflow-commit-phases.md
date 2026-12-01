# Attribute Workflow edit commit costs

This diagnostic follows #768, whose reduced lookup count did not establish a stable interaction speedup. It separates existing edit/commit work before choosing another production optimization. It introduces no production history or rendering changes.

## Capture boundaries

Set `BENCH_COMMIT_PHASES=1` to request detailed synchronous scopes. The existing standard scopes remain the default. The shipped Workflow entry imports `main.ts`; only the diagnostic entry installs these wrappers. Both fixtures dispose old wrappers before reinstallation and restore them when profiling stops or the fixture is destroyed.

| Scope                                            | Includes                                                                            |
| ------------------------------------------------ | ----------------------------------------------------------------------------------- |
| `edit.node`                                      | Existing `API.updateNode` work inside the Edit stage                                |
| `document.lookup`                                | `API.getNodeById` calls inside the Edit stage                                       |
| `edit.record`                                    | Recording entry, including calls that return early inside an edit                   |
| `history.commit`                                 | Actual Store commit dispatch                                                        |
| `history.update`                                 | Non-undoable snapshot update                                                        |
| `history.capture`                                | Undoable capture, when requested                                                    |
| `history.elements`                               | Deep node comparison, owned Map copying, changed-node cloning and omission handling |
| `history.appState`                               | Observed app-state extraction and comparison                                        |
| `history.delta.elements` / `history.delta.state` | Undo delta calculation, when requested                                              |
| `history.record`                                 | History stack recording, when requested                                             |
| `history.notify` / `history.publish`             | Synchronous change/subscriber callbacks inside recording                            |

Workflow movement uses `capture: NEVER`, so snapshot-update scopes should execute while undo-delta scopes remain absent. An absent delta scope is not zero-cost serialization evidence. `edit.record` exclusive time includes Map preparation and remaining bookkeeping; this probe does not isolate Map construction alone. `history.elements` does not isolate comparison from copying/cloning. Per-node comparator calls are not wrapped.

Inclusive scopes overlap. Add exclusive durations to account covered wall time once. Frame elapsed time surrounds `world.execute()` for ECS and includes its waits; it is not pure CPU execution, GPU completion or presentation time. Completion intervals additionally include work outside the engine and observer overhead. Unscoped time does not identify GC, scheduling or GPU work by itself. Native pointer events can coalesce, so equal input commands do not guarantee identical captured frames or camera samples.

## Core and ECS

Both backends use the existing 1,000-visible-primitive edit fixture, ten edited nodes per frame, text batching off/on, 30 samples and 15 warmups. Core Canvas changes scene properties directly and calls synchronous `render()`; it does not invoke the exported Core Snapshot helper. Its existing `core.mutate` / `core.render` scopes remain the relevant control. ECS additionally exposes the commit scopes above. Each backend must be assessed within its own timing boundary.

The browser regression runs standard and detailed modes for both backends. It checks repeated installation, exact pixels, native work, disabled profiling and resource teardown. ECS detailed cases require one snapshot commit per edited frame and no undo delta for `capture: NEVER`. Core cases require no ECS history scopes. WebKit now includes this regression in its explicit suite list.

## Reproduce

Use a clean commit, identical dependencies/browser settings and one browser capture at a time. These commands use the repository's default software-rendering test configuration; physical hardware and end-to-end input latency are unmeasured.

```bash
BENCH_COMMIT_PHASES=1 WORKFLOW_BENCH_IMAGES=1 WORKFLOW_BENCH_PROFILE=0 WORKFLOW_BENCH_OUTPUT=.test-results/commit-ordinary.json pnpm bench:workflow
BENCH_COMMIT_PHASES=1 WORKFLOW_BENCH_IMAGES=1 WORKFLOW_BENCH_PROFILE=1 WORKFLOW_BENCH_OUTPUT=.test-results/commit-workflow.json pnpm bench:workflow
BENCH_COMMIT_PHASES=1 EDIT_PHASES_BENCH_OUTPUT=.test-results/commit-mixed.json pnpm bench:edit-phases
node scripts/commit-phase-report.mjs .test-results/commit-workflow.json .test-results/commit-workflow-report.json
node scripts/commit-phase-report.mjs .test-results/commit-mixed.json .test-results/commit-mixed-report.json
```

The report retains call counts, active-frame counts, inclusive/exclusive per-call durations, frame distributions, slow-frame timestamps, completion intervals and available native work. All report percentiles use nearest rank (`ceil(n*f)-1`); the mixed fixture's original raw summary retains its existing convention. Unprofiled controls remain distinguishable from profiled samples.

The report rejects standard-mode, dirty-source, incomplete, mismatched-source and invalid-timing captures. Workflow only marks a capture complete after all requested workloads and teardown finish. Mixed input requires all four completed backend/batching pairs. Timer-resolution roundoff remains visible. Keep the raw inputs: the report includes an input SHA-256 and does not replace renderer/resource validation in the benchmark itself.

## Qualified local capture

All three serial captures completed on clean source commit `920837969965b660b093a7714707692ab2e06cef`, tree `36465dd7f58d753fcec6f30b9e9ac165c0a911ca`. Published source commit `37ce53c814e837752d3aad9a0bb552c4cd56cd90` has that identical tree; the final report commit adds only documentation and raw evidence. Environment: Node 24.22.3, pinned pnpm 9.15.9, Playwright 1.61.1, Chromium 149.0.7827.55, Linux software rendering (SwiftShader). No other test or edit ran during these captures.

[Raw inputs](./workflow-commit-phases-captures.jsonl) retain each original capture, including native work, visible counts, resource snapshots, endpoints, timings and source provenance. Each JSONL record contains `capture`, original-input `inputSha256` and parsed `data`. To regenerate reports, extract `data` as JSON and pass that file to the CLI above; reserialization changes the input checksum, not the measurements. Cold transition remains unprofiled in both Workflow captures.

Workflow frame wall time and completion intervals (milliseconds, nearest rank):

| Operation                | Ordinary frames | Ordinary elapsed p50/p95 | Detailed frames | Detailed elapsed p50/p95 | Ordinary interval p50/p95 | Detailed interval p50/p95 |
| ------------------------ | --------------: | -----------------------: | --------------: | -----------------------: | ------------------------: | ------------------------: |
| Cold overview transition |               6 |              1.3 / 233.4 |               5 |              0.8 / 138.5 |              16.2 / 250.0 |              15.5 / 154.7 |
| Steady overview          |              30 |                0.9 / 1.4 |              30 |                0.7 / 1.5 |               16.7 / 18.2 |               16.7 / 20.3 |
| Time-driven tour         |             119 |               9.4 / 69.9 |             121 |               5.8 / 59.0 |              44.2 / 353.0 |              39.7 / 300.6 |
| Native pointer drag      |              26 |              12.0 / 17.8 |              38 |               9.1 / 19.2 |              35.6 / 474.0 |              22.6 / 443.1 |

These are observer off/on captures of the same code, not before/after production measurements. Their frame counts and pointer coalescing differ. The completion intervals include automation and work outside `world.execute()`; neither interval nor engine elapsed establishes physical input latency or FPS.

In the detailed drag, `history.elements` ran 21 times across 20 of 38 captured frames: 133.5 ms exclusive total, 6.36 ms/call. `document.lookup` ran 60 times with 2.1 ms exclusive total; `edit.node` ran 81 times with 3.7 ms exclusive total. Commit/update/snapshot/app-state scopes each ran 21 times. Undo capture/delta/history-record scopes were absent, consistent with `capture: NEVER`. The element scope includes comparison, Map copying and cloning; this capture does not distinguish those costs. The 21 commits are not 21 distinct rendered frames.

The drag starts with 36 visible cards and 30 edges in a 4,801-record document. The benchmark's connection, position, native-work and resource assertions passed in both captures. The raw evidence retains every frame, including idle frames and slow frames, rather than only the successful edit calls.

Mixed fixture (1,000 visible primitives, ten edits/frame, 30 measured frames after 15 warmups per control/profile pair; milliseconds, nearest rank):

| Backend | Text batching | Control elapsed p50/p95 | Detailed elapsed p50/p95 | Element snapshot calls / exclusive total | Drawcalls | Allocated buffer bytes |
| ------- | ------------- | ----------------------: | -----------------------: | ---------------------------------------: | --------: | ---------------------: |
| Core    | off           |              5.4 / 10.2 |               6.2 / 10.8 |                                   absent |       603 |              1,931,220 |
| Core    | on            |              7.8 / 11.6 |               8.9 / 15.6 |                                   absent |       407 |              1,893,724 |
| ECS     | off           |             24.0 / 30.3 |              24.7 / 34.1 |                             30 / 40.5 ms |       602 |              2,206,188 |
| ECS     | on            |             19.9 / 29.2 |              18.3 / 45.6 |                             30 / 70.9 ms |       407 |              2,159,388 |

All four pairs retained 395,280 indices and four array vertices per edited frame, LOD off, native/resource parity between control and profiling, and successful teardown. ECS frame elapsed includes its asynchronous execution boundary; do not compare its absolute wall time directly with Core's synchronous render boundary. Core's direct mutation exclusive totals were 3.0/2.6 ms (off/on) over 30 calls. The poor ECS-on p95 remains in the report; batching and observer effects are not evidence of a stable timing improvement in this capture.

The next production investigation should isolate element comparison from Map copying/cloning under sparse edits, preserve owned immutable snapshots and omission/deletion semantics, and measure both backends within their existing paths. This report does not justify bypassing snapshots, undo contracts or subscriber updates.

## Validation

-   Tooling suite: 220/220 passed, including six new report tests (nested/recursive accounting, sparse calls, slow-frame data, provenance/completion rejection and both input formats).
-   Repository ESLint, browser typecheck and Workflow benchmark typecheck passed.
-   Browser profile parity: Chromium 4/4 and WebKit 4/4 passed (both backends, standard/detailed modes). WebKit's local host-requirement preflight was bypassed for the existing cached browser; no test/assertion was skipped.
-   Three serial benchmark captures passed, including fixture native/resource checks and report validation.
-   After #768 merged, all eight postmerge workflows passed. Published English and Chinese Workflow smoke tests passed 2/2, covering initialization, zoom, scale change, theme/state synchronization and standalone initialization. The local managed proxy required a browser certificate override; this is not a claim about public TLS configuration.
-   Normal commit hooks passed. Native-GL Jest suites were not run locally in this worktree; dependency lifecycle scripts were disabled during installation. New-PR CI results are recorded in its description.
-   No production package, public API, dependencies, lockfile or shipped Workflow entry changed. Physical GPU, presentation and end-to-end input latency remain unmeasured.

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

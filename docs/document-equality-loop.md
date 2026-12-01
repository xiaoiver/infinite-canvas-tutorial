# Compare document keys without per-call callbacks

This follows #770's attribution of sparse-edit snapshot work. Replace the key-array `every()` callbacks with indexed loops in ECS document equality and Core shallow equality. This is a small candidate optimization; end-to-end benefit must be assessed separately from the source-level callback removal.

ECS still enumerates and compares every incoming JSON node, preserves array/object and own-key checks, recurses into nested values and detects in-place edits without a version bump. Core retains its existing shallow eligibility, empty-array fallback, optional comparator/whitelist behavior and truthy comparator results. Both retain getter/comparator order, short-circuiting and original exceptions. Key enumeration, owned Map copying, cloning, tombstones, history, subscriptions and renderer algorithms are unchanged.

Core's exported history Snapshot uses the shallow helper, but direct Core Canvas mutation/render does not run that history path. The Core mixed workload remains a control; an ECS snapshot improvement is not a Core Canvas improvement.

## Qualified comparison plan

Use the same lockfile, Node/browser versions and software-rendering settings, with independent dependency links and Vite source aliases rooted in each checkout. Baseline is merged master `7d2d03c92268c129e38efc5b606b77e70ef0ef23`. Keep both checkouts clean; do not run tests, installs or edits during timed capture.

Run the existing complete Workflow benchmark with image batching enabled and both ordinary/detailed snapshot modes. Each run retains cold transition, steady overview, navigation tour and native pointer dragging at 2,400 cards/2,400 edges. Alternate six runs in baseline/candidate/candidate/baseline/baseline/candidate order. Then run the existing four-pair Core/ECS mixed edit benchmark once per source (1,000 visible primitives, ten edits/frame, 15 warmups/30 samples, text batching off/on).

In each checkout, give every output a unique path:

```bash
env -u WORKFLOW_BENCH_PROFILE BENCH_SNAPSHOT_PHASES=1 WORKFLOW_BENCH_IMAGES=1 WORKFLOW_BENCH_OUTPUT=.test-results/equality-workflow.json pnpm bench:workflow
BENCH_SNAPSHOT_PHASES=1 EDIT_PHASES_BENCH_OUTPUT=.test-results/equality-mixed.json pnpm bench:edit-phases
node scripts/commit-phase-report.mjs .test-results/equality-workflow.json .test-results/equality-workflow-report.json
node scripts/commit-phase-report.mjs .test-results/equality-mixed.json .test-results/equality-mixed-report.json
```

Use a new filename for every repeat; preserve failed or partial outputs. Reports use nearest-rank per-run percentiles. Summaries should retain each repeat, report medians of per-run summaries where useful, and not pool correlated frames or mix profiled/unprofiled timing boundaries. Ordinary means phase profiling is disabled; native GL/resource probes remain present in both modes.

ECS engine elapsed includes asynchronous waits. Snapshot exclusive time also includes iteration/bookkeeping and probe overhead; it is not pure comparison CPU time. Pointer coalescing changes captured frame counts. Core synchronous render has a different boundary. These software-rendering runs do not measure physical GPU completion, presentation, hardware FPS or end-to-end input latency. The one mixed pair per source cannot establish a stable mixed-frame timing gain.

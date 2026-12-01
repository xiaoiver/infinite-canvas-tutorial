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

## Actual comparison

All eight captures completed without discarded failures. Baseline was clean `7d2d03c92268c129e38efc5b606b77e70ef0ef23`. Candidate was clean local `40a1d18918e64b38e91f42fbc5570ac4661c1f2c`, tree `7dc213de9d191016401dc36f546a06db5fc52572`; published source commit `ec3a98e2edad25bf9c7cc4de9a9282b3587838dd` has that identical tree. The final report commit adds only documentation/raw evidence.

Both worktrees independently installed the identical frozen lockfile (SHA-256 `9f0fc1e8308a2c33892672d9121b72d335e1d32aa747f58769875fdeb3680de6`), with Node 24.22.3, pnpm 9.15.9, Playwright 1.61.1 and Chromium 149.0.7827.55 on Linux SwiftShader. Source aliases and dependency links stayed rooted in each checkout. The benchmark scripts, fixture and diagnostic entry were byte-identical between sources. No other local test, install or source edit ran during timed capture.

[All raw captures](./document-equality-loop-captures/) retain each result, native/resource counter, endpoint, frame and provenance field. Each JSONL file has a role/order/kind header, original input SHA-256 and parsed `data`. Extract `data` as JSON and use the report command above; reserialization changes the input checksum, not the measurements. Run order is encoded in filenames 01–08. Both cold transitions in each Workflow run remain present even though both are unprofiled.

Workflow drag results in milliseconds (each p50/p95 is nearest rank within its run):

| Order | Source    | Ordinary frames | Ordinary p50/p95 | Detailed frames | Detailed p50/p95 | Snapshot scan/remaining ms per call |
| ----- | --------- | --------------: | ---------------: | --------------: | ---------------: | ----------------------------------: |
| 01    | Baseline  |              29 |       9.8 / 21.7 |              34 |      13.5 / 27.5 |                               7.695 |
| 02    | Candidate |              32 |      10.7 / 19.6 |              22 |      11.3 / 18.2 |                               5.014 |
| 03    | Candidate |              40 |       3.7 / 17.3 |              34 |       9.7 / 30.9 |                               6.295 |
| 04    | Baseline  |              38 |       8.4 / 18.8 |              31 |       9.9 / 25.8 |                               6.310 |
| 05    | Baseline  |              36 |       9.3 / 19.3 |              37 |       9.4 / 20.8 |                               6.519 |
| 06    | Candidate |              35 |       9.4 / 19.8 |              35 |      10.2 / 16.6 |                               5.757 |

Every detailed drag made 21 element-snapshot commits across 20 active frames, 21 owned Map copies and 81 changed-node clones. The median of the three per-run snapshot exclusive means was **6.519 → 5.757 ms/call**, about 12% lower in these captures. This is a measured scan/remaining scope (including bookkeeping and probe overhead), not pure comparator CPU time or a runtime allocation count.

The primary ordinary drag did **not** establish a stable whole-frame improvement: the medians of per-run p50/p95 were **9.3/19.3 → 9.4/19.6 ms**. Its frame counts and completion intervals differ because input and rendering can coalesce. The low 3.7 ms candidate p50 and worse 30.9 ms detailed p95 are retained. Three repeats do not establish hardware FPS, confidence bounds or long-session behavior. Snapshot-stage savings must not be presented as an overall interaction speedup.

Other per-run-summary medians (milliseconds):

| Mode / operation         | Baseline p50/p95 | Candidate p50/p95 |
| ------------------------ | ---------------: | ----------------: |
| Ordinary cold overview   |      1.0 / 267.4 |       0.6 / 185.6 |
| Ordinary steady overview |        1.1 / 1.7 |         0.8 / 1.6 |
| Ordinary tour            |       6.4 / 62.4 |        6.7 / 57.7 |
| Detailed steady overview |        0.9 / 1.4 |         0.7 / 1.2 |
| Detailed tour            |       6.8 / 61.3 |        6.5 / 58.3 |
| Detailed drag            |       9.9 / 25.8 |       10.2 / 18.2 |

No history snapshot scopes appeared during steady overview or tours. Cold transitions are short samples, and other operations also vary with caching/scheduling and camera samples. These changes do not justify attributing cold or navigation timing shifts to this sparse-edit optimization. Medians above summarize individual runs; frames were not pooled.

Mixed results (one run per source; milliseconds):

| Backend / text batching | Baseline ordinary p50/p95 | Candidate ordinary p50/p95 | Baseline detailed p50/p95 | Candidate detailed p50/p95 | Snapshot scan/remaining ms/call B → C |
| ----------------------- | ------------------------: | -------------------------: | ------------------------: | -------------------------: | ------------------------------------: |
| Core / off              |                6.4 / 14.6 |                 6.6 / 12.5 |                6.9 / 11.3 |                 6.4 / 11.9 |                                absent |
| Core / on               |                8.4 / 15.2 |                 6.7 / 16.9 |                7.6 / 14.1 |                 8.1 / 10.1 |                                absent |
| ECS / off               |               21.1 / 28.8 |                22.8 / 32.9 |               22.6 / 36.4 |                21.9 / 42.8 |                         1.397 → 1.463 |
| ECS / on                |               21.1 / 32.1 |                23.0 / 35.7 |               21.8 / 41.4 |                21.3 / 30.6 |                         1.653 → 1.490 |

The mixed data varies in both directions, including worse ordinary ECS p95 and worse profiled ECS-off tails. Each ECS detailed pair made 30 snapshots/30 Map copies/300 clones. Core's actual Canvas path had no history scopes. No stable mixed-frame or Core Canvas timing benefit is established.

## Behavior and resource evidence

Cross-source checks passed for ordinary/profiled native work, visible counts, allocated bytes and unordered live-resource counts in every mixed pair, plus focused/overview resource snapshots and drag endpoints across all six Workflow runs. Each benchmark also retained its normal within-run parity and teardown assertions.

Workflow overview retained 2,400 visible cards/2,400 edges in a 4,801-record document, 1,525,468 buffer bytes and 68 main buffers/14 textures, plus an auxiliary buffer/five textures. Focused drags retained 36 cards/30 edges, 82,388 buffer bytes and 14 main buffers/14 textures plus the same auxiliary resources. All drags ended at `{x:17440,y:9068}` with zero connection error. Raw data retains every completed/idle frame and available submission counter.

Mixed pairs retained 1,000 visible primitives (200 of each kind), ten edits/frame, LOD off, 395,280 indices/four array vertices, and these matching native counts in both sources:

| Backend / text batching | Drawcalls | Buffer creates/deletes per edited frame | Allocated buffer bytes |
| ----------------------- | --------: | --------------------------------------: | ---------------------: |
| Core / off              |       603 |                                   0 / 0 |              1,931,220 |
| Core / on               |       407 |                                   0 / 0 |              1,893,724 |
| ECS / off               |       602 |                                 18 / 18 |              2,206,188 |
| ECS / on                |       407 |                                 10 / 10 |              2,159,388 |

## Validation and limits

-   Tooling 233/233 passed, including seven new equality-contract tests for nested unversioned mutations, property order, own keys/prototypes, arrays, getter/error ordering and Core comparator/whitelist behavior.
-   Focused ECS history/API/document/collaboration: 79/79 passed. Core history Snapshot: 6/6 passed, including application-state reuse/ownership. Local Jest reused the matching cached `canvas@3.1.0` native binding through a local module mapper; all assertions remained enabled and workspace modules resolved to candidate source. Full native-GL suites are left to exact-head CI.
-   Repository lint, browser types, mixed benchmark types and Workflow benchmark types passed. Normal commit hooks passed.
-   Chromium 6/6 and WebKit 6/6 existing profile-parity combinations passed. Cached local WebKit bypassed host preflight only; no case/assertion skipped.
-   Eight clean-source, serial captures passed all fixture assertions and report qualification. Source, lockfile, benchmark entry, browser and Node consistency were checked. No failed capture was discarded.
-   #770's eight postmerge workflows and production publishing/deployment passed. Published English/Chinese Workflow smoke passed 2/2 (initialization, zoom, scale, theme/state synchronization and standalone entry), using the local managed proxy/certificate override.
-   No cache or version-based shortcut was added. Both helpers retain their previous deep/shallow eligibility. Key arrays still exist, and source-level callback removal does not prove JIT allocation savings.
-   Hardware GPU completion, presentation, end-to-end input latency and long-session memory remain unmeasured. This candidate improves a measured Workflow snapshot stage in these runs; it does not establish a stable overall frame-time gain.

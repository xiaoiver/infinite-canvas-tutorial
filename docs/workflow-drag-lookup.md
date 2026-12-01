# Reuse Workflow drag lookups

The Workflow example rebuilds its node lookup and filters every edge whenever a
card moves. A 2,400-card / 2,400-edge document repeats that preparation even when
only one card and its attached curves change. The example now builds node and
incident-edge indexes when loading a graph. Each move reads its incident list
and resolves endpoints from that index. Self-loops occur once and parallel edges
retain the original order. The shipped graph has 1–4 incident edges per card.

The index retains the UI's live node objects. The moved endpoint comes from the
immutable movement argument, preserving the existing queued card/curve snapshot;
neighbors use their current UI positions. Scene replacement rebuilds both maps,
including when IDs are reused. Retirement clears the indexes and rejects later
loads/moves. The input Graph is not modified by indexing.

This changes lookup preparation from O(V + E) per move to O(degree), after one
O(V + E) setup. It retains O(V + E) additional index entries/references until
replacement or retirement; there is no measured JS-heap reduction claim. The ECS
edit/serialization/history path still runs normally and scans the document.

## Source and measurement

Baseline is merge `f2e114900f2593b16d5d6ffd9ca536858c1fe321`, tree
`acdd4070ef256b1a618e194a2e9e11d44b2f0896`. The measured optimized commit is local
`4c11981d02fadc022fe9e94603604a045eb62e21`, published equivalently as
[`6fa3f872`](https://github.com/xiaoiver/infinite-canvas-tutorial/commit/6fa3f8729796131c21e749f46dc681137835ff2e),
with the identical tree `8335e501337b93e25317f15aa35d3e52ee7cbbcf`. Report-only
changes follow that code commit. All ordinary captures report clean sources.

Measurements used Node 24.22.3, Chromium 149.0.7827.55, SwiftShader, a 1500×980
viewport and DPR 1. One local browser runs at a time, with no concurrent local
checks or payload preparation. The four alternating captures use the same cached dependencies in both
worktrees and exact lockfile versions for the four recently upgraded tooling
packages. The initial pilot and baseline diagnostics preceded that tooling-cache
refresh; they are retained descriptively and excluded from the matched pairs.
These are software-renderer observations, not hardware/presentation measurements.

The existing `bench:workflow` command loads 2,400 cards and 2,400 edges. Overview
has all 4,800 visible plus the selection indicator; steady overview submits zero
draws. The focused native drag has 36 cards and 30 edges visible within the 4,801
serialized scene records. It moves `node-190-5` by 60×20 CSS px and back, preserving
the existing midpoint movement, final position, rendered endpoint and teardown
assertions. Every capture also retains its cold overview, idle and time-driven
camera tour records.

[Raw evidence](workflow-drag-lookup-benchmark.jsonl) contains all five ordinary
captures, including the initial pilot, full native/frame/resource data, original
file SHA-256 fingerprints and the separate diagnostic records. After the pilot
and diagnostics, two serial pairs run before-a → after-a → before-b → after-b.
No unfavorable ordinary capture is omitted.

`elapsed` is wall time around the existing asynchronous `world.execute` boundary,
including its awaits, not pure JS CPU time. It excludes preparation before that
boundary. Percentiles use nearest rank `ceil(n*q)-1`, as in the existing driver.
All-execution quantiles include idle executions; draw-execution quantiles only
include executions with native drawcalls. Counts vary with scheduling and must
not be interpreted as a fixed-input FPS measurement.

| Capture                 | All / drawing executions | All execution p50 / p95 (ms) | Drawing execution p50 / p95 (ms) |
| ----------------------- | -----------------------: | ---------------------------: | -------------------------------: |
| pilot-before (unpaired) |                  34 / 21 |                  12.0 / 25.1 |                      17.1 / 25.1 |
| before-a                |                  34 / 21 |                  15.4 / 29.2 |                      19.3 / 29.2 |
| after-a                 |                  36 / 21 |                  14.4 / 25.6 |                      18.8 / 25.6 |
| before-b                |                  26 / 21 |                  18.2 / 24.4 |                      19.2 / 24.4 |
| after-b                 |                  39 / 21 |                  13.2 / 29.9 |                      17.4 / 29.9 |

The first pair's p95 improves and the second pair's p95 regresses. The initial
pilot also has a lower overall median than either optimized capture. Drawing
execution medians are lower in these two pairs, but the sample size and variable
scheduling do not establish a stable latency or smoothness improvement. Removing
repeated lookup work is the supported implementation result; no speedup multiplier
or new 2,400-node smoothness claim follows from these timings. The user's prior
[hardware smoothness feedback](workflow-interaction-acceptance.md) remains a
separate qualitative acceptance result.

All five captures have exactly matching target, initial/final camera, visible
counts, final position, resources, buffer allocation and all native
counters for their 21 drawing executions, in order. Each drawing execution has
four drawcalls, 12,912–12,942 submitted indices and four array vertices. Main-context
buffer allocation stays at 82,388 bytes through the focused drag. Submitted
indices include instancing and do not count unique vertices. This is not total
GPU memory. Every round trip has zero connected-port error, exact profiler-method
restoration and no probe-reported native-resource leak after real teardown.

## Diagnostics and remaining work

A separate phase-instrumented baseline attributed 168.1 ms of exclusive
synchronous wall time to `history.elements` across 21 edit commits. The existing
full-scene snapshot comparison is a larger cost than the graph lookup. This
scope includes comparison/scan/copy work; it does not isolate those operations.
Its instrumented quantiles are not compared with the ordinary captures.

A separate 125µs CDP sampling diagnostic expanded the same drag distance to 120
native pointer moves. Its retained summary labels that different workload and
sampling mode explicitly; the full CPU stream is local. Most sampled time is
idle, and much of the sampled active work is attributed to snapshot code. JIT
inlining and sampling overhead prevent treating self-sample weights as exact CPU
time or assigning all of a function's self weight to Map copying. The summary is
candidate evidence, not a performance comparison. Incremental history work needs
its own design/tests for in-place changes, snapshot ownership, tombstones,
undo/redo and collaboration notifications.

## Reproduce and validation

Use Node 24.11.1+ / pnpm 9.15.9 and the browser setup in
[the test README](../__tests__/browser/README.md). Create clean worktrees at the
baseline and published optimized code commits above, install the same lockfile
and browser in both, then run these sequentially in each worktree:

```sh
WORKFLOW_BENCH_IMAGES=1 WORKFLOW_BENCH_PROFILE=0 WORKFLOW_BENCH_OUTPUT=.test-results/lookup-ordinary.json pnpm bench:workflow
WORKFLOW_BENCH_IMAGES=1 WORKFLOW_BENCH_PROFILE=1 WORKFLOW_BENCH_OUTPUT=.test-results/lookup-phases.json pnpm bench:workflow
```

Keep phase-instrumented diagnostics separate from ordinary timings. Use
`WORKFLOW_CHROMIUM` to select the same Chromium executable in both worktrees.
The ordinary command reproduces the published workload without the temporary
120-event CPU-sampling investigation.

Local validation passed:

-   All 214 tooling tests, including three new graph cases: equality with the old
    ordered scan for every one of 2,400 nodes, self/parallel/isolated edges, live
    position references and graph replacement with reused IDs.
-   23 distinct Chromium and 23 WebKit browser cases: shipped Workflow drag/settings/
    export/scene replacement, partial-load cancellation and ownership, plus paired
    Core/ECS wheel bursts, PNG/SVG download contracts and phase-probe restoration.
    The seven Chromium Workflow cases were rerun after adding index retirement.
-   The real 2,400 → 24 replacement now continues dragging alternating neighboring
    cards, checking rendered curve endpoints at every step and complete exported
    node positions/edges afterward.
-   Browser/Workflow-benchmark TypeScript, repository zero-warning ESLint,
    changed-file formatting and the standalone production Vite build passed. The
    build retains its existing large-chunk advisory. Local WebKit skips only OS dependency preflight;
    assertions stay enabled. Native-GL unit/SSR and full clean-install CI are
    delegated to repository CI; its final status is recorded in the PR.

The Workflow UI/graph model is ECS-specific and has no Core equivalent. No Core,
ECS or webcomponent package source changes: rendering, LOD defaults, batching,
geometry, picking, history/collaboration formats and full precision exports keep
their existing implementations. Core/ECS parity is evaluated through their paired
functional contracts instead of duplicating this example UI or fabricating Core
Workflow timings. Topology changes must go through `engine.load`; in-place UI
position changes remain supported. No dependency, feature switch or package
changeset is added.

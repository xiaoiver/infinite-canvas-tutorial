# Completed native Workflow drag baseline

## Purpose and scope

The scalar comparator experiment in [#775](https://github.com/xiaoiver/infinite-canvas-tutorial/pull/775)
did not establish a real Workflow improvement. Before another runtime change,
this diagnostic gives each trusted pointer command a completed ECS state boundary.
It changes test/benchmark infrastructure only. Core and ECS production code,
Workflow's shipped entry/UI, dependencies and default replay behavior are unchanged.
There is no changeset or claimed performance improvement.

The driver loads 2400 cards and 2400 edges (4801 document records), uses the real
Fit/focus-flow button and drags a connected card out and back in 20 fixed native
pointer moves. It awaits each completed update before issuing the next command.
This is **serialized edit-cost measurement**, not continuous-pointer responsiveness,
FPS, GPU completion or physical presentation latency. It does not reproduce the
old unpaced benchmark's camera or input scheduling, so its numbers must not be
compared with that benchmark as a before/after speedup.

## Completion and correctness contract

The expected position comes independently from the trusted pointer's actual CSS
coordinates, the pointer-down origin and camera zoom. Completion reads the real
ECS `GlobalTransform` and `ComputedCamera`, not the UI/document position. ECS
component values are copied before reading another component. A document update
alone cannot satisfy completion while derived node/camera state is stale.

The replay is armed before dispatching input. It retains pre-input executions and
whole executions that straddle receipt; it cannot silently lose work already in
flight when native input arrives. Pre-input frames are reported separately and
excluded from the post-receipt engine total. Straddled executions, when present,
include their entire elapsed duration and are explicitly labelled. These six
captures happened to contain none; unit tests exercise that boundary. Armed waits
have a bounded frame budget, cancellation and ownership across disposal/rearming.

Every command checks the delivered trusted pointer identity/buttons, expected
node/camera state, a positive native submission, stable document count and a
**nonempty** set of affected connections with endpoints matching actual ports.
The old generic target could be outside the first six sampled connections; an
empty filtered set could vacuously report zero endpoint error. This new protocol
selects a connected target and requires nonempty evidence without changing the
legacy benchmark's historical workload.

Synthetic input is rejected without changing document data. Each round checks
WebGL error queues at its boundaries, returns the card and camera to their origin,
checks page errors, cancels a pending no-input request, restores diagnostic
methods/listeners, rejects requests after retirement and verifies that engine
frames stop and tracked native resources are released. Profiled rounds require
exactly one `history.elements` call per command; ordinary rounds reject hidden
phase probes. The standalone qualifier rejects stale ECS state, empty endpoint
samples, missing draws, bad clocks, synthetic/incomplete captures, dirty source,
pre-input history work and mixed profiling data.

## Reproducible source and environment

Base: #775 merge `de3c8e2ff93a0460f6823fb635406464d79e95c9`.
The clean measured local source is `c587229854e30ef8120628a39a704d99bc867054`;
public source [102d49352003deccd3f97843563356f688425b92](https://github.com/xiaoiver/infinite-canvas-tutorial/commit/102d49352003deccd3f97843563356f688425b92)
has the identical tree `5960f9b3bce6f5243a628cfa95173edbc2ea9d96`.
The reporting commit additionally formats the diagnostic code. Normalized
TypeScript ASTs (ignoring added parentheses) match for all 12 changed TS/MJS files;
formatted source was revalidated. Captures keep the original measured source IDs.

Node 24.22.3, pnpm 9.15.9, Playwright 1.61.1, Chromium 149.0.7827.55,
Linux software WebGL with the existing Workflow launch settings. Frozen lockfile
SHA-256: `133a00d18580e4acdd9599ca1f2e0117691d00c8e96d9186b479f9a852f422cd`.
Outer viewport 1500×980, actual canvas 1148×914, DPR 1, image batching enabled.
The focus-flow camera has zoom 0.7482566248256625 and **6 actually visible cards,
6 edges and 1 other renderable**; the complete 4801-record document remains loaded.
This is not a 2400-visible-node rendering stress test.

Three fresh benchmark processes run serially, each with ordinary then separately
profiled fresh pages. There were no failed/discarded controlled captures: six
rounds, 120 commands. No local tests, installs, builds, source edits or other
benchmark ran during these captures. A legacy default-mode control ran afterward.

Install scripts were disabled locally; the Core unit configuration reused the
matching cached canvas@3.1.0 binding. Browser runs skipped host-library preflight
only, not selected assertions. Software-browser results do not characterize a
physical device, production scheduling, WebGPU or total GPU memory.

## Results

Milliseconds; nearest-rank p50/p95 (`ceil(n*p)-1`), 20 commands per row. Engine is
whole `world.execute` wall elapsed after receipt, excluding state-observation time.
Here every command completed in one post-receipt execution. Idle/pre-input work
is retained in the archive rather than pooled into command costs.

| Run / mode | Captured / pre-input frames | Engine p50 / p95 | Input receipt to completion p50 / p95 | Observation p50 / p95 | Snapshot exclusive p50 / p95 |
| ---------- | --------------------------- | ---------------- | ------------------------------------- | --------------------- | ---------------------------- |
| 1 ordinary | 28 / 8                      | 10.0 / 24.8      | 10.4 / 25.2                           | 1.0 / 6.4             | —                            |
| 1 profiled | 26 / 6                      | 8.9 / 21.4       | 11.7 / 22.1                           | 0.9 / 2.8             | 3.7 / 9.1                    |
| 2 ordinary | 28 / 8                      | 12.0 / 16.7      | 12.4 / 17.4                           | 1.3 / 2.0             | —                            |
| 2 profiled | 26 / 6                      | 11.2 / 18.5      | 11.6 / 19.0                           | 0.9 / 1.7             | 3.9 / 8.2                    |
| 3 ordinary | 27 / 7                      | 7.7 / 20.0       | 8.0 / 20.6                            | 0.9 / 2.5             | —                            |
| 3 profiled | 24 / 4                      | 10.2 / 15.4      | 10.8 / 16.7                           | 1.0 / 2.4             | 4.3 / 7.7                    |

Ordinary median-of-run p50/p95 is 10.0/20.0 ms. Probe overhead, JIT/GC and host
variation prevent attributing ordinary/profiled differences to an optimization.
Observation includes diagnostic state/connection reads outside engine timing;
it still affects subsequent scheduling. Input-to-completion begins at receipt,
not OS event generation, and ends before physical presentation.

Each profiled round records 20 snapshot scans, 20 Map copies and 120 changed-node
clones: one scan/copy and six clones per command. Snapshot exclusive time excludes
separately wrapped Map copying and cloning but includes comparison, traversal,
bookkeeping and instrumentation. This identifies a scope to investigate, not
proof that comparison alone is the bottleneck or that an unsafe version/identity
shortcut is valid. Any runtime follow-up must preserve mutable/nested data,
own-key, history and collaboration contracts and evaluate Core and ECS together.

Every round's 20 post-receipt executions have the same native totals:
80 drawcalls, 79230 indices, 80 array vertices, 100 buffer uploads / 385552 bytes,
and 40 uniform uploads / 7680 bytes. Per command: four drawcalls, 3792–4062 indices,
four array vertices, five buffer uploads / 18464–19760 bytes and two uniform
uploads / 384 bytes. There are zero buffer creates/deletes/storage allocations.
Logical allocated buffer bytes remain 25172 before/after. Both tracked resource
maps remain unchanged within each round (15 buffers across two contexts); all
tracked resources are released on teardown. Logical bytes are not total GPU memory.

The separate legacy unprofiled default control completed full overview (2400
visible cards/2400 edges), time-driven tour, focus drag (36 cards/30 edges) and
teardown. Its timing and endpoint-sampling limitations remain separate; it is a
compatibility check, not an A/B baseline for this protocol.

## Validation

-   Full zero-warning ESLint and browser, benchmark and Workflow TypeScript projects.
-   31 focused protocol/Core snapshot unit tests, including 10 new completed-drag cases.
-   249 tooling tests, including six independent qualifier cases.
-   Chromium and WebKit: 14 selected camera replay, shared Core/ECS edit-phase and new
    Workflow cases per browser; another eight-case selection checks shared native
    wheel bursts and the new protocol. Overlapping new cases are not extra distinct tests.
-   Legacy trusted Workflow wheel: one case per browser. The final formatted source
    also reran both new Workflow modes in both browsers (2+2 passing).
-   Three complete 2400-node controlled benchmark processes and one complete legacy
    default-mode 2400-node process. Every selected assertion passed.
-   Standalone shipped Workflow production build; diagnostic mode markers are absent
    from emitted JS. The normal large-chunk size warning remains.

An initial local verification command named a nonexistent `Snapshot.spec.ts`;
its three real protocol suites passed and its missing-path suite failed before
running. The corrected command uses `core-history-snapshot.spec.ts` and passes
31/31. Both logs are retained. This was a command error, not a failing repository
assertion. Full native-GL, packed-package and repository-wide CI are separate
checks; their status must be read on the current PR head.

## Reproduce and inspect

```sh
pnpm exec playwright test -c playwright.workflow-completed-drag-bench.config.ts
# Optionally: WORKFLOW_DRAG_COUNT=24, WORKFLOW_DRAG_OUTPUT_DIR=<fresh directory>
node scripts/summarize-workflow-completed-drag.mjs \
  .test-results/workflow-completed-drag-ordinary.json
```

The [audit JSON](./workflow-completed-drag-audit.json) contains all six summaries,
source mapping and input/archive SHA-256 hashes. The deterministic
[JSONL gzip archive](./workflow-completed-drag-captures.jsonl.gz) contains all raw
controlled captures, the complete separate legacy control and validation logs.
Each `controlled` line has `{kind,run,mode,data}`; write its `data` object to a JSON
file and run the summarizer above. Do not combine pre-input frames, probe modes,
legacy workloads or different browser versions into one timing distribution.

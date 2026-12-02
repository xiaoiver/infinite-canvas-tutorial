# Workflow after the SDF and security merges

## Decision

Keep #774 experimental. Its mixed-paint allocation reduction remains valid for
its recorded source, but neither that experiment nor the new Workflow captures
establish a stable interaction-time improvement. The shipped 2400-node goal was
already reported smooth on the user's computer; these software-renderer results
do not overturn that report or certify hardware FPS.

This follow-up measures master after #773 and #772. In particular, the old
remaining-allocation observation attributed to SDFText must not be carried over
as a current Workflow bottleneck: both current master and the paint experiment
create/delete **zero buffers during the focused drag**. No production code,
benchmark protocol, dependency, runtime switch or CI threshold is changed here.

## Source and protocol

Measured on 2026-12-02. Baseline master is
`ae08ecbea4fe2799e15090e0493aafad397f456a`, tree
`ee6cd72ea66ef2120b2c293902213c33b3bda9b7`. Candidate local merge
`9b4377bbd1a0deac0320e4e3e1092fd139808af1` has tree
`0357ee2cea29ed436ef9f91d671ec42120689b99`; public source commit
[`317c082c0453d3bb494469fbd20ef4d3c7bf989b`](https://github.com/xiaoiver/infinite-canvas-tutorial/commit/317c082c0453d3bb494469fbd20ef4d3c7bf989b)
has that identical tree. It combines #774's renderer source with the exact same
master. All eight captures have `dirty: false`. The reporting commit changes no
measured runtime source.

Node 24.22.3; Chromium 149.0.7827.55 with the existing headless SwiftShader
configuration; DPR 1; outer viewport 1500 × 980, canvas 1148 × 914. Cached frozen
workspace dependencies and the existing browser cache were reused. There was no
fresh dependency installation or profiling in the ordinary captures. Browser
host-library preflight alone was skipped; assertions remained enabled.

The existing `workflow-navigation.bench.spec.ts` is used unchanged, with image
batching enabled. Each fresh page loads **2400 cards + 2400 edges**, visits the
all-visible overview, collects 30 steady frames after five warmups, runs the
existing time-driven camera tour, and performs the same trusted out-and-back
20-step pointer drag. At readable drag zoom, actual visibility is **36 cards +
30 edges**, not 2400 visible cards. It checks camera settlement, movement,
selection, final position, connection endpoints, GL errors and real teardown.

Runs were serial: baseline navigation 1/2, baseline continuous 1/2, baseline
phase diagnostic, candidate navigation 1/2, candidate phase diagnostic. No other
local tests overlapped these captures. This is a small blocked-order diagnostic,
not randomized statistical evidence. Time-driven tours and trusted input may
produce different frame counts; do not claim frame-by-frame native parity or
compare aggregate totals as if identical completed frames were sampled.

## Ordinary navigation results

Engine execution wall elapsed, milliseconds; p50/p95 use sorted
`ceil(n * p) - 1` (zero-based), recomputed from the archived frame arrays. These are not sampled CPU usage,
GPU-completion times or physical presentation measurements. All executions
include idle preparation frames; rendered-only rows disclose that distinction.

| Source/run  | Idle p50 / p95 | Tour frames; p50 / p95 | Drag all frames; p50 / p95 | Drag rendered frames; p50 / p95 |
| ----------- | -------------- | ---------------------- | -------------------------- | ------------------------------- |
| Baseline 1  | 0.7 / 1.5      | 115; 5.2 / 63.5        | 37; 8.5 / 15.6             | 20; 11.6 / 15.6                 |
| Baseline 2  | 0.9 / 1.2      | 122; 7.4 / 56.0        | 37; 8.2 / 20.9             | 20; 11.6 / 20.9                 |
| Candidate 1 | 0.8 / 1.3      | 115; 5.2 / 69.8        | 38; 9.1 / 19.7             | 20; 14.2 / 19.7                 |
| Candidate 2 | 1.4 / 2.3      | 130; 6.9 / 58.2        | 41; 8.8 / 16.3             | 21; 12.8 / 17.4                 |

All four idle captures submit zero draws, indices, uploads and buffer
creates/deletes. Every drag capture has zero buffer creates/deletes, four
native drawcalls and four array vertices on rendered frames, with 12912–12942
submitted indices. The usual geometry-changing drag frames have five buffer
uploads, 61376–61520 uploaded bytes and two uniform uploads/384 bytes. Candidate
2 additionally has a rendered frame with only two uploads/384 bytes, so its 21
rendered frames cannot be treated as 21 identical drag updates. All idle and
rendered frame observations are retained.

Both source versions already avoid allocation churn in this
application; here “baseline/candidate” both refer to the **ECS Workflow**, not a
Core-versus-ECS result. Baseline drag main-context ownership is 14 buffers/14
textures, plus the auxiliary context's one buffer/five textures. Actual resource
maps, logical buffer storage, camera and GL observations are in the captures;
logical buffer bytes are not total GPU memory. All eight benchmark runs pass
real teardown without probe-reported leaks. The two continuous runs also check
strict original-document equality.

Candidate drag medians are higher in both ordinary runs; p95 changes direction.
The controls vary too. These observations do not establish a causal regression,
but they do not justify merging #774 as a Workflow speedup. Allocation counts
alone would have predicted a benefit that this current workload does not show.

## Separate diagnostics and next investigation

The optional phase wrappers run in dedicated pages, outside the ordinary table.
Mean exclusive milliseconds over their own drag captures:

| Scope                    | Baseline (24 executions) | Candidate (34 executions) |
| ------------------------ | ------------------------ | ------------------------- |
| `history.elements`       | 4.754                    | 4.150                     |
| `edit.nodes`             | 1.250                    | 0.968                     |
| `batch.plan`             | 1.162                    | 1.068                     |
| `drawcall.SDF`           | 0.362                    | 0.321                     |
| `batch.submit` exclusive | 0.017                    | 0.012                     |

Scope definitions are the existing `framePhaseProbe` and `ecsCommitStages`;
exclusive batch submission excludes its wrapped drawcall children. Different
execution counts, probe overhead and different frame scheduling prevent using
these numbers as a candidate speedup. The largest named scope in both captures
is `Snapshot.maybeCreateElementsSnapshot`, not buffer replacement. That method
must still detect in-place mutations and omitted/deleted IDs; replacing its
value checks with version or object-identity assumptions would violate the
current history contract.

The next useful experiment is therefore a qualified history-snapshot comparison
on a controlled drag sequence, with separate checks for mutable nested values,
ownership, no-op edits, tombstones, undo/redo and collaboration. Keep Core's
existing document behavior as a paired contract even though this application is
ECS. Do not add a new renderer cache solely to chase the old allocation count.

The two **baseline-only** continuous-wheel captures retain the unchanged
40-command/16 ms host cadence, two in/out rounds, trusted delta sums and
completed-prefix checks. Browser receipt coalesces each 40-command gesture into
22–24 events. Their first zoom-in engine p50/p95 are 16.0/70.2 and 19.1/67.3 ms;
warm zoom-in outside-engine-gap p95 is 1087.3 and 990.9 ms. Every gesture reaches
the requested final camera and both teardowns/documents pass. These large gaps
are outside measured engine execution and cannot be called engine CPU cost or
GPU execution without further evidence. There is no candidate continuous run,
no hardware claim and no comparison with historical browser versions.

## Captures and reproduction

[`workflow-postmerge-captures.jsonl.gz`](./workflow-postmerge-captures.jsonl.gz)
contains all eight complete records, named in execution order. Each JSONL record
has `name`, `originalSha256` of the original unmodified pretty JSON file and
`capture` containing every parsed observation. Whitespace compaction changes no
values. Archive SHA-256:
`a4a1541443face2c307b5a961adee69d5c2e201256c935a030eeee72d232062f`.
The gzip timestamp is zero for reproducibility. Use the existing continuous
summarizer on an extracted `capture`; navigation fields remain the unchanged
driver schema.

```sh
# Run serially, from clean committed source; use a fresh output per run.
WORKFLOW_BENCH_IMAGES=1 WORKFLOW_BENCH_PROFILE=0 WORKFLOW_BENCH_OUTPUT=.test-results/navigation.json pnpm bench:workflow
WORKFLOW_CONTINUOUS_OUTPUT_DIR=.test-results/continuous pnpm bench:workflow-continuous
# Dedicated diagnostic; never pool it into ordinary timing:
WORKFLOW_BENCH_IMAGES=1 WORKFLOW_BENCH_PROFILE=1 WORKFLOW_BENCH_OUTPUT=.test-results/profile.json pnpm bench:workflow
```

The ordinary source protocol remains unchanged. Core/ECS shared fixed/transient
camera replay, mixed wheel bursts/clamp reversal, paint geometry and SDF resource
contracts, plus the real 2400-node Workflow interaction/export/replacement case,
passed on the combined tree: **19/19 Chromium + 19/19 WebKit**, with no case skipped. Related ECS history/geometry/SDF tests passed **170/170** across seven suites using the matching cached canvas@3.1.0. Browser and benchmark TypeScript checks passed. Final-head CI is recorded in #774; earlier 34/34 checks belong to its prior head and must not be relabeled as checks on this merge/report follow-up. No new dependency, production
optimization, changeset or deployment is added by this report.

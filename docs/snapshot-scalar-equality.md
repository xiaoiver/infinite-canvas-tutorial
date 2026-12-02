# Scalar equality: synthetic gains did not qualify on Workflow

## Decision and final scope

The candidate tested unchanged property values directly inside ECS document
equality before calling the recursive comparator. It preserved the own-key check,
read each value once and retained deep comparisons for unequal references. Core's
existing shallow comparator already has a direct value check; its different
comparator/fallback/getter semantics were deliberately preserved.

**The production candidate and its changeset have been withdrawn.** Final Core
and ECS runtime source is identical to the #774 merge baseline. This change keeps
only a reproducible comparator diagnostic, an additional equality-contract test
and the complete results. Synthetic comparator timings do not justify shipping a
change without a verified target-workload benefit. The observed slower results
below are not a causal-regression proof, but they do not establish a useful
Workflow improvement either.

The [previous postmerge report](./workflow-postmerge-baseline.md) identified
history snapshot comparison as a substantial named scope. This experiment checks
a narrow hypothesis without adding caches, version shortcuts, changed-ID hints
or assumptions about immutable caller data. Existing nested mutation, ownership,
missing-key, tombstone, undo/redo and collaboration contracts remain intact.

## Source and environment

Baseline: `bfe79a5926f08d154f858b9be3a96399149e9f07`, tree
`6ef5ad32bea4124c1d95f8ff290ce752eeb6808c`.
Candidate measured local source:
`6ef309241dbc5f5c7276c03517717815f4cd7bad`, tree
`2d76a1ff13659ae5936fe9777fe9709b1f0ebd1a`; public source
[`634e6e79b296152065473d1622c3fe522f06f69b`](https://github.com/xiaoiver/infinite-canvas-tutorial/commit/634e6e79b296152065473d1622c3fe522f06f69b)
has that identical tree. The later reporting commit restores the baseline
comparator and removes the candidate changeset. The historical candidate stays
available to reproduce its measurements; it is not the final runtime behavior.

Node 24.22.3, pnpm 9.15.9, TypeScript 5.8.3, Playwright 1.61.1,
Chromium 149.0.7827.55 on Linux with the existing SwiftShader launch settings.
Independent dependency links were installed from the same frozen lockfile
(SHA-256 `133a00d18580e4acdd9599ca1f2e0117691d00c8e96d9186b479f9a852f422cd`).
Install scripts were disabled locally; focused native-canvas tests used the
matching cached canvas@3.1.0 binding. Browser runs skipped host-library preflight
only; no selected browser assertion was skipped. Full native-GL/package builds
belong to exact-head CI.

Every measured source was clean. No other local test, install, profiler or source
edit overlapped timed capture. Existing Workflow/mixed drivers, fixtures,
application entry and graph plus the lockfile were byte-identical across the two
checkouts, with hashes retained in the archive's manifest. There were no failed
or discarded benchmark runs. Do not combine results with earlier browser versions
or with #774's different feature cohorts.

## Synthetic comparator diagnostic

`node scripts/document-equality.bench.mjs --ref <commit>` transpiles only the
specified commit's comparator with the same TypeScript settings. It compares
4801 synthetic JSON records against separately cloned values. The three cases
are unchanged records, reordered top-level keys and one nested edit without a
version bump. This is not a captured Workflow document or engine frame.

Each fresh process has 50 warmup scans and 100 measured scans per case. All
matches must equal the expected count on every scan, including warmups. The
4801-record dataset hash, compiler/source hashes, source/harness HEAD/tree/dirty
state, Node version and all 1800 measured scan durations are retained. Six runs
use baseline/candidate/candidate/baseline/baseline/candidate order.

Milliseconds, per-run p50/p95 using sorted `ceil(n*p)-1` (zero-based):

| Order | Source    | Unchanged     | Reordered keys | Nested unversioned edit |
| ----- | --------- | ------------- | -------------- | ----------------------- |
| 1     | Baseline  | 5.870 / 6.572 | 5.934 / 6.506  | 5.839 / 6.784           |
| 2     | Candidate | 5.609 / 6.092 | 5.797 / 6.499  | 5.873 / 6.796           |
| 3     | Candidate | 6.485 / 8.990 | 6.176 / 8.471  | 5.758 / 6.917           |
| 4     | Baseline  | 6.348 / 7.602 | 6.650 / 12.687 | 6.358 / 7.545           |
| 5     | Baseline  | 6.484 / 7.679 | 6.986 / 8.131  | 7.058 / 8.206           |
| 6     | Candidate | 5.577 / 7.123 | 5.770 / 6.475  | 5.892 / 7.873           |

Medians of the three per-run p50/p95 values:

| Case           | Baseline      | Candidate     |
| -------------- | ------------- | ------------- |
| Unchanged      | 6.348 / 7.602 | 5.609 / 7.123 |
| Reordered keys | 6.650 / 8.131 | 5.797 / 6.499 |
| Nested edit    | 6.358 / 7.545 | 5.873 / 6.917 |

The slower third candidate and adverse tails remain present. Three process
repeats are a diagnostic, not confidence bounds. The synthetic record layout,
compiler/JIT, host conditions and allocation/GC can differ from the application.
Source-level recursive calls removed are not a measured count of JIT calls or
runtime allocations.

## Real Workflow comparison

The unchanged driver loads 2400 cards/2400 edges, uses the real overview/tour
controls and trusted out-and-back pointer drag, and validates camera settlement,
selection, endpoints and teardown. Each run includes both ordinary and separately
profiled modes (`BENCH_SNAPSHOT_PHASES=1`), with image batching enabled. Source
order is baseline/candidate/candidate/baseline/baseline/candidate. Outer viewport
1500×980, actual canvas 1148×914, DPR 1. Overview has 2400 visible cards/2400
edges. Focused dragging has **36 visible cards/30 edges** in the full document.

Engine wall elapsed in milliseconds, not sampled CPU usage, GPU completion or
physical presentation. The existing report adapter uses nearest-rank percentiles.
All-frame samples include idle/preparation executions; rendered-only samples are
shown as well because pointer coalescing changes the idle share.

| Order/source | Ordinary frames; p50/p95 | Rendered frames; p50/p95 | Profiled frames; p50/p95 | Snapshot exclusive ms/call |
| ------------ | ------------------------ | ------------------------ | ------------------------ | -------------------------- |
| 1 Baseline   | 34; 8.6 / 16.1           | 20; 10.6 / 16.1          | 35; 10.5 / 26.1          | 6.086                      |
| 2 Candidate  | 22; 10.5 / 16.1          | 20; 11.2 / 16.1          | 24; 9.2 / 19.5           | 4.890                      |
| 3 Candidate  | 22; 8.7 / 17.9           | 20; 8.8 / 17.9           | 37; 8.9 / 20.2           | 6.114                      |
| 4 Baseline   | 33; 8.2 / 17.8           | 20; 10.8 / 17.8          | 22; 8.6 / 17.4           | 5.005                      |
| 5 Baseline   | 26; 11.0 / 16.8          | 20; 12.1 / 16.8          | 35; 8.5 / 16.7           | 4.738                      |
| 6 Candidate  | 26; 11.7 / 17.4          | 21; 12.1 / 17.4          | 23; 11.4 / 20.0          | 5.881                      |

The medians of per-run ordinary p50/p95 are **8.6/16.8 → 10.5/17.4 ms**;
rendered-only medians are **10.8/16.8 → 11.2/17.4 ms**. The median of the three
snapshot exclusive means is **5.005 → 5.881 ms/call**. The favorable second
candidate's ordinary median and first candidate's snapshot result are retained;
they do not establish a repeatable target-workload benefit.

Snapshot exclusive time excludes the wrapped Map copying and changed-node
cloning, but still includes comparison, scanning/bookkeeping and probe overhead.
Every profiled drag records 21 snapshot calls, 21 owned Map copies and 81
changed-node clones. These are instrumented observations, not ordinary timings.
Do not pool correlated frames or treat different completed-frame distributions
as identical input-to-frame work. The candidate may change JIT behavior; these
samples alone do not identify the cause of the observed timing differences.

Every focused/overview start state, camera, logical buffer bytes and unordered
resource map matches across all six runs. Final dragged positions match and
connection error is zero. Drag frames allocate/delete zero buffers in both
sources. Rendered frames issue four drawcalls, 12912–12942 indices and four array
vertices. Upload observations include two/five calls and 384/61376/61520 bytes;
uniform uploads remain two/384 bytes. The complete idle, transition, tour and
drag observations remain archived. Logical buffer bytes are not total GPU memory.

## Shared Core/ECS mixed control

One complete existing edit-phase capture per source, 1000 actually visible
primitives (200 per type), ten edits/frame, 15 warmups/30 samples, grouped order,
960×640 canvas, DPR 1. Text batching off/on is explicit; LOD remains off. Each
capture has ordinary controls and separate snapshot-phase samples. One mixed
pair cannot establish stable timing gains; unchanged Core also varies. Table
percentiles are recomputed from raw ordinary/profiled CPU samples with the same
nearest-rank rule, rather than mixing the driver's legacy summary fields with
the report adapter.

| Backend / text batching | Ordinary B p50/p95 | Ordinary C p50/p95 | Profiled B p50/p95 | Profiled C p50/p95 | Snapshot ms/call B → C |
| ----------------------- | ------------------ | ------------------ | ------------------ | ------------------ | ---------------------- |
| Core off                | 6.5 / 15.0         | 5.0 / 10.0         | 6.9 / 13.3         | 5.8 / 10.4         | absent                 |
| Core on                 | 6.7 / 10.1         | 6.9 / 10.4         | 6.4 / 12.6         | 7.6 / 11.4         | absent                 |
| ECS off                 | 18.6 / 30.7        | 20.5 / 25.8        | 21.4 / 28.3        | 20.6 / 30.5        | 1.407 → 1.363          |
| ECS on                  | 18.5 / 24.7        | 21.2 / 35.8        | 17.4 / 31.6        | 19.1 / 30.7        | 1.623 → 1.393          |

The mixed on/off snapshot scopes look better, while ordinary ECS medians and the
on-mode tail get worse. Core's direct Canvas path does not exercise its history
snapshot; it is a renderer control, not proof of a Core history speedup. Each ECS
profiled row records 30 snapshots/30 Map copies/300 clones.

Cross-source **every-frame native counters**, actual visibility, resource maps
and logical allocation sizes match, including ordinary and profiled modes:

| Backend / text batching | Drawcalls | Creates/deletes | Uploads/bytes | Logical buffer bytes |
| ----------------------- | --------- | --------------- | ------------- | -------------------- |
| Core off                | 603       | 0/0             | 11/1456       | 1931220              |
| Core on                 | 407       | 0/0             | 11/1456       | 1893724              |
| ECS off                 | 602       | 8/8             | 17/2512       | 2206188              |
| ECS on                  | 407       | 0/0             | 9/1312        | 2159388              |

All rows submit 395280 indices/four array vertices. Full resource maps are in the
audit. All benchmark teardowns and existing pixel/profile-parity assertions pass.
These counters show no renderer work reduction from the candidate.

## Validation, evidence and next boundary

Candidate checks passed: ECS related tests 170/170, Core Snapshot 6/6, tooling
243/243 (including the new getter/membership regression), full zero-warning
ESLint and browser/mixed/Workflow TypeScript. Chromium passed 12/12 including
owning-canvas undo/redo, Yjs/Loro edits/deletion/late joining, paired Core/ECS phase
contracts and the 2400-node Workflow/export/replacement case. WebKit passed 7/7
selected cases (six paired phase contracts plus Workflow); its existing allowlist
does not select the five Chromium lifecycle/collaboration cases. No selected case
or assertion was skipped. Core's shallow helper and six history tests preserve
its distinct version and getter/comparator contracts.

After restoring the comparator, ECS related tests **170/170**, Core Snapshot
**6/6** and tooling **243/243** pass again. The PR records exact-head CI. The #774 merge baseline itself
passed 34/34 postmerge checks and automatic publishing/production deployment.
No manual deployment was triggered by this experiment. This report does not
claim successful live-site WebGL interaction or hardware-GPU measurements.

[`snapshot-scalar-audit.json`](./snapshot-scalar-audit.json) holds the state/native
qualification and summaries. [`snapshot-scalar-captures.jsonl.gz`](./snapshot-scalar-captures.jsonl.gz)
contains all 14 complete raw captures plus the eight-run browser manifest,
with original input SHA-256 values and source mappings. Gzip timestamp is zero;
archive SHA-256 is
`5cbed87dabaefae66282100fc60db21e360e77bc0943b042b46d8407a5d79a74`.
Each capture JSONL record has `name`, `kind`, `originalSha256` and parsed `data`; the final
manifest record is protocol metadata. Reserialization changes whitespace/hash,
not recorded values. Extract `data` and use the existing `commit-phase-report.mjs`
for browser captures; synthetic summaries are in the new driver.

```sh
# Separate fresh processes, serially, with the same committed harness/dependencies:
node scripts/document-equality.bench.mjs --ref bfe79a5926f08d154f858b9be3a96399149e9f07 --output .test-results/base.json
node scripts/document-equality.bench.mjs --ref 634e6e79b296152065473d1622c3fe522f06f69b --output .test-results/candidate.json
# Repeat in B/C/C/B/B/C order. For real browser comparison, use clean worktrees:
BENCH_SNAPSHOT_PHASES=1 WORKFLOW_BENCH_IMAGES=1 WORKFLOW_BENCH_OUTPUT=.test-results/workflow.json pnpm bench:workflow
BENCH_SNAPSHOT_PHASES=1 EDIT_PHASES_BENCH_OUTPUT=.test-results/mixed.json pnpm bench:edit-phases
node scripts/commit-phase-report.mjs .test-results/workflow.json .test-results/workflow-report.json
```

Keep the current production comparator. A future proposal should first show a
repeatable benefit on the actual sparse-edit snapshot boundary, retain observable
getter/own-key semantics and compare ordinary rendered frames separately from
idle/preparation frames. Mutable nested values and omitted IDs still require
correct detection; an unchecked version/identity shortcut is not a substitute.
The user's already-smooth 2400-node manual result remains the practical acceptance
report for that machine. No hardware FPS, GPU completion, long-session memory
improvement or stable whole-frame speedup is established here.

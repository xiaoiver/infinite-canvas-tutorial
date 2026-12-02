# Snapshot Map traversal: no qualified Workflow gain

## Decision

The candidate replaced the incoming `for (const [id, node] of map)` traversal with
`map.forEach((node, id) => ...)` in both Core and ECS Snapshot helpers. Comparison,
Map copying, cloning, omission handling, order and history boundaries were unchanged.
The aim was to test traversal overhead while retaining the complete document scan.
Avoiding entry destructuring in source is **not a measured allocation reduction**;
the engine may optimize either form. No heap-allocation count was collected.

**The runtime candidate and its changeset are withdrawn.** Ordinary median-of-run
p50 improves slightly, but p95 worsens, one candidate's ordinary median worsens,
and profiled snapshot tails also worsen. These small repeated measurements do
not prove a causal regression, but do not establish a stable useful benefit.
Final Core/ECS runtime blobs are byte-identical to the #776 merge baseline.
Only two Map-key/ownership regressions and the complete evidence remain.

This follows the [completed-drag protocol](./workflow-completed-drag.md). It uses
an actual 2400-card/2400-edge Workflow document, 4801 records in total. The measured
focus-flow view contains **6 visible cards, 6 edges and one other renderable**.
This is a full-document snapshot workload, not 2400 simultaneously visible cards.
The existing Core Canvas does not instantiate this Snapshot helper; its browser
edit/render checks are controls, not claimed performance beneficiaries. See the
[backend contract note](./snapshot-membership-pass.md).

## Source, workload and environment

| Source            | Measured commit                                                                                                                                  | Tree                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ |
| Baseline          | `f095c3996b1beca3e50032623b5d13e75d863105` (#776 merge)                                                                                          | `21b43f7bd067fd3d5f0b1be26e12dcfc2c96cdcc` |
| Candidate, local  | `e94d13fff863e042a735f12a5b6861758096dded`                                                                                                       | `22c677e8b170b7c890722be2fe448766db8261b2` |
| Candidate, public | [c5acb49c247a326c01bd83f17a32007bfaf6c75a](https://github.com/xiaoiver/infinite-canvas-tutorial/commit/c5acb49c247a326c01bd83f17a32007bfaf6c75a) | identical to local candidate               |

Both measured source trees are clean. The driver, qualifier, common browser
fixture, Workflow diagnostic entry and frozen lockfile are byte-identical across
sources; hashes are in the audit. The final reporting commit restores both runtime
files and removes the candidate changeset without rewriting the measured history.

Node 24.22.3, pnpm 9.15.9, TypeScript 5.8.3, Playwright 1.61.1,
Chromium 149.0.7827.55, Linux software WebGL with the existing launch settings.
Viewport 1500×980, actual canvas 1148×914, DPR 1, image batching enabled. Frozen
lock SHA-256: `133a00d18580e4acdd9599ca1f2e0117691d00c8e96d9186b479f9a852f422cd`.
Native hardware GPU, WebGPU, the user's computer and physical presentation are
not measured.

The predeclared order is baseline/candidate/candidate/baseline/baseline/candidate.
Each process uses fresh ordinary then separately profiled pages. Each page moves
the same connected card out and back with 20 fixed trusted pointer commands,
awaiting actual ECS node/camera completion after each input. Three repeats per
source give twelve complete captures and 240 commands, with zero failed or
discarded benchmark captures. No install, build, test, profiler or source edit
ran concurrently with measurement. Preparation/functional runs are not included
in timing distributions. All twelve captures requalify independently, and their
initial camera, canvas, target, visibility, native totals and resource maps match.

## Complete results

Milliseconds; nearest-rank p50/p95 (`ceil(n*p)-1`), 20 commands in each mode/row.
Engine elapsed is whole async `world.execute` wall time after input receipt,
not sampled CPU utilization, continuous dragging FPS or GPU/presentation latency.
Pre-input executions are retained and excluded from these command distributions.
All commands match in one post-receipt execution. The archive contains 302 total
executions: 240 post-receipt and 62 pre-input; no execution straddled receipt in
these captures. The protocol's straddled-case handling is covered by existing tests.

| Order / source | Ordinary engine p50 / p95 | Profiled engine p50 / p95 | Snapshot exclusive p50 / p95 | Ordinary captured / pre-input frames | Profiled captured / pre-input frames |
| -------------- | ------------------------- | ------------------------- | ---------------------------- | ------------------------------------ | ------------------------------------ |
| 1 baseline     | 11.1 / 15.3               | 10.8 / 20.2               | 4.8 / 9.9                    | 24 / 4                               | 25 / 5                               |
| 2 candidate    | 12.4 / 19.0               | 9.9 / 19.1                | 3.8 / 9.1                    | 24 / 4                               | 25 / 5                               |
| 3 candidate    | 8.5 / 18.8                | 8.6 / 17.3                | 3.7 / 9.7                    | 26 / 6                               | 28 / 8                               |
| 4 baseline     | 11.9 / 21.4               | 9.8 / 17.0                | 3.8 / 9.2                    | 25 / 5                               | 27 / 7                               |
| 5 baseline     | 11.6 / 18.2               | 8.2 / 15.2                | 3.6 / 6.2                    | 24 / 4                               | 25 / 5                               |
| 6 candidate    | 11.1 / 20.1               | 8.6 / 21.7                | 3.6 / 10.9                   | 22 / 2                               | 27 / 7                               |

Medians of the three per-run values, baseline → candidate:

| Metric                                        | p50         | p95         |
| --------------------------------------------- | ----------- | ----------- |
| Ordinary engine                               | 11.6 → 11.1 | 18.2 → 19.0 |
| Ordinary input receipt to completed execution | 12.0 → 11.5 | 18.7 → 19.8 |
| Profiled engine                               | 9.8 → 8.6   | 17.0 → 19.1 |
| Snapshot exclusive                            | 3.8 → 3.7   | 9.2 → 9.7   |

The favorable third candidate and unfavorable first/last candidate results remain
in the data. Repeats are diagnostics, not confidence bounds. Do not pool correlated
frames, mix probe modes, compare this with the old unpaced driver, or attribute
ordinary/profiled differences to an optimization. Observation runs outside engine
timing but affects scheduling; median-of-run ordinary observation p50/p95 is
0.9/2.1 → 0.9/2.6 ms. Input receipt starts after OS delivery and completion ends
before physical presentation. Snapshot exclusive time excludes separately wrapped
Map copies/clones but includes comparison, bookkeeping and instrumentation.

Each profiled capture records 20 snapshot calls, 20 Map copies and 120 clones:
one scan/copy and six clones per command on both sources. Full deep comparison
remains O(N) in ECS, including nested edits without version changes. Core retains
its different versionNonce eligibility and JSON clone behavior. This candidate
provides no evidence that a weaker equality or dirty-ID shortcut would be safe.

## Native work and ownership

All twelve captures have identical totals over their 20 post-receipt executions:
80 drawcalls, 79230 indices, 80 array vertices, 100 buffer uploads / 385552 bytes,
and 40 uniform uploads / 7680 bytes. Each command has four drawcalls. There are
zero buffer creates, deletes or storage allocations. Logical buffer bytes remain
25172 before/after each capture; the two native resource maps are unchanged within
and across captures (15 live buffers across two contexts). Logical bytes are not
total GPU memory. Every selected connected endpoint agrees with its actual port,
the card/camera returns to its origin, page/WebGL errors are absent, cancellation
and retirement pass, and tracked resources/listeners are released on teardown.

The independent audit compares complete native totals and initial workload state,
not only averages. All raw frame clocks, input payloads, probe scopes, observations,
resource maps and pre-input samples remain available.

## Validation and limits

-   Candidate: 7 Core Snapshot and 168 ECS history/document unit cases pass. Existing
    tests retain nested mutation, own-key, identity, tombstone, delete/revive,
    undo/redo, remote-field and Map-order contracts. The two new cases ensure that
    traversal uses actual Map keys when a record ID differs and keeps clone ownership.
-   Candidate: 249 tooling tests and whole-repository zero-warning ESLint pass.
-   Candidate: Core, ECS, browser, benchmark and Workflow benchmark TypeScript projects pass.
-   Candidate: Chromium 16 cases pass (shared Core/ECS edit-phase/pixel/native checks,
    lifecycle, Yjs/Loro collaboration and both completed Workflow modes); WebKit's
    configured selection runs eight edit-phase/Workflow cases, all passing. Its
    allowlist does not include `lifecycle.spec.ts`; that command did not run WebKit
    collaboration cases.
-   Final restored runtime: all 175 focused Core/ECS unit cases pass again, and both
    completed Workflow modes pass again in Chromium and WebKit (2+2).
-   Twelve qualified timing captures pass every assertion, with no retries/discards.
    Normal formatting, ESLint and Markdown commit hooks run.

Initial offline installation lacked locked tarballs; the subsequent frozen install
completed without dependency/lock changes. Scripts were disabled locally and
focused units used a matching cached canvas@3.1.0 binding. The first ECS typecheck
ran before building the workspace device-api declarations and failed on that
missing dependency artifact. Building it with `node scripts/build-device-api.mjs
commonjs` and rerunning the checks passes; the original failure log is retained.
Browser host-library preflight alone is skipped locally, not selected assertions.
Full native-GL/packed-package CI status belongs to the exact final PR head.

## Reproduce

Check out either public measured source with matching dependencies/browser and run:

```sh
WORKFLOW_DRAG_OUTPUT_DIR=.test-results/fresh-run \
  pnpm exec playwright test -c playwright.workflow-completed-drag-bench.config.ts
node scripts/summarize-workflow-completed-drag.mjs \
  .test-results/fresh-run/workflow-completed-drag-ordinary.json
```

Use the fixed six-source order above, one process at a time. The
[audit JSON](./snapshot-map-traversal-audit.json) contains all twelve summaries,
source/driver hashes and raw/archive hashes. The deterministic
[JSONL gzip archive](./snapshot-map-traversal-captures.jsonl.gz) retains every raw
capture, the exact local driver/audit scripts and validation logs. A `controlled`
line has `{kind,order,source,mode,data}`; write `data` to JSON and rerun the qualifier.
The next investigation should separate enumeration/recursive comparison cost on
real records and identify safe ownership boundaries before changing snapshot
eligibility. A different loop alone did not qualify as a useful optimization.

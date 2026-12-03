# Real snapshot inputs: comparison work and safe eligibility

## Findings and scope

This follows the withdrawn traversal experiment in [#777](https://github.com/xiaoiver/infinite-canvas-tutorial/pull/777).
It captures the **actual two input Maps immediately before a real Snapshot comparison**,
rather than substituting synthetic records or observing only post-update document data.
No Core/ECS runtime package, document contract, default UI or dependency changes.
There is no changeset or claimed interaction speedup.

For the captured 4801-record Workflow document:

-   Only **49 records** have finite version/versionNonce fields. Most records lack
    those fields; equal or missing versions cannot certify unchanged content.
-   Previous owned records and incoming live records have **zero matching root
    object references**. The unchanged comparator scan has zero object-reference
    fast exits, although primitive `===` fast exits are common.
-   An unchanged scan executes **72162 comparator calls, 33606 Object.keys calls,
    134722 enumerated keys and 67361 own-key checks**. One API x edit changes one
    record and still executes 72150 comparator calls.
-   A constructed nested stroke edit on a real captured edge preserves the live
    reference and both version fields, yet deep comparison correctly detects it.
    This is a negative control, not an additional browser edit.
-   A separate real Chromium sample of 120 unchanged commits reuses all snapshots,
    submits no native draws/uploads and places a substantial sampled stack inside
    element snapshot processing. The full-input scan remains a useful scope to
    investigate; the data do not qualify an identity/version shortcut.

An incremental path needs an explicit, trustworthy ownership or mutation boundary
and full-scan fallback for current mutable inputs. Neither is added here. Work
counts do not establish CPU percentages or allocation counts. Future changes
still need browser measurements and the existing edit/history/collaboration contracts.

The next step is the [ownership and change-tracking plan](./snapshot-change-tracking-plan.md),
with executable mutable-input controls for Core and ECS. It keeps complete
comparison until an internal producer can prove both sides are protected.

## Data provenance and publication scope

The inputs are generated entirely by this repository's public `makeGraph(2400)`
and painted demo card textures, in fresh Playwright contexts on loopback Vite.
No user canvas, uploaded image, account session or personal browser profile is
read. Every captured string leaf was checked: generated IDs, numeric SVG paths,
fixed style tokens/colors and ephemeral loopback blob URLs only. All 25 CPU-profile
source URLs are empty or local fixture URLs. The [provenance manifest](./snapshot-values-data-provenance.json)
records the field/value checks, producer source links and supplemental credential
pattern checks. The complete raw artifacts remain unchanged, preserving their hashes.

## Acquisition fidelity and lifecycle

The diagnostic-only Workflow method warms prior UI work, observes one real
`api.edit(..., {capture: 'NEVER'})` boundary, and copies values **before** calling
the original Snapshot method. One fresh page performs a no-op; another updates a
card's x by six world units through API.updateNode. The latter is a single
programmatic node edit, not the native-pointer Workflow drag with six clones in
the previous report. Their timings and connected-edge work are not interchangeable.

The object-graph encoding retains undefined own values, insertion order, sparse
array holes, special numbers, null prototypes and shared references across both
Maps. It rejects accessors without invoking them and rejects unsupported class,
function and symbol values. Plain objects/arrays from another JS realm are
supported. Decoder writes own properties safely, including `__proto__`, and
validates references, duplicate keys and array lengths. It is a diagnostic
own-enumerable-value codec, not a general object migration format.

The collector records actual cloned IDs from output snapshot ownership. Replay
requires stable, complete ID membership and verifies every ordinary comparison
against those IDs. Acquisition is explicitly `timingEligible: false`: its copying
cost cannot be used as engine cost. It refuses completed-drag/profiling modes and
blocks overlapping measurements. Retirement cancels the diagnostic waiter,
restores its owned prototype method immediately and prevents late installation
after an awaited edit. Disposal does not overwrite a later method owner.

Both actual acquisitions have 2400 cards, 2400 paths and one selection record;
4801 records, 43211 encoded graph nodes. The fixed focus-flow view has **6 visible
cards, 6 edges and one other renderable**, canvas 1148×914 inside 1500×980, DPR 1,
image batching enabled. Each acquisition checks camera/count preservation,
WebGL/page errors, observer restoration, retired rejection and native teardown.
Blob URL strings remain opaque document values after their page closes; image
binary contents are not required for comparator replay or included as rendering assets.

## Sources and environment

Baseline: #777 merge `a83175c307d4689898405577a302e65d6610f9f7`.
All acquisition/replay code is measured from clean local source
`4d58081c4f8354a7fef0843414d158bb8b796980`, tree
`f2556ab7d004e76e80b61e21bd03b9b291451b6e`. Public source
[9acfee0f247be39488d898ae93bf7ada858961df](https://github.com/xiaoiver/infinite-canvas-tutorial/commit/9acfee0f247be39488d898ae93bf7ada858961df)
has that identical tree. The reporting commit adds only evidence/documentation.

Node 24.22.3, pnpm 9.15.9, TypeScript 5.8.3, Playwright 1.61.1,
Chromium 149.0.7827.55 with existing Linux software-WebGL settings. Lockfile SHA-256
`133a00d18580e4acdd9599ca1f2e0117691d00c8e96d9186b479f9a852f422cd`.
Comparator source SHA-256
`1e8ee5be23493cffb25883d0d97573390b3f82bcbe97d39f3252efd40c2f9154`.
All six replay processes and the browser sampler run serially after other local
installs/builds/tests stop. No qualified replay was failed, retried or discarded.
Physical GPUs, WebGPU and the user's computer are unmeasured.

## Real Chromium sample

The retained auxiliary driver/config are separately SHA-256 recorded in the raw
profile and archive. They run the existing `recordUnchanged` method: 20 warmups,
then 120 actual commits with native CDP CPU sampling requested at 1000 µs.
All 120 reuse snapshot and element Map identity. Every captured native counter is
zero; observer restoration and tracked resource teardown pass.

This single profile spans 2338.200 ms and retains 1902 samples, whose time deltas
sum to 2337.553 ms. It contains 1543.170 ms attributed to `(idle)` and 281.351 ms
to `(program)`. These are sampled stack weights, not CPU utilization.

| Scope                       | Inclusive sampled ms | Self sampled ms |
| --------------------------- | -------------------: | --------------: |
| record                      |              427.269 | see raw profile |
| maybeClone                  |              395.398 |          62.688 |
| maybeCreateElementsSnapshot |              331.632 |         187.131 |
| documentValueEqual          |              145.579 |         145.579 |
| arrayToMap                  |      see raw profile |          31.871 |

Recursive stack names are counted once per sample for inclusive weights.
Inclusive scopes overlap and must not be added. **Inlining and native work can be
attributed to callers**: element-helper self weight is not isolated Map-traversal
cost, nor does this separately time Object.keys. With sampling enabled, synchronous
Snapshot.maybeClone wall p50/p95 is 3.2/4.0 ms; async engine-frame wall p50/p95 is
3.9/4.7 ms. This is an unchanged, focused, profiled workload, not continuous
pointer/zoom responsiveness or physical presentation timing.

## Structural work on actual values

Counts are identical across the three replays of each fixed input. The structural
probe runs separately from timing in an isolated VM and restores its stack even
when the original comparator throws. It does not patch host globals or replace
production comparison. Counters preserve own-key checks, getter order and errors.

| Actual unchanged record type | Records | Comparator calls | Object.keys calls | Enumerated keys | Own-key checks |
| ---------------------------- | ------: | ---------------: | ----------------: | --------------: | -------------: |
| path                         |    2400 |            40872 |             19200 |           76944 |          38472 |
| rect, including selection    |    2401 |            31290 |             14406 |           57778 |          28889 |
| total                        |    4801 |            72162 |             33606 |          134722 |          67361 |

There are 55359 strict-equality fast exits, zero object-identity fast exits and
zero failed own-key checks. Path `strokes` contributes 9600 recursive calls;
rect `fills` contributes 9604. Root key enumeration also reads 62544 path keys
and 43372 rect keys across both operands. Path empty `fills` alone causes 4800
Object.keys calls with zero enumerated keys. These counts identify repeated
work, but are not a justification to ignore custom enumerable array properties
or change equality semantics.

Both actual inputs have 49 own/finite versions and 49 own/finite nonces, with
zero equal root references. The API edit changes one record with a changed nonce.
The constructed `edge-0-0.strokes[0].value` control leaves its reference, version
and nonce unchanged, and each replay detects exactly that one edge. Most ordinary
records being unchanged does not make mutable-input identity a safe certificate.

## Standalone Node replay timings

Uninstrumented source comparison runs in an isolated VM on the decoded graph.
Map lookup/pair construction, copying, profiling counters, rendering and frame
scheduling are outside this timer. Heap/string representations, JIT and VM context
differ from Chromium; **these durations cannot be compared with browser snapshot
or frame durations**. Type groups are separately warmed, so their percentiles
must not be added or treated as CPU shares.

Each fresh process runs two cases (actual input plus constructed negative control),
and separately times all records, paths and rects: 50 warmups / 100 measured scans
per group. All expected mismatch counts are checked, including warmups. Six
processes retain all 3600 measured durations. Milliseconds, nearest-rank p50/p95:

| Process / actual input | Actual all-record p50 / p95 | Constructed control p50 / p95 |
| ---------------------- | --------------------------- | ----------------------------- |
| 1 unchanged            | 23.432 / 29.394             | 24.229 / 30.986               |
| 1 API edit             | 23.823 / 27.647             | 23.927 / 27.426               |
| 2 unchanged            | 24.117 / 27.301             | 21.533 / 25.511               |
| 2 API edit             | 23.020 / 26.425             | 23.188 / 27.175               |
| 3 unchanged            | 24.128 / 33.086             | 23.075 / 24.325               |
| 3 API edit             | 24.595 / 27.841             | 23.612 / 27.716               |

Median-of-run actual p50/p95 is 24.117/29.394 ms unchanged and 23.823/27.647 ms
edited. All favorable results and adverse tails are retained. Three process
repeats and one browser CPU profile do not establish a performance improvement.

## Core/ECS contracts and validation

The shared collector is tested on **actual Core and ECS Snapshot classes**. Core
keeps numeric Map keys, JSON clone ownership and its existing versionNonce
eligibility: an unversioned attribute edit remains in captured input while the
Core helper retains its original unchanged decision. ECS keeps string keys,
structured-clone ownership and detection of nested unversioned edits. Shared
snapshot identities survive graph encoding in both. Core Canvas does not currently
call its Snapshot helper; no Core Canvas timing benefit is claimed.

-   180 focused units: 10 Core and 170 ECS history/document/acquisition cases pass.
-   258 tooling tests pass, including nine graph/probe contracts. Final graph tests
    are rerun after the TypeScript null narrowing fix.
-   Chromium and WebKit each pass 12 selected shared-backend edit/pixel/native,
    completed native drag and new acquisition/retirement cases.
-   Whole-repository zero-warning ESLint, subsequent touched-file lint, browser,
    benchmark and Workflow benchmark TypeScript projects pass. Normal commit hooks run.
-   Two complete 2400-node acquisitions, six complete Node replay processes and one
    complete Chromium 120-commit sampler pass their assertions.
-   Shipped Workflow production build passes; acquisition markers are absent from
    emitted JS. The existing large-chunk warning remains.

Initial tests found cross-realm prototype handling and diagnostic retirement waits;
these were fixed, retaining the same functional timeouts. The initial guard tests
also omitted their native-probe initialization, which was corrected. Initial lint
and TypeScript errors and the auxiliary sampler's CommonJS config startup error
are retained alongside passing reruns. The sampler config failed before profiling;
there is only one completed browser CPU sample.

Local install uses the frozen lockfile with scripts disabled; focused units reuse
matching cached canvas@3.1.0. Browser host-library preflight alone is skipped, not
selected assertions. Exact-head native-GL/package/full CI remains a separate check.

## Reproduce and raw evidence

```sh
SNAPSHOT_VALUES_OUTPUT_DIR=.test-results/inputs \
  pnpm exec playwright test -c playwright.snapshot-values.config.ts
node scripts/snapshot-values.bench.mjs \
  --input .test-results/inputs/snapshot-values-unchanged.json \
  --output .test-results/replay.json --ref 9acfee0f247be39488d898ae93bf7ada858961df
```

Use clean source and matching dependencies. The [audit](./snapshot-values-audit.json)
contains source/hash mapping, all six compact timing summaries, structural tables
and the checked CPU-profile summary. The [input archive](./snapshot-values-inputs.jsonl.gz)
retains the two complete acquisitions; the [result archive](./snapshot-values-results.jsonl.gz)
retains all six replays, CPU profile, exact auxiliary driver/config, report auditor
and validation logs. JSONL records have `{kind,filename,raw}`: write `raw` as UTF-8
without alteration to restore the original bytes and verify SHA-256. The auxiliary
sampler runs with `playwright test -c .test-results/snapshot-cpu.config.ts` after
restoring its archived driver/config under that directory from the repository root.

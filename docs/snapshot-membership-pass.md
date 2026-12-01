# Skip redundant snapshot omission scans

The incoming-node comparison already discovers which previous IDs are present. Count those matches and skip the separate omission scan when every previous ID was seen. ECS avoids a separate traversal and its input Map lookups for complete memberships. Core still traverses the old Map to copy it with `new Map(this.elements)`; its reduction is the separate input lookups and omission checks, not the Map-copy traversal. **It does not establish an overall interaction speedup:** the retained measurements include higher record and drag tails. Complexity remains O(N), and deep comparison remains the main ECS snapshot work.

## Contracts and package scope

-   ECS keeps deep document comparison, including nested in-place edits without version changes, structured-clone ownership and lazy Map copying. Unchanged nodes and unchanged snapshots retain identity.
-   Core's exported Snapshot helper keeps its existing versionNonce eligibility and JSON clone semantics. Core Canvas does not currently instantiate or call it. The Core Canvas benchmark is a control, not a claimed beneficiary; this also corrects the earlier description in [snapshot commit costs](./snapshot-commit-costs.md).
-   Counting seen IDs proves complete membership; equal Map sizes alone do not. Same-size replacements still tombstone missing IDs. Missing tombstones, subset input, deletion/resurrection, previous key order, new-key append order and existing snapshot metadata retain their behavior. Inputs omitting previous tombstones still take the fallback scan.
-   No retained ID Set, hash, version-only ECS shortcut, document field, API, commit boundary, collaboration protocol, render format or dependency is added. Selection, export, history boundaries and interaction semantics are preserved.
-   New regressions combine operation-count checks with content/ownership checks. The old ECS implementation makes 4,801 redundant input lookups; the new one makes zero in stable membership cases, including a nested edit. Core's changed 4,801-node case goes from 4,802 input lookups to one remaining existing version-detector lookup. These are work counts, not FPS measurements.

## Environment and provenance

Captured serially on 2026-12-01 with Node 24.22.3, Playwright 1.61.1, Chromium 149.0.7827.55 and SwiftShader, DPR 1. One browser benchmark runs at a time. Native hardware GPU, WebGPU, display presentation and the user's computer are unmeasured. Installed dependencies are reused without lockfile changes.

All qualified captures have `dirty: false`. [Raw JSONL](./snapshot-membership-pass-benchmark.jsonl) retains all twelve qualified inputs, their original input SHA-256, frames, scope timings and resource/native counters, plus the incomplete first mixed baseline marked `qualified: false`. No slow qualified capture is discarded.

| Capture source                  | Local commit                               | Tree                                       | Published equivalent                                                |
| ------------------------------- | ------------------------------------------ | ------------------------------------------ | ------------------------------------------------------------------- |
| Record/Workflow baseline        | `e20fbb43fd1272124ab4f9c47786fca74b617d9a` | `d38043dfce963687f8df3b92f80e2bf0df3ea38a` | `55c107663c129e8998f1178dc6ec5fa6cb286ef2`, identical tree          |
| Record/Workflow changed         | `b5380d02143d76677ccfd4df63cffe567303abf5` | `7de1d9fe61ff67f97df5add4a1aefc334463e88a` | `b6ce7b9dfc47d45345f228ab9a3ad8f809330fe8`, identical tree          |
| Mixed baseline, extended budget | `dee4333bbbde200ff73d217b83cf021c05cd978b` | `92f6525f6560e204543e77ce7cdea5be647bfa06` | Recreate from baseline by applying only the benchmark budget commit |
| Mixed changed, extended budget  | `64c80f53c543a6ee87450d028818adc7283ca671` | `845267a8c77efe6f866eb75d5ad007da0175f422` | `3f77465bbbbabe1cc77307b82357cf30ef458c54`, identical tree          |

The baseline starts at merged #767 (`769ef8a`) and fixes only the record harness's stale theme expectation: explicit light theme, white background. Baseline Core/ECS Snapshot blobs are `885ffd443dc931da7ae2dba71e7aec843a2d6d2c` / `002055104327715b56bdbbb0ef9393eeeb6904cd`; changed blobs are `380fc0917e110dbd987d7ea0f02add1fa292738b` / `7a9a82ca5ed7d7c39e6b48049b50f20dc5b49a59`. The budget-only commit changes the four-pair mixed script's aggregate timeout from 300,000 to 900,000 ms; workload, 30 samples/15 warmups, instrumentation and assertions are identical. Functional test timeouts are unchanged.

## Unchanged record: actual 2,400-card Workflow

The document has 4,801 nodes: 2,400 cards, 2,400 edges and its frame. All cards/edges are actually visible at overview. Viewport is 1,500×980; canvas is 1,148×914. Each capture discards five warmups and measures thirty `API.record` commits. Snapshot CPU surrounds `Snapshot.maybeClone` synchronously; frame CPU surrounds async `world.execute()` and includes its waits. Neither is GPU/presentation time. Workflow percentiles use `ceil(n × fraction) − 1`.

| Alternating pair | Snapshot CPU p50/p95 ms old → new | Frame CPU p50/p95 ms old → new |
| ---------------- | --------------------------------: | -----------------------------: |
| A                |               5.8/16.8 → 7.2/31.8 |            7.9/19.3 → 8.5/40.5 |
| B                |                6.1/8.6 → 5.3/23.5 |             7.5/9.8 → 6.7/26.8 |

Every capture reuses the snapshot and element Map in 30/30 measured commits, has zero native draws/uploads/allocations in those unchanged frames, and retains 1,525,468 allocated buffer bytes. The main context has 68 buffers and 14 textures; the auxiliary context has one buffer and five textures. Versions, visibility and resources remain unchanged; instrumentation restoration and teardown pass. **Both changed p95 values worsen.**

## Workflow navigation and real pointer drag

Image/path batching is enabled. Two ordinary before/after pairs and one profiled pair use the unchanged navigation script. Camera tours are time-driven and event coalescing changes frame counts, so these are not identical per-frame workloads. CPU and completion intervals include waits; completion intervals are not native presentation intervals. Static overview has no snapshot work and zero native draws, so its CPU differences cannot establish benefit from this patch.

| Capture | Operation           | Frames old → new | CPU p50/p95 ms old → new | Completion interval p50/p95 ms old → new |
| ------- | ------------------- | ---------------: | -----------------------: | ---------------------------------------: |
| A       | cold overview       |            8 → 7 |      1/297.9 → 0.8/275.2 |                  16.1/314.5 → 12.9/296.6 |
| A       | steady overview     |          30 → 30 |          1.3/4 → 0.8/1.1 |                    16.7/19.7 → 16.5/21.5 |
| A       | tour                |          73 → 65 |     7.9/134.3 → 6.7/92.5 |                  83.1/607.2 → 73.2/543.8 |
| A       | focused native drag |          37 → 40 |    12.7/24.4 → 11.5/26.1 |                    24/1181 → 23.9/1195.8 |
| B       | cold overview       |            6 → 6 |    0.7/258.9 → 0.8/267.4 |                    16.3/275.4 → 17/285.7 |
| B       | steady overview     |          30 → 30 |          1/1.6 → 0.8/1.2 |                      16.6/20.4 → 16.6/19 |
| B       | tour                |          66 → 68 |       7.1/99.6 → 8.5/120 |                  65.8/741.5 → 42.9/847.6 |
| B       | focused native drag |          38 → 28 |    13.7/26.3 → 15.6/29.4 |               33.6/1170.3 → 109.3/1002.9 |
| profile | cold overview       |            8 → 7 |    0.6/391.8 → 0.9/281.5 |                  14.6/410.3 → 16.3/305.9 |
| profile | steady overview     |          30 → 30 |          0.8/1 → 0.9/1.1 |                    16.6/18.1 → 16.6/17.4 |
| profile | tour                |          73 → 70 |     6.6/105.8 → 8.7/93.5 |                  47.8/676.2 → 48.9/809.2 |
| profile | focused native drag |          30 → 36 |    16.7/24.6 → 11.8/26.7 |                  85.8/922.9 → 35.3/941.4 |

All six drags start with 36 visible cards and 30 edges at the same readable camera. End state has the same visibility plus one selection overlay, final card position `(17440, 9068)`, zero connected-endpoint error, 82,388 allocated buffer bytes and unchanged live resources (14 main-context buffers/14 textures; auxiliary one buffer/five textures). Each nonempty drag frame has four drawcalls, 12,912 or 12,942 indices, four array vertices and two buffer creates/deletes. Idle frames and rendered-frame counts differ and are retained in the raw data.

Profiled drag executes 21 actual `history.elements` calls on each source: 184.4 → 172.8 ms total, 8.78 → 8.23 ms/call. Inclusive scopes overlap and must not be added together. The ordinary drag p95 worsens in both pairs, and the second ordinary tour worsens. This supports only the deterministic avoided scan, not a stable full-frame speedup or smoothness claim.

## Paired Core/ECS mixed controls

Each scene has 1,000 actually visible primitives (200 each of rect, ellipse, text, polyline, path), ten edits/frame, LOD disabled and zero proxies. Text batching is off/on. Each pair measures 30 control and 30 profiled frames after 15 warmups, verifies native/resource parity, restores methods, renders again and checks teardown. This script retains its existing `floor(n × fraction)` percentile convention. Core sync render and ECS async frame boundaries differ; compare each backend only with itself.

| Backend | Text batching | Control CPU p50/p95 ms old → new | Drawcalls | Indices | Buffer bytes | Main live buffers/textures |
| ------- | ------------- | -------------------------------: | --------: | ------: | -----------: | -------------------------: |
| Core    | off           |                9.7/18 → 9.1/14.5 |       603 |  395280 |      1931220 |                    2411/62 |
| Core    | on            |             9.8/16.3 → 10.6/15.7 |       407 |  395280 |      1893724 |                     1627/9 |
| ECS     | off           |            35.2/45.1 → 38.1/49.2 |       602 |  395280 |      2206188 |                   2607/263 |
| ECS     | on            |              31/47.6 → 34.5/44.1 |       407 |  395280 |      2159388 |                   1632/209 |

All before/after native counters, primitive counts, visibility, allocated bytes and live resource maps match. Each frame also has four array vertices. ECS has an auxiliary context (one buffer/five textures); raw data counts it separately. The first baseline hit its 300-second aggregate budget during the fourth pair's profiled `page.evaluate`, after three pairs completed. Both complete reruns pass with the same extended aggregate budget (5.6 and 5.8 minutes). The incomplete baseline is retained but not used as a matched comparison.

ECS off worsens in both p50 and p95; ECS on p50 also worsens. Core control variation and profiled tails are preserved in raw data. These measurements do not justify a general performance claim.

## Reproduce and validation

Use clean worktrees and run serially, with the same browser binary/dependencies on both sources:

```bash
DOCUMENT_VERSIONS_BENCH_OUTPUT=.test-results/record.json pnpm bench:document-versions
WORKFLOW_BENCH_IMAGES=1 WORKFLOW_BENCH_PROFILE=0 WORKFLOW_BENCH_OUTPUT=.test-results/workflow.json pnpm bench:workflow
WORKFLOW_BENCH_IMAGES=1 WORKFLOW_BENCH_PROFILE=1 WORKFLOW_BENCH_OUTPUT=.test-results/profile.json pnpm bench:workflow
EDIT_PHASES_BENCH_OUTPUT=.test-results/mixed.json pnpm bench:edit-phases
```

For the extended-budget mixed baseline, check out `55c1076`, apply only `3f77465` with `git cherry-pick 3f77465bbbbabe1cc77307b82357cf30ef458c54`, and keep that reference clean. This recreates tree `92f6525f6560e204543e77ce7cdea5be647bfa06`. The final source additionally includes reports/raw evidence, the docs test’s frame-URL matching, and browser-fixture dependency/navigation stabilization. The smoke test accepts both the local index.html URL and the production directory redirect. Performance captures precede the browser-fixture stabilization; the measured Core/ECS Snapshot blobs and non-React edit/navigation workloads are unchanged.

-   149 ECS history/edit tests across six suites, five new Core Snapshot tests and 214 tooling tests pass. New operation-count regressions fail on the old implementations and pass on the changed source while preserving content, ordering and ownership checks.
-   Core, ECS and Workflow TypeScript checks and whole-repository ESLint pass. Normal commit hooks and formatting checks run.
-   Chromium: 21/21 related functional cases pass, including mixed Core/ECS, group inheritance, multi-canvas history/lifecycle, Yjs/Loro collaboration, real Workflow drag, JSON export and download ownership.
-   WebKit: 12/13 initially pass; the `exit-throw` Workflow case times out during its beforeEach scene setup. All three exit modes pass when rerun with the original functional timeout. The first failure is not erased or proved environmental by the rerun. Local WPE uses only the host-requirement validation bypass; no assertions/cases are skipped.
-   Published #767: both English and Chinese production smoke cases pass (2/2, 2.7 minutes), checking 24-node initialization, zoom, 120-node scale, theme synchronization, preserved state and standalone entry. The isolated Chromium smoke config uses the environment proxy and a local proxy-certificate override. Initial direct/proxy navigation failures and the old frame-URL finder failure remain in local logs; the final run uses the corrected canonical-URL matching.
-   All twelve qualified performance captures complete their assertions; the failed initial mixed baseline is recorded separately. Native-GL unit suites, complete repository CI, physical hardware GPU and WebGPU are not local results.

## Browser fixture startup stabilization

The source-based browser server now prebundles `react/jsx-dev-runtime` alongside its existing React entries. A first React page after non-React pages previously discovered this development entry late and restarted Vite dependency optimization, reloading the document during runtime acquisition. Existing download cases now also require exactly one main-document navigation, so reloads cannot silently reset their scene or recovery state. Page-error, download ownership and retry assertions remain enforced with their original timeouts.

This is a development fixture issue reproduced with the old Snapshot implementations. In a fresh, isolated cache, prewarm `glyph-atlas.html?backend=core` with the existing `installProbes`, wait for Ready and the initial dependency batch, then run the six UI download cases. The old configuration logs `new dependencies found: react/jsx-dev-runtime` and `optimized dependencies changed. reloading`; the first case fails the new navigation assertion (expected 1, received 2), while the other five pass. With the extra prebundle entry, the same staged fresh-cache run passes 6/6, logs zero optimizer reloads and retains one navigation per case. Chromium also passes all six stricter download cases, and browser TypeScript checks pass.

Before the fix, CI head `78196d9` passed all 3,674 ECS and 160 Core unit cases, but WebKit other-3 failed the IC factory-download case in both its original run and its same-commit rerun (183 passed, seven existing skips and one failure each). The trace records cancelled ECS/WebComponents module requests during startup reload, before download fault injection. Local warm-cache repetitions passed 18/18 and a direct fresh-cache entry passed 6/6, which alone did not rule out the staged startup failure. The stricter navigation assertion makes that reload reproducible even when no page error is raised. The original CI failures and diagnostic logs are retained; subsequent exact-head CI is recorded in the PR.

Remaining performance work should target measured edit/serialization and interaction tails on representative hardware. This patch alone is not evidence that 2,400-node interaction became faster.

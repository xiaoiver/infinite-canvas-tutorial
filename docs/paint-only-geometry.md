# Paint-only geometry update experiment

**Keep this change in draft.** Buffer churn is repeatably reduced. Two initial
ordinary ECS full-path capture pairs got slower; the corrected final source's
single pair got faster. The unchanged Core controls also vary. These results do
not establish a stable CPU or zoom-smoothness improvement, and timing regression
cannot be ruled out. Do not merge this as a proven frame-time optimization.

## Behavior and scope

Complete ECS node updates used to write unchanged Stroke, Transform, Path and
Polyline values. Becsy tracks component writes, so those no-op writes wake
geometry derivation and render preparation even when only a paint changed.

The candidate compares live component values before writing. Stroke numbers,
line endpoints and transforms are compared at their actual float32 storage
precision, including authored decimals. Path data and tessellator changes remain
explicit. String-form polyline coordinates are parsed and compared by value;
non-string input keeps the conservative write path. No document-version cache or
mutable-array identity shortcut is introduced.

Stroke color synchronization changes only its variable binding and dash cap;
it does not copy the current component's borrowed vectors back through another
component binding. Inheritance still resolves from the final scene, and original
wire data, empty overrides, variable bindings, undo/redo and real geometry changes
retain their behavior. Rough geometry refresh, Brush and VectorNetwork paths keep
their existing behavior. Material and batch-eligibility updates remain active.

Core's ordinary paint setters already preserve these geometry buffers. Its
production code is unchanged; the same new browser contract runs against both
backends. Four cases per browser cover Core/ECS with switches off/on, zero screen
Mesh/SmoothPolyline rebuilds, zero buffer replacement for solid paint edits,
changed/restored pixels, real line-width changes, exact raster-export restoration
and full teardown. Full-precision export drawcalls are measured outside the pure
screen-paint counter window, because their asynchronous geometry is intentional.
No LOD default or export precision changes.

A parent change explicitly invalidates Transform even if local values match. A
real ECS regression checks full-node reparenting across translated parents and
undo/redo, preventing stale world matrices or camera reassignment signals.

## Qualified workload

[Raw captures and manifest](./paint-only-geometry-captures/manifest.json) retain
all 72 ordinary operation rows from six serial runs: baseline 1, prototype
candidate 1, baseline 2, prototype candidate 2, final baseline, final candidate.
Every row has 15 warmups and 30 measured frames; none was
selected or excluded based on its result. The initial aborted dirty-tree pilot
contains zero completed rows and is retained separately.

This is the stock [mixed-renderer benchmark](./mixed-renderer-benchmark.md):
1,000 actually visible objects, 200 of each primitive, grouped order, 200 text
labels, 10 proportional color edits per frame. Off preserves normal rendering;
on enables Core Path instancing, or ECS Path instancing plus text/polyline LOD.
It does not enable the additional text-batching control used by some earlier
reports. Thus this table must not be compared directly with a text-only LOD or
text-batching cohort. The 2,400-node Workflow example was not benchmarked here.
The baseline includes
security fix #773 and does not include the separate, unmerged SDF change #772.

Both worktrees use the same frozen dependency lock SHA-256:
`133a00d18580e4acdd9599ca1f2e0117691d00c8e96d9186b479f9a852f422cd`.

-   Baseline: `ef9670b94621cc168e5c6863f7457119faec253f`, tree
    `9bc58817d43b48fb961a9686eafca1e31892610a` (security fix #773).
-   Initial prototype local capture commit: `98a1ac5cd14b98f650e454177df13e3ea4117210`.
    Its published source equivalent is
    [`7508b050a876e1aa27e9150dce3355be0757ceb6`](https://github.com/xiaoiver/infinite-canvas-tutorial/commit/7508b050a876e1aa27e9150dce3355be0757ceb6),
    with the identical tree `cc59219169b0eeea3ffda41b64dd4bff03d6994c`.
-   Corrected final source: local `dff2cc135c4003867dd5c5a2910ffe0ee2285144`,
    published equivalent
    [`7a05eeb499d5abb2e3c48c7fd694b8f25f8e51bc`](https://github.com/xiaoiver/infinite-canvas-tutorial/commit/7a05eeb499d5abb2e3c48c7fd694b8f25f8e51bc),
    identical tree `525ce9aa954afb7731a6ca04c8d86417397e75fe`. This includes the
    explicit reparent invalidation. Its final pair is listed separately below.
-   All ordinary captures report a clean working tree. No source edits or other
    local tests ran during timing. After the corrected source capture, later
    commits only update reports, captures and exact browser byte expectations.

Node 24.22.3, Chromium 149 with SwiftShader, DPR 1 and a 960 × 640 canvas were used.
The raw files record CPU/environment details, setup time, all CPU/native samples
and resource counts. Core measures mutation plus `Canvas.render`; ECS measures
`world.execute` with its queued edit and systems. Neither boundary includes an
animation-frame wait or GPU completion. They cannot rank the two backends.
Percentiles use sorted samples at `floor(n × p)`.

## Measured native work

All three source-stage comparisons have the same native counts below. Creates
and deletes are per edited frame. Submitted array vertices are 4 in every cohort.

| Backend / mode | Creates/deletes before → after | Drawcalls | Indices | Subdata uploads before → after | Subdata bytes before → after |
| -------------- | ------------------------------ | --------: | ------: | ------------------------------ | ---------------------------- |
| Core off       | 0/0 → 0/0                      |       603 | 395,280 | 11 → 11                        | 1,456 → 1,456                |
| Core on        | 0/0 → 0/0                      |       503 | 395,280 | 11 → 11                        | 1,392 → 1,392                |
| ECS off        | 18/18 → 8/8                    |       602 | 395,280 | 27 → 17                        | 9,208 → 2,512                |
| ECS on         | 6/6 → 0/0                      |       304 |  45,000 | 16 → 10                        | 14,576 → 13,856              |

Visibility, primitive distribution, proxy counts, drawcalls, submitted geometry,
all live resource counts and requested live buffer storage are unchanged within
each cohort. There is **no reduction in resident buffer storage**:

| Backend / mode | Live buffer bytes | Main buffers / textures | Auxiliary buffers / textures |
| -------------- | ----------------: | ----------------------- | ---------------------------- |
| Core off       |         1,931,220 | 2,411 / 62              | Included in startup baseline |
| Core on        |         1,902,712 | 2,110 / 62              | Included in startup baseline |
| ECS off        |         2,206,188 | 2,607 / 263             | 1 / 5                        |
| ECS on         |           418,976 | 1,313 / 7               | 1 / 5                        |

Texture storage and driver memory are not inferred from these object counts.
Every successful run verifies teardown: Core returns to its exact startup
fallback baseline; ECS releases every native resource, including the export device.

The existing text-batching correctness cohort uses different controls: text
batching enabled, experimental switches off, and 407 drawcalls. Its ECS subdata
budget changes from 8,008 to 1,312 bytes; Core remains 1,456 bytes. Both exact
assertions are updated, with the SDF packed-row count (12), text-key checks (600),
layout checks (204), pixels, export and resource checks unchanged. The first
completed failed Chromium/WebKit shards exposed these stale byte expectations.
After correction, all 16 cases in those two files pass on each browser. This is
separate correctness validation, with no timing added to the ordinary table.

## Ordinary CPU observations

Each cell is p50 / p95 in milliseconds. The first table is the initial
prototype stage; its worse cases are retained.

| Backend / mode | Baseline 1  | Candidate 1 | Baseline 2  | Candidate 2 |
| -------------- | ----------- | ----------- | ----------- | ----------- |
| Core off       | 6.4 / 11.8  | 5.8 / 11.5  | 6.7 / 14.4  | 5.8 / 11.2  |
| Core on        | 6.4 / 10.7  | 7.9 / 12.9  | 7.7 / 14.2  | 5.6 / 10.8  |
| ECS off        | 20.8 / 28.3 | 22.7 / 30.6 | 19.1 / 30.9 | 22.0 / 36.2 |
| ECS on         | 19.8 / 24.8 | 13.0 / 15.9 | 16.2 / 22.4 | 18.2 / 25.7 |

The allocation reduction is repeatable; an overall CPU improvement is not. The
unchanged Core controls also vary. These results do not identify the cause of
the ECS full-path regression and do not justify a speedup factor, hardware FPS
claim or smoother zoom claim.

### Corrected final source

The final reparenting correction is a correctness change outside this paint-only
workload. The complete benchmark was recaptured from its clean exact source:

| Backend / mode | Final baseline | Corrected final candidate |
| -------------- | -------------- | ------------------------- |
| Core off       | 5.4 / 8.7      | 5.3 / 11.1                |
| Core on        | 6.3 / 11.6     | 6.2 / 12.8                |
| ECS off        | 22.5 / 33.2    | 19.0 / 26.0               |
| ECS on         | 17.3 / 22.0    | 16.6 / 21.9               |

This favorable ECS pair is not replicated and cannot erase the earlier opposite
observations. The reparenting branch is not exercised in this workload, so the
new CPU observation must not be attributed to that correctness fix. Allocation,
visibility, draw, geometry and resident-resource invariants pass across all six
ordinary captures. No capture is discarded.

## Separate diagnostics and next decision

Two **instrumented diagnostic** captures from the initial prototype are retained
separately and never mixed with the ordinary timing table. Their mean exclusive phase times are:

| ECS off phase | Baseline ms | Candidate ms |
| ------------- | ----------: | -----------: |
| batch.submit  |      13.330 |       11.793 |
| batch.plan    |       4.157 |        4.163 |
| edit.apply    |       2.543 |        2.693 |
| derive.text   |       0.813 |        0.533 |
| derive.bounds |       0.370 |        0.133 |

Instrumented CPU p50/p95 was 22.6/34.9 → 20.4/31.2 ms. This different observation
cannot override the two ordinary full-path regressions: wrappers add overhead
and this is one diagnostic pair. It locates substantial work in batch submission
and planning; it does not prove which change caused the ordinary difference.

A subsequent count-only stack probe observes four edit frames (two warmups plus
two samples): 72 baseline creates, versus 32 candidate creates. The baseline
sources are SmoothPolyline (6/frame), Mesh (4/frame) and SDFText (8/frame); every
remaining candidate allocation comes from `SDFText.createGeometry` (8/frame).
Probe CPU times are invalid as performance evidence. Methods are restored before
teardown.

Keep this candidate draft while investigating and replicating the full-path CPU
result. The next target should be qualified batch-plan/submission work and full-text buffer
reuse, checking Core and ECS together, instead of assuming fewer allocations
are sufficient evidence of faster interaction.

## Reproduce and validation

Use pnpm 9.15.9 with the frozen lockfile. Run captures serially from clean commits:

```sh
MIXED_BENCH_COUNTS=1000 MIXED_BENCH_LAYOUTS=grouped MIXED_BENCH_OUTPUT=.test-results/paint-run.json pnpm bench:mixed-renderers
```

For the independent diagnostic, copy the retained runner and update the config
import in the temporary copy. The archived files keep their original checksums.

```sh
mkdir -p .test-results
cp docs/paint-only-geometry-captures/diagnostic-runner.spec.ts.txt .test-results/paint-phase-probe.spec.ts
sed 's|playwright[.]polyline-lod[.]config|playwright/polyline-lod.config|' docs/paint-only-geometry-captures/diagnostic-config.ts.txt > .test-results/playwright.paint-phase-probe.config.ts
PAINT_PHASE_OUTPUT=.test-results/paint-profile.json pnpm exec playwright test -c .test-results/playwright.paint-phase-probe.config.ts
```

Local validation: 161/161 related ECS history/property/rough/batch/point tests;
242/242 tooling tests; Chromium 4/4 and WebKit 4/4 new shared cases; browser,
benchmark and Workflow typechecks; full repository ESLint and normal commit hooks.
The local unit run reused the matching cached canvas 3.1.0 binding. Browser
runs used cached binaries and skipped host-requirement preflight only; no case
or assertion was skipped. Full native Core/ECS and React 18/19 packed-package,
browser and site checks remain for exact-head CI. Functional CI success alone
must not remove the performance qualification above.

# Retain SDF quad buffers in Core and ECS

SDF uses a fixed six-index/four-vertex unit quad. Core rebuilt both GPU buffers on every geometry rebuild; ECS retained them for instanced pages but rebuilt them for full drawcalls. Keep the plain quad CPU/GPU pair for the drawcall lifetime. Instance stream capacity, row packing, materials, ordering, document data and LOD eligibility remain unchanged.

Wireframe expands the vertex stream, so entering, rebuilding and leaving wireframe still rebuild geometry. Allocate a new pair before publishing it; if vertex allocation fails, release the temporary index and retain the previous owned pair. Retired SDF drawcalls cannot recreate geometry. Both backends release uniforms idempotently; ECS now also releases owned geometry after program initialization fails and retires old barycentric buffers on replacement/destroy, matching Core. Both backends retain the previous barycentric buffer if its replacement allocation fails.

## Reproduction and provenance

Baseline is merged #771, `47a7710c66cdb9cf36c368c6b383662320893c36` (tree `d916d0b1064b4f337ac99bdb40e5324f7dce5de1`). Timed candidate is clean local `13ea271ff6555c93203de4a5c0ff234f2e69b996`, tree `8502cc9a5af30778e69d8c9f14e4d029721b0e70`; published source commit `e521500dbbabea6670b9e916081eb7f119c90a4e` has that identical tree. The report commit adds only the count-only harness, its typecheck entry, documentation and raw captures.

Each checkout independently installed the identical frozen lockfile (SHA-256 `9f0fc1e8308a2c33892672d9121b72d335e1d32aa747f58769875fdeb3680de6`). Node 24.22.3, pnpm 9.15.9, Playwright 1.61.1 and Chromium 149.0.7827.55 on Linux SwiftShader were identical. Vite source aliases/dependency links remained rooted in each checkout. Existing mixed/Workflow benchmark scripts and fixtures were byte-identical. No other local test, install or edit ran during timed capture.

One complete timed capture per source/workload ran serially: baseline mixed, candidate mixed, candidate Workflow, baseline Workflow. These are resource comparisons and single-run timing observations, not evidence of a stable overall timing gain. Keep profiled/unprofiled boundaries separate. Core synchronous render and ECS asynchronous engine elapsed differ; neither measures physical GPU completion, presentation, hardware FPS or end-to-end input latency.

```bash
BENCH_SNAPSHOT_PHASES=1 EDIT_PHASES_BENCH_OUTPUT=.test-results/mixed.json pnpm bench:edit-phases
BENCH_SNAPSHOT_PHASES=1 WORKFLOW_BENCH_IMAGES=1 WORKFLOW_BENCH_OUTPUT=.test-results/workflow.json pnpm bench:workflow
node scripts/commit-phase-report.mjs .test-results/mixed.json .test-results/mixed-report.json
node scripts/commit-phase-report.mjs .test-results/workflow.json .test-results/workflow-report.json
SDF_QUAD_EXPECT_REUSE=1 pnpm exec playwright test -c playwright.sdf-quad-probe.config.ts
```

The count-only probe records native allocation stacks, so all CPU fields in its returned fixture state must be ignored. It warms with `measure('edit', 2, 15)`, captures three additional edit frames (one warmup/two samples), disables solid batching, then performs 20 distinct first-rectangle size updates. Run the same probe against the baseline with `SDF_QUAD_EXPECT_REUSE=0`. For an old checkout, copy the script into its ignored `.test-results/` directory and use an ignored config extending `../playwright.edit-phases-bench.config`, with `testDir:'.'`, the script's testMatch, and `webServer.cwd:'..'`. This preserves baseline source and dependency resolution. Candidate count probes ran after timed capture with only harness/typecheck additions dirty; renderer files were unchanged.

[All raw captures](./sdf-quad-captures/) preserve each parsed result with its role, kind and original input hash. Extract each JSONL record's `data` to recover the input structure. Timed inputs passed the existing report tool. Two diagnostic pilots are retained: 100 objects (only one edited rectangle, insufficient for allocation attribution), then 1,000 without a separate prewarm (includes first text-page construction). Final `probe` captures separate steady edits from those cold allocations. A wrong local config working directory and a rejected zero-warmup parameter failed before final diagnostic capture; both logs are retained. No timed capture failed or was discarded.

## Actual resource results

Twenty full SDF rectangle size updates at 1,000 visible primitives created **40 buffers in baseline and zero in candidate, in both Core and ECS**. Baseline stacks identify SDF.createGeometry. Live resource counts stayed constant across updates and teardown passed. This is a bounded resize result, not a claim that every edit benefits.

The mixed workload edits ten of 1,000 visible primitives per frame, 200 of each type, LOD off, 15 warmups/30 samples. Native work stayed the same in both sources:

| Backend / text batching | Drawcalls | Indices / array vertices | Buffer creates/deletes per edited frame | Allocated buffer bytes |
| ----------------------- | --------: | -----------------------: | --------------------------------------: | ---------------------: |
| Core / off              |       603 |              395,280 / 4 |                                   0 / 0 |              1,931,220 |
| Core / on               |       407 |              395,280 / 4 |                                   0 / 0 |              1,893,724 |
| ECS / off               |       602 |              395,280 / 4 |                                 18 / 18 |              2,206,188 |
| ECS / on                |       407 |              395,280 / 4 |                                 10 / 10 |              2,159,388 |

The final warmed count-only probe confirms the ten remaining ECS buffers/frame with text batching enabled: six allocations in SmoothPolyline.createGeometry and four in Mesh.createGeometry. Core recorded zero. This is separate from the SDF quad path; changing the quad does not reduce these mixed-paint allocations. No claim is made here about the text-batching-off difference's exact attribution.

Workflow retained 2,400 cards/2,400 edges in a 4,801-record document, 1,525,468 buffer bytes, 68 main buffers/14 textures and an auxiliary buffer/five textures. Focused dragging retained 36 cards/30 edges, 82,388 buffer bytes, 14 main buffers/14 textures plus the same auxiliary resources. Each rendered drag frame retained four drawcalls, 12,912 or 12,942 indices and four array vertices. Buffer creates/deletes changed from **2/2 to 0/0** in both ordinary and profiled drags. Ordinary drag had 20 rendered baseline frames and 21 candidate frames; profiled drag had 20 in each. All ended at `{x:17440,y:9068}` with zero connection error.

Typical rendered-drag buffer uploads changed from seven to five; uploaded bytes from 61,432/61,576 to 61,376/61,520, the 56-byte fixed quad. One candidate ordinary drag frame uploaded only 384 bytes; raw per-frame counters are retained rather than assuming identical upload payloads. Live buffer counts/bytes do not grow. Overview idle still submits zero drawcalls. Navigation still performs visibility-driven resource changes; no zero-allocation navigation claim is made.

## CPU observations, including worse cases

Mixed unprofiled engine/render elapsed p50/p95, ms, using the stored fixture percentiles (sorted index floor(n × p), capped at n − 1):

| Backend / text batching |    Baseline |   Candidate |
| ----------------------- | ----------: | ----------: |
| Core / off              |  6.1 / 17.8 |  6.2 / 12.6 |
| Core / on               |  7.1 / 11.4 |  6.6 / 10.8 |
| ECS / off               | 22.4 / 30.5 | 20.9 / 28.8 |
| ECS / on                | 20.2 / 32.5 | 23.6 / 40.9 |

Workflow engine elapsed p50/p95, ms, using its existing nearest-rank percentile helper (sorted index ceil(n × p) − 1). Drag rows here include only frames that submitted drawing; all-frame data, cold transitions, camera settlement and phase timings remain in raw captures.

| Operation / profiling |    Baseline |  Candidate |
| --------------------- | ----------: | ---------: |
| Overview / off        |   0.7 / 4.7 |  0.8 / 1.4 |
| Navigation / off      |  5.5 / 49.1 | 6.1 / 57.0 |
| Rendered drag / off   | 11.7 / 17.2 | 9.9 / 14.4 |
| Overview / on         |   0.7 / 0.9 |  0.6 / 0.9 |
| Navigation / on       |  4.7 / 59.1 | 5.9 / 60.4 |
| Rendered drag / on    | 10.5 / 17.8 | 9.3 / 17.6 |

ECS mixed/text-on and navigation were slower in these captures. One run cannot establish stable improvement or rule out a timing regression; allocation reduction must not be presented as smoother zooming. Pointer coalescing and the time-driven tour also change frame counts/visible work. Repeated, interleaved matched-source captures would be needed for a timing conclusion. Hardware rendering and long-session memory remain unmeasured.

## First ownership follow-up and exact-source recheck

Reviewing the unconditional ECS base cleanup exposed an interaction introduced by this PR: ImageBatch and StrokeBatch still had pre-program fallback cleanup, so a partially initialized owned index could be destroyed twice. The new shared Core/ECS batch ownership contract reproduced both ECS failures before the fix (log retained). Remove those redundant ECS branches; Core already delegates to its unconditional base owner and passes the same contract. No batching eligibility, active-frame update or draw path changes in this follow-up.

That ownership-stage renderer source is clean local `9a1034e69e1549ed0e96e11ade10d330b28414a8`, tree `e8d94f273349b37fcd2ae98b17e3a2abfd4bbdf1`; published source commit `b1a0919780333169638dfdf55c544ee70ab4d73c` has that identical tree. After final unit, browser and type checks, another complete mixed capture, complete Workflow capture and count-only probe ran serially on this clean source with the same frozen dependencies/browser. Raw `final-candidate-*` captures retain all data. The preceding source comparison and its worse cases are preserved above; this extra candidate run has no newly paired baseline and does not support a causal timing conclusion.

Resource results repeated: both backends' 20 full SDF resizes created zero buffers; warmed Core edits allocated zero and ECS text-on edits allocated 30 over three captured frames at SmoothPolyline/Mesh. Every rendered Workflow drag frame (20 ordinary and 20 profiled) created/deleted zero buffers and submitted four drawcalls. Visible counts, allocated bytes, resource lifetimes, final position and zero connection error retained their previous results.

Final mixed unprofiled p50/p95, ms (same stored fixture convention as above):

| Backend / text batching | Final candidate |
| ----------------------- | --------------: |
| Core / off              |      5.3 / 20.0 |
| Core / on               |      6.6 / 10.9 |
| ECS / off               |     24.9 / 34.8 |
| ECS / on                |     21.0 / 30.5 |

Final Workflow p50/p95, ms (nearest-rank; drag includes drawn frames only):

| Operation / profiling | Final candidate |
| --------------------- | --------------: |
| Overview / off        |       0.7 / 1.1 |
| Navigation / off      |      4.4 / 48.8 |
| Rendered drag / off   |     12.0 / 18.6 |
| Overview / on         |       0.7 / 1.4 |
| Navigation / on       |      7.1 / 65.5 |
| Rendered drag / on    |     11.8 / 21.1 |

The final drag and profiled-navigation observations are slower than the original baseline. Together with the first candidate's mixed results, these do not establish an overall timing improvement or rule out regression. The demonstrated benefit remains reduced allocation churn in the specified operations and correct resource ownership.

## Complete subclass audit and final-source recheck

A full audit of the drawcall inheritance tree found the same obsolete pre-program geometry cleanup in ECS PathInstances and TextProxy. Remove both remaining branches. The expanded contract reproduces these failures before fixing them; the existing TextProxy/PathInstances tests also detect duplicate releases. Their failing development log is retained. Core PathInstances already has a single owner and passes the shared contract; TextProxy is an existing ECS-only feature. Four ECS subclasses now delegate owned geometry retirement to the unconditional base, with no duplicated pre-program cleanup branches remaining.

Final source is clean local `d4ae21cf57b64ff71da5cbfa352569d1a5f3f164`, tree `955f591ee283c4a4a91cb02596e5bf6bfa237eb6`; published source commit `9083bc5b5abf7f9795e96a176bf1bff00e0ae206` has that identical tree. Final focused units passed Core 101/101 and ECS 135/135, including 14 ownership cases across Core image/stroke/path pages and ECS image/stroke/path/proxy pages. Chromium 8/8 and WebKit 8/8 path/LOD cases passed, covering hysteresis, native picking/marquee, full/partial export, failed-export recovery, culling/reentry, empty paths and same-frame deletion. Lint and browser types passed.

A further complete Workflow capture and public count-only probe ran serially on this clean final source. Raw `complete-candidate-*` captures preserve every frame and provenance field. Both backends again created zero buffers over 20 full SDF size updates; warmed Core edits created zero, and ECS text-on edits created 30 over three captured frames at SmoothPolyline/Mesh. Every rendered drag frame (20 ordinary/20 profiled) again created/deleted zero buffers and submitted four drawcalls. Endpoints, connection error and live resources matched earlier results. The last full mixed timing capture is the preceding ownership-stage source: this final follow-up changes only pre-program retirement branches and tests, with no active-frame geometry/render code changes. Its steady mixed allocation attribution was rechecked by the final count-only probe.

Final-source Workflow p50/p95, ms (nearest-rank; drag includes drawn frames only):

| Operation / profiling | Complete candidate |
| --------------------- | -----------------: |
| Overview / off        |         0.8 / 11.2 |
| Navigation / off      |         5.2 / 40.9 |
| Rendered drag / off   |         9.7 / 14.8 |
| Overview / on         |          0.9 / 1.5 |
| Navigation / on       |         4.3 / 55.3 |
| Rendered drag / on    |         9.0 / 19.2 |

All preceding results, including slower cases, remain available. This is not an interleaved timing study and no overall timing improvement is claimed. Across source stages, the reproducible result is elimination of the specified quad allocations and successful resource retirement.

## Validation and merge blocker

-   Core SDF unit tests: 20/20; ECS SDF: 13/13, including shared plain/instanced ownership, wireframe transitions, pair/barycentric allocation failures, program/pipeline failure cleanup, repeated destroy and queued work after retirement.
-   ECS renderer/3D/image-pool/cache lifecycle: 57/57. Local Jest used the cached matching canvas@3.1.0 native binding through a local mapper; assertions and candidate source imports remained enabled. Full native-GL suites are left to exact-head CI.
-   Tooling: 233/233. Repository lint and browser, mixed benchmark and Workflow typechecks passed; final probe has its own included typecheck entry. Normal source commit hooks passed.
-   Chromium: 14/14 and WebKit: 8/8 relevant pixel/export/row/depth/profile/lifecycle combinations. After the final barycentric failure fix, the two full-SDF pixel/export/retirement cases passed again on each browser. Local WebKit bypassed host preflight only, with no case/assertion skips.
-   Four complete timed captures and both final count-only source probes passed. Pixels and full raster export also matched after returning through batched/full paths in browser regressions.
-   #771's publish and Vercel production workflows succeeded. Published English/Chinese Workflow smoke passed 2/2: initialization, zoom, 120-node scale, theme/state preservation and standalone entry. The local managed proxy/certificate override was used for this live check.
-   **Dependency audit fails on the unchanged base and current lockfile:** five high/three moderate findings across ws, tar and minimatch. This was confirmed in the [postmerge master audit](https://github.com/xiaoiver/infinite-canvas-tutorial/actions/runs/46791049381/job/143153283777) and local pnpm audit. No dependency, lockfile or audit exception is changed here. This needs a separate compatibility-checked security fix before merging; it is not suppressed by the rendering PR.

After that blocker, the measured next rendering candidate is paint-only geometry rebuilding in ECS SmoothPolyline/Mesh, evaluated alongside Core's corresponding paths. This PR intentionally keeps that separate from SDF ownership.

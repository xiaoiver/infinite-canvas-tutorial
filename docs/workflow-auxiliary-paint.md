# Workflow auxiliary Canvas2D paint diagnostic

Follow-up to [#751](https://github.com/xiaoiver/infinite-canvas-tutorial/pull/751), toward the 2400-node [Workflow example](https://infinitecanvas.cc/example/workflow-canvas) interaction goal. This is diagnostic tooling, not a production rendering optimization.

## Result and decision

Blocking the current minimap and sparkline paint methods did **not** show a consistent improvement in two reversed-order groups. Frozen zoom-in completed-frame interval p95 still ranged from 578.3 to 1343.9 ms. Some observations improved; others regressed (group 1 warm zoom-out: 187.8 → 231.5 ms; group 2 first zoom-in: 649.4 → 748.6 ms). The sample is small and variable. It neither establishes that auxiliary painting is the cause of the long gaps nor proves that it never contributes.

Keep the production minimap, sparkline, layout and Core/ECS rendering unchanged. Do not add a cache or treat the number of intercepted calls as evidence of smoother zooming. Frozen auxiliary pixels are stale; this condition cannot qualify visible UI performance. The 2400-node smooth-interaction goal remains open.

## Controlled intervention

The normal UI repaints the minimap and two sparkline strokes from its roughly 400 ms metrics refresh, outside the measured `world.execute()` call. The minimap loops over every node. The new explicit benchmark condition wraps only the 2D context instances of `#minimap` and `#sparkline`, after scene readiness and the synthetic-input rejection control:

-   `normal`: count and forward `clearRect`, `fillRect`, `strokeRect`, `stroke`.
-   `freeze`: count and skip those same methods, leaving the previous auxiliary pixels visible.

Both conditions install the same wrappers. Style assignments, JavaScript loops and path setup still execute. These are the four paint methods currently used by these surfaces; this is not a general blocker of every Canvas2D operation. The main WebGL canvas, inspector artwork and all unrelated contexts are untouched. There is no application query parameter or production feature switch.

Counters have no clocks or GPU queries. Snapshots and actual main graphics identity reads occur outside the input/engine measurement boundaries. Before app teardown the helper restores exact own/inherited descriptors, removes its global, releases context references and verifies restoration. Partial installation is rolled back; foreign method ownership is preserved and cleanup errors fail the run. Page closure still runs if cleanup fails.

Captures use the separate `continuous-input-auxiliary-paint` mode and `workflow-auxiliary-paint.json` filename. The ordinary/timeline summarizers reject auxiliary metadata, including leftover per-gesture observations after root relabelling. Mixed timeline, composition, drawing-buffer, phase and upload diagnostics are rejected. Qualification retains trusted input, total delivered deltas, causally completed camera prefixes, final target, surface, document, GPU error and strict teardown checks. Cross-condition comparison also requires identical source, actual graphics settings, viewport/DPR, auxiliary dimensions, input protocol, camera endpoints and endpoint visibility.

## Measurement environment and source

Node 24.22.3; Playwright 1.61.1; pinned Chromium 140.0.7339.186 with SwiftShader; DPR 1; outer viewport 1500 × 980, main canvas and drawing buffer 1148 × 914. This cloud software renderer is not representative of a user's hardware GPU. Actual graphics attributes and renderer/version strings are retained in the [machine-readable results](./workflow-auxiliary-paint.json).

Each condition has two rounds, each zoom-in followed by zoom-out. Each gesture dispatches 40 native wheel commands at a 16 ms host cadence, with no per-command frame wait. Command delta is ±20, delivered total ±800. Group 1 ran normal → freeze; group 2 ran freeze → normal. Runs were serial, without overlapping local tests or profiling. Browser coalescing changes intermediate prefixes and native totals; **no fixed-native-work speedup ratio is valid**. Host acknowledgement duration, DOM receipt span, engine execution and completed rendered-frame intervals remain separate clocks. Frame intervals are not a display presentation or GPU execution timestamp.

All four diagnostic runs used clean local `94cf52ecbf6d3daa67c7edf3f946fe2c411b212e`, tree `5d11ce1c7e8636d0f4a3bce8b358594e07aec092`. Its public equivalent is [da7d22f](https://github.com/xiaoiver/infinite-canvas-tutorial/commit/da7d22ffc10f8328d1a4a6318e09b6a76dfe0ffd), with exactly the same tree. Analysis qualification subsequently became stricter; the saved captures passed it without being rewritten. Raw file sizes and SHA-256 digests are recorded in the JSON. Raw captures, logs and a source bundle are retained in the private evidence archive, excluding screenshots and trace ZIPs.

## Continuous observations

All times are milliseconds. Engine wall p50/p95 covers completed engine executions, not the entire frame interval. `Outside` is the gap between one engine execution's completion and the next start; it is not attributed to a specific browser/GPU subsystem. “First” and “warm” label round order, not an isolated cache experiment.

| Group/condition | Round/direction | DOM events / rendered frames | DOM receipt span | Engine wall p50 / p95 | Completed-frame interval p95 | Outside-engine gap p95 |
| --------------- | --------------- | ---------------------------: | ---------------: | --------------------: | ---------------------------: | ---------------------: |
| g1-normal       | first / in      |                      22 / 22 |           9350.2 |          32.7 / 331.7 |                       1360.8 |                 1345.8 |
| g1-normal       | first / out     |                      21 / 19 |           3614.0 |          74.9 / 103.7 |                        426.2 |                  347.5 |
| g1-normal       | warm / in       |                      21 / 20 |           7723.8 |           15.2 / 69.3 |                       1485.8 |                 1426.2 |
| g1-normal       | warm / out      |                      24 / 18 |           1869.7 |           17.8 / 52.9 |                        187.8 |                  175.6 |
| g1-freeze       | first / in      |                      21 / 18 |           5348.0 |          34.0 / 135.3 |                       1343.9 |                 1336.2 |
| g1-freeze       | first / out     |                      23 / 18 |           1805.6 |           23.2 / 78.7 |                        172.7 |                  132.6 |
| g1-freeze       | warm / in       |                      22 / 20 |           7152.3 |           20.1 / 83.2 |                        578.3 |                  567.9 |
| g1-freeze       | warm / out      |                      23 / 16 |           1494.3 |           16.6 / 78.1 |                        231.5 |                  220.7 |
| g2-freeze       | first / in      |                      22 / 19 |           4038.5 |          24.1 / 119.4 |                        748.6 |                  732.8 |
| g2-freeze       | first / out     |                      23 / 19 |           2160.0 |           22.5 / 86.3 |                        203.1 |                  151.3 |
| g2-freeze       | warm / in       |                      21 / 19 |           6141.1 |           22.8 / 68.0 |                        641.1 |                  618.3 |
| g2-freeze       | warm / out      |                      23 / 18 |           1645.5 |           23.1 / 75.8 |                        168.5 |                  119.9 |
| g2-normal       | first / in      |                      22 / 20 |           4667.1 |          23.0 / 102.9 |                        649.4 |                  628.4 |
| g2-normal       | first / out     |                      23 / 16 |           2557.4 |          19.2 / 132.1 |                        946.8 |                  827.0 |
| g2-normal       | warm / in       |                      21 / 20 |           6779.5 |           20.4 / 47.0 |                        759.2 |                  751.3 |
| g2-normal       | warm / out      |                      22 / 15 |           1484.0 |           25.2 / 96.6 |                        211.4 |                  186.0 |

Observed timed auxiliary calls were 76,896 / 90 (group 1 normal minimap/sparkline), 69,687 / 81 (group 1 freeze), 64,881 / 75 (group 2 freeze), and 67,284 / 78 (group 2 normal). Normal forwarded every observed call; freeze blocked every observed call. These counts depend on how long the stream took and are not equivalent-work speedup measures.

Every zoom-in started with 2400 visible cards, 2400 edges and one selection entity; it ended with 102 cards and 90 edges. Zoom-out restored the overview endpoint. Logical document size was 4801 entities. Main GPU resources, allocated bytes, draw calls and geometry totals for each gesture are in the JSON. Native totals are summed over that gesture's actual completed engine executions, not per frame and not matched between conditions:

| Group/condition | Round/direction | Draw calls | Indices | Array vertices | Buffer creates / deletes | Buffer upload bytes | Allocated buffer bytes before → after |
| --------------- | --------------- | ---------: | ------: | -------------: | -----------------------: | ------------------: | ------------------------------------: |
| g1-normal       | first / in      |        222 | 4251108 |             88 |                 50 / 104 |            19156080 |                      1525468 → 171092 |
| g1-normal       | first / out     |        201 | 4118484 |             76 |                  90 / 36 |            18836216 |                      171092 → 2501212 |
| g1-normal       | warm / in       |        166 | 3369984 |             80 |                  12 / 66 |            17020080 |                      2501212 → 171092 |
| g1-normal       | warm / out      |        186 | 3773166 |             72 |                  84 / 30 |            17071096 |                      171092 → 2501212 |
| g1-freeze       | first / in      |        182 | 3468696 |             72 |                 46 / 100 |            15193504 |                      1525468 → 171092 |
| g1-freeze       | first / out     |        182 | 3545076 |             72 |                  91 / 37 |            15815416 |                      171092 → 2483932 |
| g1-freeze       | warm / in       |        172 | 3481551 |             80 |                  14 / 68 |            17596024 |                      2483932 → 171092 |
| g1-freeze       | warm / out      |        168 | 3368034 |             64 |                  88 / 34 |            15071592 |                      171092 → 2481628 |
| g2-freeze       | first / in      |        162 | 3118860 |             76 |                  44 / 98 |            15590976 |                      1525468 → 171092 |
| g2-freeze       | first / out     |        190 | 3751278 |             76 |                  94 / 40 |            17000952 |                      171092 → 2487388 |
| g2-freeze       | warm / in       |        161 | 3157206 |             76 |                  18 / 72 |            13753536 |                      2487388 → 186068 |
| g2-freeze       | warm / out      |        179 | 3517872 |             72 |                  89 / 35 |            15661752 |                      186068 → 2457436 |
| g2-normal       | first / in      |        187 | 3582306 |             80 |                 48 / 102 |            17961936 |                      1525468 → 171092 |
| g2-normal       | first / out     |        176 | 3591669 |             64 |                  83 / 29 |            16174944 |                      171092 → 2494300 |
| g2-normal       | warm / in       |        166 | 3369984 |             80 |                  14 / 68 |            17020080 |                      2494300 → 171092 |
| g2-normal       | warm / out      |        164 | 3284211 |             60 |                  85 / 31 |            14663360 |                      171092 → 2436700 |

## Default-path and portability validation

No source under `packages/core`, `packages/ecs`, or the production Workflow application changed. Both library paths were checked against merged master `8109cd7b327788fecd35860ab68606185fb5d9c7`:

-   48 fixed Core/ECS camera replay pairs passed with `--require-native-parity`, including native counters, resources, visible sets and camera targets.
-   40 actual Workflow trusted-wheel targets passed the existing strict comparator with all native counters equal.
-   A default 2400-node continuous run passed without auxiliary metadata or hooks. This is a compatibility check, not a before/after speedup claim.

These default captures used clean local `3164be4b339228fe67c24c900e975118e180d9e5`, tree `7b9a40e336202d2aa91082ba7d8c211297b14dc1`, equivalent to public [b4c900b](https://github.com/xiaoiver/infinite-canvas-tutorial/commit/b4c900b687face8bcd7b1fe516bfdee17af730b2). Later changes add analysis endpoint checks and this report; they do not alter page execution.

Local validation passed: 203 tooling tests; repository lint; benchmark and browser typechecks; four new pixel/descriptor/ownership/rollback tests in Chromium 149 and four in WebKit 2388; 12 existing Core/ECS camera/wheel regression cases in each browser. Both normal/freeze 24-node continuous protocol smokes passed in pinned Chromium 140 and WebKit. Short smokes may finish between UI refreshes and explicitly allow zero timed auxiliary calls; they are not performance measurements. WebKit ran with only the unsupported-host preflight skipped (`PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1`); actual browser assertions were enabled.

## Reproduce

Use a clean checkout and the repository's pinned dependencies. For comparable timing, set `WORKFLOW_CHROMIUM` to the same Chromium executable and record its version, actual graphics settings and host. Keep other diagnostic environment flags unset. Run one condition at a time:

```sh
WORKFLOW_AUXILIARY_PAINT=normal WORKFLOW_INPUT_COUNT=2400 \
  WORKFLOW_CONTINUOUS_OUTPUT_DIR=.test-results/aux-normal \
  node node_modules/@playwright/test/cli.js test -c playwright.workflow-continuous-bench.config.ts
WORKFLOW_AUXILIARY_PAINT=freeze WORKFLOW_INPUT_COUNT=2400 \
  WORKFLOW_CONTINUOUS_OUTPUT_DIR=.test-results/aux-freeze \
  node node_modules/@playwright/test/cli.js test -c playwright.workflow-continuous-bench.config.ts
node scripts/summarize-workflow-auxiliary.mjs \
  .test-results/aux-normal/workflow-auxiliary-paint.json \
  .test-results/aux-freeze/workflow-auxiliary-paint.json
```

Repeat in reverse order and retain all outcomes. A single argument summarizes one qualified diagnostic capture. Unset `WORKFLOW_AUXILIARY_PAINT` to run the ordinary continuous protocol. Use `WORKFLOW_INPUT_COUNT=24` and optionally `WORKFLOW_INPUT_BROWSER=webkit` for portability checks.

## Next evidence

The long receipt/completion gaps remain. The next useful comparison is the same trusted continuous protocol on a hardware-accelerated browser, followed by a narrowly scoped investigation of browser scheduling/compositor/GPU-process work if the gap reproduces. Existing GPU-process overlap is correlation, not proof of GPU execution or blocking. Keep all ordinary timing, detailed traces and diagnostic interventions separate. A production optimization should follow a reproducible cause and retain correct visible output, Core/ECS interaction, document and resource ownership.

The next step has a [strict hardware graphics qualification entry](./hardware-graphics.md), including actual software-fallback results and reproducible Core/ECS and Workflow commands.

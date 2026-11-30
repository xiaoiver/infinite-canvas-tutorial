# Hardware graphics qualification for navigation benchmarks

Follow-up to [#752](https://github.com/xiaoiver/infinite-canvas-tutorial/pull/752). Software-rendered browser gaps must not be presented as measurements of a user's hardware GPU.

This adds an opt-in graphics cohort to the existing Core/ECS camera replay, Workflow fixed trusted-wheel and Workflow continuous trusted-wheel protocols. It does not change production Core/ECS rendering, the shipped example, interactions, exports, geometry or batching.

The user subsequently [reported smooth 2400-node interaction on their own computer](./workflow-interaction-acceptance.md). This is manual feedback; the quantitative hardware captures described here remain unrun. Functional maintenance proceeds independently.

## Actual result in this environment

Both Chromium 140.0.7339.186 and 149.0.7827.55 reported **SwiftShader** even after removing the benchmark's explicit software-renderer arguments. Their preflight exited nonzero, wrote `status: unavailable`, and stopped hardware qualification. The selected cloud environment had no GPU device interfaces; an attached hardware desktop was not online. No hardware performance run was attempted after those failures. There are no hardware p50/p95, GPU execution-time, display-FPS or speedup claims in this change.

The [actual preflight records](./hardware-graphics-preflight.json) retain the context attributes, unmasked renderer, primary GPU and feature status. Both reported an ANGLE SwiftShader context, browser GPU compositing `disabled_software`, and WebGL `unavailable_software`. A Vulkan version inside a renderer string does not make that renderer hardware-accelerated.

These final preflights used clean local `ca97ccb77b059923f9eb3de5b8fc39da08354536`, tree `4355c7682db563567033d3afbc21134a37e0bec9`, publicly available with exactly the same tree in [d0c62b0](https://github.com/xiaoiver/infinite-canvas-tutorial/commit/d0c62b0427fa9ae53946c4b9ea759013828738e9).

## What qualifies

Set `BENCH_GRAPHICS_PROFILE=hardware` only for the three supported configs below. The default profile is unchanged and keeps the existing software-renderer launch arguments and output names. Hardware mode removes the inherited `--use-gl`, `--use-angle` and unsafe-SwiftShader arguments, preserves the selected executable and other launch options, and does not force a hardware backend or bypass GPU restrictions. `BENCH_GRAPHICS_HEADED=1` optionally runs a visible desktop browser; it requires the explicit hardware profile. Unknown values and WebKit hardware requests are rejected.

Each actual main WebGL context must provide a nonmasked renderer identity and actual context attributes. Known software identities, including SwiftShader, llvmpipe, lavapipe, software/basic render drivers and WARP, are rejected. Browser-level CDP GPU information must identify a primary GPU and report both WebGL and GPU compositing as `enabled`. When Chromium separately reports `webgl2`, a WebGL2 context also requires that status to be `enabled`; versions that expose one WebGL feature are supported. Missing required features, software, disabled and readback statuses fail qualification. An unused software secondary device does not override a valid active primary device and actual context.

The existing context reader runs outside every engine/input clock. A short browser CDP session reads [`SystemInfo.getInfo`](https://chromedevtools.github.io/devtools-protocol/tot/SystemInfo/), then detaches in `finally`, including on failure. Only GPU identity, feature status and a small graphics-attribute allowlist are retained; browser command lines and host model information are excluded. The [Chromium feature-status implementation](https://chromium.googlesource.com/chromium/src/+/637a08cf6e1c5bced1a52ff1c66f2a05bac54635/content/browser/gpu/compositor_util.cc) distinguishes enabled, readback and software states. [WARP is a software rasterizer](https://learn.microsoft.com/windows/win32/direct3darticles/directx-warp).

Core and ECS collect their own before/after graphics records. Workflow also records before and after. Exact graphics identity and settings must remain stable through the run, and the original native/document/visible-camera/GPU-error/teardown gates still apply. Comparisons require the same profile and actual graphics identity/settings; a hardware capture cannot be compared with an unlabelled default capture. Removing only the root profile label leaves rejected evidence. Summaries retain the hardware cohort label, and hardware output filenames cannot overwrite ordinary outputs.

Hardware mode currently accepts ordinary timing only. Auxiliary paint freezing, composition changes, drawing-buffer overrides, detailed phases, upload/texture diagnostics and timeline recording require separate work and cannot be mixed into this cohort. This conservative Chromium-only qualification checks browser-reported graphics execution settings. It does not prove physical GPU execution duration, compositor presentation, lack of virtualization, thermal stability or smooth visible interaction. Unknown/unsupported configurations fail rather than silently falling back.

## Reproduce on an available GPU computer

Use a clean checkout and the repository's pinned dependencies. Keep the browser executable/version, viewport/DPR, host and actual GPU settings fixed across comparisons. `WORKFLOW_CHROMIUM` can select an exact Chromium executable. For a desktop run:

```sh
export BENCH_GRAPHICS_PROFILE=hardware
export BENCH_GRAPHICS_HEADED=1
export BENCH_GRAPHICS_OUTPUT_DIR=.test-results/hardware-preflight

node node_modules/@playwright/test/cli.js test -c playwright.graphics-preflight.config.ts &&
  CAMERA_REPLAY_OUTPUT_DIR=.test-results/hardware-camera \
  node node_modules/@playwright/test/cli.js test -c playwright.camera-replay-bench.config.ts &&
  WORKFLOW_INPUT_COUNT=2400 WORKFLOW_INPUT_OUTPUT_DIR=.test-results/hardware-input \
  node node_modules/@playwright/test/cli.js test -c playwright.workflow-input-bench.config.ts &&
  WORKFLOW_INPUT_COUNT=2400 WORKFLOW_CONTINUOUS_OUTPUT_DIR=.test-results/hardware-continuous \
  node node_modules/@playwright/test/cli.js test -c playwright.workflow-continuous-bench.config.ts
```

Unset `BENCH_GRAPHICS_HEADED` for a headless hardware attempt. A nonzero preflight means no qualified hardware run; inspect `graphics-preflight.json` and do not substitute a successful software run. Preflight validates a small native context; each subsequent benchmark independently validates its actual main context before timing, and revalidates it after timing.

Outputs are `camera-replay-strokes-hardware.json`, `workflow-input-hardware.json` and `workflow-continuous-hardware.json`. Existing analysis commands apply, with profile checks:

```sh
node scripts/compare-camera-replay.mjs before/camera-replay-strokes-hardware.json after/camera-replay-strokes-hardware.json --require-native-parity
node scripts/compare-workflow-input.mjs before/workflow-input-hardware.json after/workflow-input-hardware.json
node scripts/summarize-workflow-continuous.mjs .test-results/hardware-continuous/workflow-continuous-hardware.json
```

Run baseline/candidate serially and repeat in reversed order. Keep all outcomes. The fixed replay/native comparators check equal work; continuous coalescing can change intermediate camera prefixes and native totals, so no equal-native-work ratio should be inferred from a continuous pair. Its host dispatch/acknowledgement, DOM receipt, engine wall time and completed-frame interval clocks remain distinct and do not measure display presentation. Unset both `BENCH_GRAPHICS_PROFILE` and `BENCH_GRAPHICS_HEADED` to restore ordinary software checks.

## Validation and remaining work

Local validation passed 208 tooling tests, repository lint and all three benchmark/browser typechecks. Targeted classifier tests also passed after supporting unified WebGL feature status and WARP rejection. Classifier positive fixtures are synthetic and are not evidence of a successful hardware browser run. CDP collection is tested for success/failure detachment and omission of unrelated host fields. Group qualification verifies that an invalid ECS record cannot borrow a valid Core record.

Against merged master `4790537ff44e85a8d1afc00d25c83263349b2901`, default mode passed 48 matched Core/ECS camera steps with required native/resource parity and 40 actual Workflow trusted-wheel targets with all native counters equal. A default 2400-node continuous run passed without a hardware marker, and a default WebKit 24-node continuous smoke passed (only unsupported-host preflight skipped). These validate compatibility, not a speedup. Timing values from those runs are not hardware results.

Default captures used clean local `7e29ef26fc69b367d7d95d411f118509083e6570`, tree `ac5dd9e2aa29501caae0640320d9dd541e30da37`, public [b8fd722](https://github.com/xiaoiver/infinite-canvas-tutorial/commit/b8fd7220a15b3a51e5ca791ae7968d4d6281b975). The subsequent implementation commit only adjusts explicit hardware classification and tests; it leaves the default execution path unchanged. Both Chromium versions' preflights were repeated on that later clean commit. Raw captures, comparator output, local logs, source mapping and a source bundle are retained in the evidence archive, excluding screenshots and traces.

The real hardware positive path and 2400-node hardware measurements remain unrun because the available environment uses software rendering. On an available hardware browser, first collect qualified ordinary results, then determine whether the long gaps reproduce. Only after that evidence should a narrowly scoped profiler or production optimization be chosen. No renderer performance improvement or 2400-node acceptance is claimed here.

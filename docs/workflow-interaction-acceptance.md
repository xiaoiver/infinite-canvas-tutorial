# Workflow interaction acceptance and regression maintenance

## Manual feedback

On 2026-11-30, the user reported that the [Workflow example](https://infinitecanvas.cc/example/workflow-canvas) was already smooth with 2400 nodes on their own computer. This satisfies the reported subjective interaction goal for that machine and moves this performance effort into regression maintenance.

The feedback does not specify the computer model, browser/version, DPR, exact deployed commit or numerical timings. It is a user-reported manual result, not an automated hardware-profile capture or a measured FPS/p95 baseline. It does not independently certify every interaction, export path, browser, mobile device or WebGPU backend. Historical software-renderer experiments retain their original results; the separate [hardware qualification protocol](./hardware-graphics.md) remains available when quantitative hardware evidence is needed. Reconnecting another computer is not required to maintain functional regressions.

## Regression added

`__tests__/browser/workflow-interaction.spec.ts` runs the shipped Workflow markup and entry through the existing startup fixture, without benchmark hooks or production API additions. It runs in Chromium and WebKit at a 1500 × 980 viewport, DPR 1.

The case loads 2400 nodes and 2400 edges, moves through overview/fit, performs trusted anchored wheel zoom and hand-tool pan, then drags the image card. During each drag step and after release it checks the rendered sampled curve endpoints, current source/target ports and current card positions together. This catches a graph model moving while its ECS geometry remains stale.

It then edits a node prompt, selects another card and returns to confirm that settings belong to the intended node. Download streaming reads the real exported JSON, including through WebKit's isolated remote browser connection. The test checks all 2400 node records, all edges, the moved world coordinates, saved prompt and current camera. A filename-only assertion cannot satisfy this contract.

Finally it replaces the graph with 24 nodes, checks the new rendered connections and exported document, and dispatches the real pagehide handler. Native GPU-resource probes must report no leaks after the asynchronous engine shutdown, readiness must be false and there must be no page errors. The test asserts correctness and ownership; it has no FPS, latency or software-renderer smoothness threshold.

Additional cases dispatch `pagehide` during an observed partial 24 → 2400 growth or 2400 → 24 removal commit. The callback checks that the scene is still loading and its rendered-node count lies strictly between the initial and target counts, then closes it in that same callback. No elapsed delay or editor/renderer substitution chooses the cancellation point. Positive controls first require live native GPU resources, owned Blob URLs and pending animation-frame callbacks. After shutdown, all three observations must be empty; after two external browser frames, the engine frame count must remain stable and the cancelled target graph must not replace the prior application graph. The document stays available so late callbacks can be observed.

## JSON download ownership

The same shipped example now owns pending JSON-download URLs and their cleanup
timers. A failed activation releases immediately, reports the existing error
toast and leaves the running editor available for a complete retry. Retirement
releases pending downloads synchronously, including during the activation call,
after activation but before deferred cleanup, and when activation throws after
retirement. A retired handler cannot allocate another URL or show a late toast.

Four additional browser cases observe native JSON Blob URLs and function timers
without replacing their implementations. The failure case proves subsequent
engine frames, camera interaction and a real complete JSON download. The exit
cases require positive native GPU ownership first, then zero live URLs, download
and toast timers, and GPU allocations after shutdown. They retry the retired
export button and cross two external animation frames to detect late work. One
case activates the native download, then retires at a microtask checkpoint that
observes a live URL, scheduled cleanup and success-toast timer together; no elapsed
delay decides the cancellation point. JSON payload and filename checks remain in
the normal download cases.

## Core and ECS coverage

The Workflow example uses ECS. Shared rendering contracts continue to be checked in both packages rather than introducing a second copy of the example UI. These existing tests complement the new application-level case:

| Contract                                                                                        | Core coverage                                          | ECS coverage                                                   |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------- |
| Anchored navigation, mixed wheel bursts, clamp reversal and completed camera targets            | `wheel-bursts.spec.ts`, `camera-replay.spec.ts`        | Same parameterized suites                                      |
| Source edits, culling/reentry, original picking geometry and painter ordering                   | `core-path-instances.spec.ts`                          | `path-instances.spec.ts`                                       |
| Complete raster exports independent of screen representations                                   | `core-path-instances.spec.ts`, `camera-replay.spec.ts` | `path-instances.spec.ts`, `camera-replay.spec.ts`              |
| Download failure, repeated activation and URL retirement                                        | Core cases in `screenshot-download.spec.ts`            | ECS screenshot cases plus Workflow JSON cases                  |
| Page retirement and GPU-resource teardown                                                       | Core cases in the suites above                         | ECS cases in the suites above                                  |
| Actual Workflow selection, dragging, per-node settings, full JSON content and scene replacement | Shared renderer contracts above                        | `workflow-interaction.spec.ts` through the shipped ECS example |

All browser filenames refer to [`__tests__/browser`](../__tests__/browser). The Workflow UI is ECS-specific; Core's [ImageExporter](../packages/core/src/ImageExporter.ts) already meets the matching image-download ownership contract, as does the [ECS screenshot consumer](../packages/webcomponents/src/systems/DownloadScreenshot.ts), through the paired screenshot suite. Rendering source, LOD defaults, batching switches, encoded document data and collaboration/history formats remain stable. The JSON follow-up changes only the example browser transport, so no package changeset or new dependency is needed.

## Validation

The #754 verification passed 40 browser cases: the new stress case and 19 related existing cases in each of Chromium and WebKit. Browser TypeScript checks, repository ESLint and the final changed-file lint also passed.

The partial-load cancellation follow-up passed 38 focused browser cases: the three Workflow cases and 16 existing initialization, camera, edits/history, export and ownership cases in each browser. Both added cancellation cases also passed with explicit positive GPU-resource observation before shutdown. Browser TypeScript checks and repository ESLint passed; that cancellation-only follow-up left production source unchanged.

The JSON ownership follow-up passed 30 distinct focused browser cases: all seven
Workflow cases and eight paired Core/ECS screenshot cases in each browser. The
four new Chromium ownership cases were also rerun after a probe typing adjustment.
Example/browser TypeScript, repository ESLint, changed-file formatting, the 10
browser-CI tooling cases and the standalone production Vite build passed. The
build retained its existing large-chunk advisory. Before the fix, one injected
activation failure left one live JSON URL with zero revocations.

The PR records actual local Chromium/WebKit outcomes and exact-head CI results. The relevant existing cases cover repeated fill/raster export, source edits/history, original picking, parent transforms and failed-capture restoration, camera replay, wheel bursts and strict teardown in both backends. Tests run serially with one GPU worker. Local WebKit skips only the unsupported-host library preflight; browser assertions remain enabled.

For the new case, using the repository configurations:

```sh
pnpm exec playwright test -c playwright.browser.config.ts workflow-interaction.spec.ts
pnpm exec playwright test -c playwright.webkit.config.ts workflow-interaction.spec.ts
```

Follow [browser test setup](../__tests__/browser/README.md) for browser installation and host dependencies. Existing demo tests and functional browser checks remain separate from the optional quantitative navigation benchmarks.

## Maintenance direction

Evaluate Core/ECS parity whenever rendering behavior changes. Keep navigation, interaction geometry, source documents, full exports and resource retirement as explicit gates. Preserve adverse benchmark outcomes and measurement boundaries. Start another performance optimization when a concrete slowdown or new workload provides evidence for it; use the hardware protocol for quantitative hardware comparisons.

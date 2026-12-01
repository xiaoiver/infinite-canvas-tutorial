# Browser lifecycle regression

Run from the repository root after installing the workspace dependencies:

```sh
pnpm exec playwright install --with-deps chromium webkit
pnpm test:tooling
pnpm exec tsc -p __tests__/browser/tsconfig.json
pnpm test:browser
pnpm test:browser:webkit
```

Playwright starts the isolated Vite fixture on `127.0.0.1:4175`. To inspect it
manually, run `pnpm dev:browser-tests`. The fixture imports workspace source and
uses the site's existing WebAssembly and collaboration dependencies; package
builds, authentication, and environment secrets are not required.

The lifecycle tests cover:

-   Two canvases in one ECS world, including rendered pixel checks and independent undo/redo.
-   Repeated destruction and recreation, queued task cancellation, and release of native WebGL resources and global input listeners.
-   A fixed page-listener baseline that continues tracking later global listeners.
-   Lazy creation of a real browser worker, termination, rejection of active and queued operations, and isolation from another canvas's worker.
-   Yjs collaboration across browser pages, including undo/redo, deletion, and a late participant.
-   The same collaboration scenarios using Loro.

The probes wrap native resource creation and deletion without replacing the
renderer. Chromium uses software WebGL for reproducibility. The worker runs a
small deterministic protocol fixture through the production `WorkerClient`;
these tests do not download models or cover inference, WebGPU, or a production
collaboration server. Collaboration uses one WebGL canvas per page, including
the first participant; the two-canvas lifecycle cases retain both canvases.
Cross-page edits and late joining after deletion are separate scenarios, each
using two real pages. This avoids bootstrapping three ECS worlds in a single
30-second test; timeout and retry settings remain unchanged.

The shared lifecycle/interaction fixture sets `maxEntities: 16_384` on its App.
This bounds preallocated ECS storage for these small scenes, including both
canvases and their internal entities. Production defaults are unchanged. See
[ECS capacity](../../packages/site/docs/reference/create-app.md)
for the limits and sizing considerations.

Shader compiler tests load the actual bundled WASM and compile GLSL to WGSL in
Chromium and WebKit. They verify lazy loading, same-origin requests, a custom
compiler URL, and retry after a broken asset. The failure-propagation case stubs
GPU acquisition only, so these checks do not certify native WebGPU rendering.
The package verifier also initializes the packed CommonJS compiler, checks SSR,
and verifies that Vite and Next.js emit the matching WASM asset.

Touch transformer tests use trusted Chromium touch events at phone viewport
sizes, different camera zooms, and DPR 3. They cover padded corner and edge
resizing, rotation, consecutive gestures, selection, and undo/redo. The separate
WebKit suite uses an iPhone profile and native touchscreen taps; drag tests use
DOM PointerEvents because Playwright does not expose native WebKit touch drags.
Physical iOS Safari still requires a device check.

The isometric documentation component has mobile Chromium tests for trusted
touch and pen drags of SVG anchors and the shared 3D gizmo. Mobile WebKit
checks native touch activation and the touch PointerEvent drag path. The SVG
overlay uses `touch-action: none` so page scrolling cannot cancel an anchor
gesture. Physical iOS Safari remains a separate device check.

The isometric Chromium touch/pen suite uses `isolated-chromium-test.ts` to own
one browser process per case. Repeated CI failures spent 63–88 seconds creating a
context in a reused browser, consuming the existing 90-second test budget before
or during the trusted gesture. The fixture avoids creating that shared context;
context options, native input, assertions, timeouts and workflow shards stay the
same. It closes the context to finish artifacts, disconnects, then awaits the
owned server's public `kill()` API. The shared lifecycle contract checks device
and locale defaults, storage isolation, context closure, browser disconnection and
retained failure screenshots/traces. Other Chromium suites retain their normal
worker browser. The underlying Chromium startup cause is not established.

Object-snapping regressions cover independent grid/object switches, one-pixel
movement and release, references off the grid, zoom-independent CSS-pixel
thresholds, equal spacing, hidden references, nested groups and rotated parents.
Resize checks exercise corners, edges, endpoints, multi-selection, aspect-ratio
and centered scaling, rotated handles, guide cleanup and undo/redo. The WebKit
suite also checks touch attraction/release and padded-corner object snapping.

Multi-selection rotation checks compare the rendered frame and all anchors with
the rotating shapes, including reversal, angle wrapping, a pinned pivot,
consecutive gestures, Escape and undo/redo. The WebKit suite also checks touch
rotation and the final frame after release.

Flip regressions cover all corner/edge handles, reversing across zero size,
aspect-ratio and centered constraints, rotated and previously mirrored shapes,
multi-selection, rotation after flipping, undo/redo and rendered gradient pixels.
Asymmetric path, polyline and vector-network checks catch double reflection; the
WebKit suite also checks flipping from a padded touch corner.

CI runs `.github/workflows/browser-regression.yml` with eight independent test
runners: four Chromium shards, WebKit Lottie, and three shards for the remaining
WebKit suites.
Each runner still uses one worker and the existing WebKit browser isolation.
The non-Lottie WebKit suites exceeded the 25-minute job budget in PR #402.
They now use three shards while Lottie retains its own runner. Static checks run
alongside the browser jobs. The existing `browser-regression` check succeeds only when
all jobs succeed; failure, cancellation and skipping cannot pass the gate.
New commits cancel older runs for the same PR or branch.

`isolated-webkit-test.ts`, shared by the source and React suites, owns a WebKit
server process per test. It closes the context normally so Playwright can finish
traces and screenshots, disconnects the client, then awaits `BrowserServer.kill()`
to reap the disposable process. This avoids Linux CI's observed 30-second browser
exit waits after context closure. Context cleanup errors still fail the test;
test timeouts, assertions and Chromium's normal fixture are unchanged.
`isolated-browser.spec.ts` runs a small child suite in both browsers to verify
context options, native touch taps, storage isolation, context closure and WebKit
disconnection before the next case. An intentional child failure also verifies
that failure screenshots and traces survive cleanup.

Run the same groups locally (one at a time; the fixture uses a fixed port):

```sh
pnpm test:browser --shard=1/4
pnpm test:browser --shard=2/4
pnpm test:browser --shard=3/4
pnpm test:browser --shard=4/4
PLAYWRIGHT_WEBKIT_GROUP=lottie pnpm test:browser:webkit
PLAYWRIGHT_WEBKIT_GROUP=other pnpm test:browser:webkit --shard=1/3
PLAYWRIGHT_WEBKIT_GROUP=other pnpm test:browser:webkit --shard=2/3
PLAYWRIGHT_WEBKIT_GROUP=other pnpm test:browser:webkit --shard=3/3
```

Without `PLAYWRIGHT_WEBKIT_GROUP`, the WebKit command still runs every suite.
`pnpm test:tooling` discovers the actual Playwright cases and checks that the
workflow groups cover each browser's tests exactly once.

Every completed group uploads its JSON results, timing report and any failure
screenshots/traces under a unique `browser-regression-*` artifact for seven
days. The job summary lists slow files and test attempts, including setup,
body and teardown durations. To produce the same report locally:

```sh
pnpm test:browser --reporter=list,./scripts/browser-timing-reporter.mjs
```

The reports are written to `.test-results/browser-timings.json` and
`.test-results/browser-timings.md`. Each browser group has a 22-minute global
timeout within its 25-minute CI job. The JSON checkpoints completed attempts and
active tests during the run. At run completion, the report and summary are frozen;
late worker shutdown callbacks cannot overwrite the final timeout status.
The tooling timeout fixture waits for the reporter's checkpoint across the
worker/parent process boundary, including deliberately delayed reporting.
The existing ECS suite remains a separate regression check.

Lesson 12 dash rendering checks run in Chromium and WebKit. They compare rendered
stroke interiors with native Canvas2D for all cap/join combinations, offsets,
closed paths and rectangles, sharp corners, zoom, short dashes, dots, independent
subpaths, alignment and solid strokes. Edge antialiasing kernels may differ, so
the comparison ignores partially covered pixels. Offset animation also checks
that geometry is not rebuilt. These fixtures use the independent lesson 12
renderer. The same comparison cases also run against ECS, with additional
coverage for independent path/dash caps, screen-space stroke sizing, gradients,
paths, vector networks and sampled ellipses. ECS currently rebuilds geometry on
every Stroke write, so only the lesson fixture asserts uniform-only offset
updates. The core renderer is not covered by these fixtures.

## React playground touch regression

The React suite mounts the production English and Chinese documentation
playgrounds. Build the React package and its workspace dependencies first:

```sh
pnpm --filter '@infinite-canvas-tutorial/react...' build
pnpm exec playwright install --with-deps chromium webkit
pnpm test:react:browser
pnpm test:react:browser:webkit
```

Both browsers use native taps to select shapes and activate undo/redo. Chromium
uses trusted touch drags; WebKit uses DOM touch PointerEvents for resizing.
Assertions cover geometry, the React inspector, history, and isolation from the
second canvas. These are interaction checks, not a physical iOS or WebKit visual
rendering check. The React 18/19 CI matrix runs both browsers.

The shared React editing fixture uses `createCanvasRuntime({ appOptions:
{ maxEntities: 16_384 } })`. Both canvases and their internal entities share this
budget; `maxLimboComponents` follows `maxEntities`. This limits preallocated ECS
storage for these small regression scenes. The documentation playground and
framework starters retain the default runtime, since they also import user
documents. The library's production defaults are unchanged.

For manual comparison, run `pnpm dev:react-tests` and open
`http://127.0.0.1:4177/` or
`http://127.0.0.1:4177/?maxEntities=4194304` in separate browser contexts.
The fixture accepts `maxEntities` and `maxLimboComponents` query overrides,
including invalid values used by the runtime error tests. Chromium's CDP
`Runtime.getHeapUsage().backingStorageSize` reports external storage such as
ArrayBuffers and external strings, not total process memory or GPU allocations.
Compare after both canvases report ready; startup timings also depend on Vite
warmup and browser caches.

The React fixture prebundles the built React, ECS and Web Components entries in
Vite. This avoids requesting hundreds of individual workspace modules on every
new test page. Its dependency cache is separate from the source fixtures, and
each server startup rebuilds it so that local package rebuilds cannot leave
tests running against stale bundles. Build the packages before starting the
server; restart it after rebuilding them.

`device-api` stays outside dependency optimization so that Vite can resolve the
shader compiler's lazy WASM URL relative to its original module. An explicit
alias resolves that dependency from the prebundled chunks, where pnpm's
package-local dependency links are no longer available.
The initial dependency scan also starts at its built entry, so `@antv/util` and
`eventemitter3` are discovered before any test page loads. Otherwise Vite finds
them after serving the page and reloads it during pending dynamic imports.
When checking this configuration, start a new fixture server and run a
documentation case first; warming `/` beforehand can hide the startup failure.

In a local Chromium/SwiftShader comparison, five fresh browser contexts after
one discarded Vite warmup reduced resource requests from 918 to 93 and median
navigation-to-ready time for both canvases from 2.09 s to 1.38 s. These numbers
measure page startup, excluding server startup/prebundling; they are not a CI
duration guarantee. Use the same browser, capacity, cache conditions and ready
checks when comparing changes. Do not reuse browser contexts across samples.

`.github/workflows/react.yml` builds and checks each React version once, then
restores its ESM/CJS build artifact into independent browser jobs. Each version
runs two Chromium shards and three WebKit shards, with one worker per runner
and the existing per-test WebKit isolation. Sharding distributes individual cases
evenly rather than keeping large files together; tests still run sequentially on
each runner. Only the selected browser is installed
on each runner. New commits cancel obsolete runs for the same PR or branch.

The existing `react (18.2.0)` and `react (19.2.3)` checks remain the merge gates.
Both require the complete checks/browser matrix to succeed; failures, skipped
jobs and cancellations cannot turn either gate green. `pnpm test:tooling`
discovers the actual tests and verifies each browser's shards cover them exactly
once for both React versions. Local unsharded commands still run the entire suite.

To run a CI shard locally, after the package build:

```sh
pnpm test:react:browser --shard=1/2
pnpm test:react:browser:webkit --shard=1/3
```

Each browser job uploads JSON results, setup/body/teardown timing summaries, and
failure screenshots/traces for seven days, including hidden files. Reports are
available for successful runs too. Use `--reporter=list,./scripts/browser-timing-reporter.mjs`
to generate timing reports locally. Set `PLAYWRIGHT_JSON_OUTPUT_FILE` and add the
`json` reporter to also save machine-readable results.

React suites using `isolated-webkit-test` attach a bounded `browser-lifecycle`
event trail on failure: navigation, page close/crash, Vite messages, page errors,
failed requests, and Chromium execution-context destruction. Capture uses
host-side state, so it also works when `page.evaluate()` cannot run. This adds
diagnostic evidence for the intermittent React 19 selection failure; it does not
claim that its underlying cause has been fixed. Keep assertions and retry policy
unchanged while investigating.

The crop suite's initial edit is submitted once and its commit result is polled
as plain page state. Repeated Chromium runs reproduced CDP's `Promise was
collected` while awaiting that edit, which Playwright reports as a destroyed
execution context even though the page did not navigate and the edit committed.
Cancellation or rejection still fails setup; polling never replays the mutation.

Drawing preference checks in `__tests__/react/browser/drawing-preferences.spec.ts`
mount the real settings controls with two React canvases. They cover history and
redo preservation, uncommitted document changes, validation and recovery,
canvas/tool isolation, legacy and layered paint, and actual rectangle/pencil
creation. The React 18/19 matrix runs these checks in Chromium and WebKit.

## Commit checks

`pnpm test:tooling` verifies that ESLint actually checks TypeScript, TSX, and Vue,
understands their runtime globals, and excludes generated, cached, and vendored
files. The application in `packages/app` retains its own ESLint configuration.
`pnpm lint` checks the remaining repository with zero warnings allowed; CI runs
the same command, while the commit hook checks changed files.

Normal commits check every staged matching file. During a merge, the hook checks
staged files that differ from the incoming `MERGE_HEAD`, including conflict
resolutions and additional staged edits. Unmodified incoming files are
excluded, so merging upstream does not rewrite unrelated files. A temporary Git
repository regression test exercises both modes, including paths with spaces.

Markdown processing runs sequentially: case corrections, Prettier, then
MarkdownLint. Prettier owns list numbering and spacing (`MD029` and `MD030` are
disabled), avoiding conflicts with the repository's four-space Markdown indent.
Nested lists use the same four-space indent in MarkdownLint (`MD007`).

### ECS text rendering and editing

`ecs-text.spec.ts` uses local Gaegu and Noto fonts, the ECS renderer, and the Spectrum text editor. It compares glyph ink against Canvas, counts rasterization and atlas uploads during actual transformer resize gestures, checks atlas invalidation for new content/fonts, and verifies editor corners after rotation, camera changes, flips, and parent transforms. Both Chromium and WebKit run this suite.

Manual check: open `/example/pretext`, enlarge the text containing `hijk`, resize repeatedly, rotate from outside a corner, and double-click to edit. The `j` descender should remain complete, resizing should reuse existing glyphs, and the editor should retain the text angle.

Blend-mode regressions compare GPU pixels (including alpha) with native Canvas2D
for the 16 CSS modes, and with clamped channel-sum references for linear burn and
dodge. They cover node and paint-layer blending, transparent backdrops, node
opacity, path fills plus strokes, text, clipping, three-layer accumulation and a
normal draw after the blended nodes. Chromium and WebKit both run these checks,
including a forced WebGL1 fallback. The SDF cases also guard against mediump
packed-flag overflow on mobile GPUs.

## Lottie import baseline

`lottie.spec.ts` compares fixed frames of ECS output against the pinned
`lottie-web` Canvas renderer: position animation, animated single-path trim
returning to full coverage, reversed trim endpoints, wrapped offsets and empty
static round-cap trims. Silhouette comparisons allow a one-pixel edge difference;
interior color/alpha checks still detect missing geometry or unintended fading.
The same fixture verifies autoplay=false, seek/stop, repeat rendering, unrelated
node preservation and cleanup on player/canvas destruction. Pure ECS-folder
specs cover clock continuity, finite/infinite loops, forward/reverse segments,
trim arithmetic and non-mutating JSON-pointer diagnostics.

These are scoped import regressions, not a whole-format compatibility suite.
Text, masks, effects, multi-path/fill trim and other unsupported features remain
listed in lesson 36. Lottie tests run in Chromium and the separate WebKit suite.

## 3D gizmo projection and gestures

`webgl1-3d.spec.ts` rejects WebGL2 context creation to exercise the real WebGL1
fallback in Chromium and WebKit. It checks unlit imported vertex colors,
authored tangent handedness, multiple lights, and both directional and point
shadow maps. Pixel comparisons detect missing draws and incorrect lighting;
console errors also catch GLSL ES 1.00 compilation failures.

`mesh-gpu-cache.spec.ts` checks real WebGL geometry uploads for mesh and extrusion
pose/material edits. It verifies visible green material pixels, zero mesh geometry
allocations during those edits, and one replacement upload after switching a mesh
to a sphere. It also checks zero model-uniform uploads and layer-list scans during
idle/camera-only frames, plus layer renaming and selection after idle frames.
Its isometric camera case orbits 12 extruded Paths with holes through ten view
angles, checks that geometry arrays retain identity and no GPU geometry buffer is
reallocated, and attaches the measured ECS frame-boundary durations as JSON.
These durations are diagnostic samples, without an absolute CI time threshold.
The ECS tests separately verify same-frame in-place geometry edits,
allocation rollback, deferred uniforms, multi-canvas ownership and disposal.

`gizmo.spec.ts` runs the complete 3D renderer in Chromium and WebKit. It checks
pointer commits, undo/redo, and Escape cancellation. GPU pixel assertions locate
the Z arrow independently of the picker on landscape and portrait canvases,
including DPR 2, camera zoom/rotation, and positive/negative object depth. The
same visible handle must start a translation and map a known CSS-pixel movement
to the expected document depth. A separate overlap check verifies that the
visible X arrow receives the press where it covers a rotation ring.

Pure projection/constraint math, tilted local rings, depth-plane dragging,
multi-canvas lifecycle, and history are also covered by ECS Jest tests. Standard
camera math is tested separately from these linked-camera browser scenarios.

`gizmo-worlds.spec.ts` checks GPU pixels on two canvases in one World, destroys
one canvas while continuing to edit the other, and exits/restarts the App with
fresh canvases. A separate test attempts a concurrent World and checks that its
expected Becsy rejection cannot replace the active renderer. Becsy still forbids
concurrent Worlds sharing component types; this is failure isolation, not support
for simultaneous Apps. Both tests run in Chromium and WebKit.

ECS resource tests keep references to submitted bindings and inspect their
buffers after every draw has been recorded. This catches multi-selection UBO
overwrites with deferred submission semantics. Browser tests currently use
WebGL; they do not certify a native WebGPU backend.

`gizmo-extrude.spec.ts` checks rectangle extrusion through the full renderer:
XY preview/commit with an independently sampled arrow pixel, cancellation,
undo/redo, and Z movement that preserves thickness through deletion and document
reload. It also guards clearing a 3D selection and disabling extrusion before
resizing with the 2D transformer.
These cases run in both browsers; parent-coordinate conversion, local rotation
and source/companion invalidation are covered separately by ECS tests.

`gizmo-invalidation.spec.ts` changes the linked camera or source document while
mesh/extrusion handles are held. It checks rollback to the current document,
ignoring a late release without a history entry, and a fresh drag in the new view.
Both Chromium and WebKit run these cases.

`gizmo-layout.spec.ts` runs the actual Yoga plugin with mesh and extrusion children.
Changing padding or flex-grow during a held gesture updates computed coordinates
without persisting those geometry fields to the document. The tests check safe
cancellation, preserved layout, ignored late release, and a fresh drag followed
by Escape back to the computed origin. Both browsers run these cases; ECS tests
also cover ancestor changes, per-axis rollback and independent canvases.

The Path instancing documentation fixture mounts the actual bilingual Vue demo
with both Core and ECS canvases. It starts the shared example world with an
explicit capacity of 16,384 entities; the production example and App defaults
are unchanged. Counters wrap only each canvas's own WebGL context and device
frame methods, and restore them on unmount. Regression checks compare real
submissions, original document data, raster exports and teardown. The external
Core device retains its startup fallback resources; lifecycle checks snapshot
that baseline and require every later native allocation to be released. The ECS
world also retains its shared export device until the world exits; each ECS
canvas releases all of its own native resources.

The mixed-renderer fixture exercises the same five-primitive scene in Core and
ECS, with grouped and interleaved painter order. Small Chromium/WebKit tests
verify visible pixels, ordering controls, real native work and teardown. The
full 1,000/10,000-object matrix runs separately with `pnpm bench:mixed-renderers`;
see [the measurement contract](../../docs/mixed-renderer-benchmark.md).

The Core text lifetime regression uses full glyph and underline drawcalls with
both the default legacy planner and the ordered planner. Repeated document replacement,
culling and scene-graph reentry must release shape-owned buffers/textures, keep
pixels and picking stable, and preserve complete raster exports. Native object
counts must return to the device startup baseline after canvas destruction;
program/input-layout caches may remain live while the canvas is running. The
companion unit suite checks multiple owned drawcalls, removal before the queued
submission, fresh drawcalls on reentry, and shared-batch survivor ownership.

The Core/ECS glyph-atlas regression compares requested-glyph generation with an
explicit ASCII-preload control at readable zoom. It checks native-resource
teardown, unchanged camera-only atlas work, new Greek/CJK character edits and
complete PNG exports in both backends. Pixel comparisons account for edge
antialiasing after atlas repacking. The separate `pnpm bench:glyph-atlas` command
measures cold atlas work and steady-state frames with the mixed-scene contract.

The paired glyph-sharing suite compares shared immutable snapshots with a private
atlas control, including AB/BA layout, live peers after deletion, copy-on-write
edits, already-loaded FontFace additions, bounded three-state edit cycles and
complete raster exports. Each drawcall owns at most two snapshot leases, all
released on retirement. Custom adapters or environments without observable font
state use private snapshots. A separate `pnpm bench:glyph-sharing` command records
cold resources plus pan and 1% color-edit CPU frames for both renderers.

## Workflow stress interaction

`workflow-interaction.spec.ts` loads the shipped example with 2400 nodes and edges, then checks trusted navigation, dragging with rendered curve endpoints, per-node prompt settings, complete JSON download contents, replacement by a 24-node graph and strict GPU teardown. It runs in Chromium and WebKit at DPR 1 and a 1500 × 980 viewport, with no benchmark hooks or FPS/latency thresholds. See [acceptance scope and Core/ECS coverage](../../docs/workflow-interaction-acceptance.md).

The Workflow interaction file also cancels both growth and shrinkage after a real partial scene commit. It requires positive GPU/Blob URL/RAF ownership before cancellation, complete release after pagehide, stable engine frame count and no late target-graph publication. These are lifecycle correctness checks, not performance measurements.

The same Workflow file checks JSON download activation failures and retirement during/after activation. Native URL and timer probes require immediate cleanup, no late success/error toast after retirement, a working editor and complete retry after a live failure, and no new download when a retired button is clicked. A microtask checkpoint observes positive URL/cleanup/toast ownership before cancellation. These cases complement the paired Core/ECS screenshot-download contract below.

## Screenshot download ownership

`screenshot-download.spec.ts` checks Core's public `ImageExporter.downloadImage`
and ECS's WebComponents `DownloadScreenshot` consumer in a real Becsy World.
The fixture renders a small Core scene and feeds the same encoded payload to
both download paths; the ECS renderer and full-precision export remain covered
by the existing renderer suites. Actual downloaded PNG/SVG bytes and filenames
must match the source, and ECS still emits its screenshot event when
`download: false` without allocating a Blob URL.

Repeated raster downloads must revoke every native URL after the browser has
had time to acquire the file. A synchronous activation failure and `pagehide`
during activation must release immediately, once, including cancellation of the
pending cleanup timer. A later download and the legacy MouseEvent fallback must
still work. Probes delegate native URL creation/revocation; only the activation
failure/exit cases replace the anchor's click method and restore its exact
property descriptor. Chromium and WebKit run the same cases; these are download
transport/lifecycle checks, not throughput or physical Safari certification.

## Binary export download ownership

`binary-download.spec.ts` exercises `.ic` document download, synchronous and
asynchronous GLB API export, and the real WebComponents animation-output consumer.
The ECS fixture renders a small extruded scene with the production plugins and
exports its actual document/mesh data. Animation uses a real two-frame GIF from
the existing codec in a minimal Becsy World. Binary bytes, filenames, scene data,
legacy click fallback, the animation fallback filename and download-disabled
return values/events must remain intact.

Native URL and function-timer probes verify activation failure, cancellation
through `pagehide` during activation, and a microtask checkpoint after native
activation with a live URL and cleanup timer. Cleanup removes temporary anchors,
revokes exactly once, cancels the timer and permits a later download in the same
document. A URL-allocation failure also removes `.ic`'s already-attached anchor.
The fixture terminates its ECS owner explicitly after these transport checks;
`pagehide` here targets download ownership, while Workflow's separate suite
checks application retirement. Synchronous transport errors continue to propagate.

ECS and WebComponents each keep a package-private helper; no new public API or
cross-package private import is required. Core's existing image exporter already
meets the matching ownership contract. The paired Core/ECS PNG/SVG suite runs
alongside these cases. Real file transfer is checked through download streams in
Chromium and WebKit; GIF/WebM encoding, 3D rendering accuracy and document
validation retain their existing dedicated suites. These are resource and data
checks, without a new hardware/FPS claim.

## UI export download ownership

`ui-download.spec.ts` mounts the production React `InfiniteCanvas`, its
`DocumentControls` documentation consumer, and Spectrum navbar. It triggers the
rendered document button or the Figma submenu's actual `change` listener. The
fixture uses native Blob URLs and download streams, with one-shot factory, href
setter and click faults that restore the exact original methods/descriptors.
Each failure must remove temporary anchors and release any allocated URL; two
subsequent downloads must retain their exact filename, complete JSON bytes and
unchanged source scene. React reports failures through its alert; Spectrum keeps
its existing warning behavior. The Figma converter is unchanged.

The source harness resolves the React adapter and its lightweight events entry
from source, so these cases need no built workspace artifacts. Chromium and
WebKit run the same six cases. The paired Core/ECS PNG/SVG suite covers the common
resource contract; Core's existing image exporter already creates its anchor
before allocating the URL and protects activation/property failures. These UI
checks make no new frame-rate or performance claim.

## Spectrum navbar shortcut ownership

`navbar-lifecycle.spec.ts` mounts two production Spectrum/React canvases in one
ECS world and sends native Meta+Z / Meta+Shift+Z. Removing a navbar, including a
queued Lit update after removal, must immediately stop its shortcut. Reconnecting
the same element repeatedly must restore exactly one undo/redo handler; an edit
barrier checks that each key applies one history step in the focused canvas.

A small HTMLElement uses Lit's real `ContextProvider` to replace only the navbar's
API context, without changing either canvas's own API or document. The old host
must release immediately, the new host must gain one listener after the component
update, and switching back must retain both histories. API destruction and a
subsequent navbar reconnect must never rebind a retired owner. Native listener
probes delegate add/remove calls and observe the navbar's one-listener delta over
the two unchanged React delegation listeners per host; unmount returns to that
framework baseline. The source scene, keyboard events and APIs are not mocked.

Chromium and WebKit run the same cases. The recent UI download suite protects the
same navbar's Figma export, while paired Core/ECS wheel-burst tests cover unchanged
input/navigation behavior. Core has no Spectrum history navbar; its native input
subscriptions remain owned by its existing DOMEventListener destroy hook. This
is UI ownership and history correctness, with no renderer or performance change.

## Pending Figma export ownership

`navbar-export-lifetime.spec.ts` holds the genuine Figma entry module's HTTP
response while the rendered navbar awaits its dynamic import. It retires the
owner through detach, reconnect, API replacement, an API round trip, destruction
or full unmount, then joins the same native module promise. The old request must
allocate no JSON Blob URL or anchor and trigger no download. Reconnecting to the
same API cannot revive it. Native imports still finish; the guard invalidates
their UI continuation rather than canceling browser module loading.

Surviving controls then download twice through the actual converter and native
file stream. Complete JSON bytes, filename, URL release, both documents and their
history availability must match the intended owner. Two HTTP-failure cases keep
live warnings and discard late warnings for retired controls; native undo in the
other canvas still works. Probes delegate native URL creation and revocation;
conversion and scene/history APIs are not mocked.

Chromium and WebKit run the same eight cases alongside the keyboard and UI
export regressions. The paired Core/ECS PNG/SVG suite checks their common download
contract. Core has no Figma navbar or equivalent lazy converter entry; neither
renderer nor its export precision changes. These are lifecycle/data checks,
without new frame-time or speedup claims.

## Native file import ownership

Document imports share the existing image picker fallback: when the File System
Access API is unavailable, a native input click opens the chooser. This avoids
WebKit’s exposed but ineffective `showPicker()` implementation. Tests drive the
rendered menu listener from a trusted native button click.

`navbar-import-lifetime.spec.ts` uses real native file inputs through the supported
native-input fallback. Delegated FileReader/File.arrayBuffer probes retain
only completion notifications, leaving original bytes and parsers intact. Both
`.ic` JSON and the existing `Untitled (2).fig` binary fixture cover detach,
reconnect, API replacement/round trip, API destruction, unmount and retirement
immediately after the real public import method enqueues its edit.

Retired reads must never call another API. An already-enqueued, unexecuted import
must resolve false after cancellation and leave surviving documents, history
availability and collaboration stamps unchanged. Each live retry must import into
the intended canvas, preserve its peer, and undo/redo one transaction. History
content comparisons retain every data field while accounting for version stamps
and the equivalent absent/false deletion default; cancellation snapshots are exact.

The navbar's binding AbortController supplies the existing ECS import queue signal.
It does not close an OS file picker or stop native reads/module loading; stale
continuations are ignored and queued edits are canceled before execution. Existing
API guarantees do not provide rollback once an edit is executing. Core has no
corresponding file-picker navbar; paired Core/ECS PNG/SVG resource checks remain
part of validation. No renderer, parser or export precision changes are involved.

## Native clipboard cut ownership

`navbar-cut-lifetime.spec.ts` drives the rendered Cut menu listener from a trusted
native button click. It delegates `navigator.clipboard.writeText` to the browser
and retains only a successful write's completion notification. Chromium grants
clipboard-write permission inside the isolated test context; WebKit uses the
trusted gesture. Native writes and ECS edits run their production implementations.

Seven cases cover detach, reconnect, API replacement/round trip, API destruction,
unmount and retirement immediately after the real public edit method queues the
delete. Retired commands preserve surviving documents (including collaboration
stamps) and history availability exactly. Queued cancellation resolves false.
A live retry copies the correct canvas payload, deletes only that canvas's
selection and supports a single undo/redo transaction. Tool activation and
selection use separate edits so changing tools cannot clear the test selection
later in the same frame.

Navbar cuts pass the existing binding signal through `executeCut` and
`editLayerStructure` to the ECS edit queue. The new optional signal keeps existing
callers' API-destruction ownership and snapshot checks; abort forwarding listeners
are removed when each command settles. A completed OS clipboard write cannot be
rolled back, and cancellation does not undo a deletion already executing. Core
has no corresponding navbar/queued edit API; paired Core/ECS download contracts
remain in the validation group. No renderer or performance change is claimed.

## Pending navbar paste ownership

`navbar-paste-lifetime.spec.ts` covers real rendered menu listeners and native
ClipboardItem/Blob/ClipboardEvent parsing. Chromium delegates actual OS clipboard
writes and reads after granting clipboard-read/write in its isolated context.
WebKit uses a controlled read provider returning native ClipboardItems because
OS read authorization can require an interactive Paste prompt. These WebKit
cases validate UI/parser/queue ownership, not system clipboard authorization.
Read probes retain successful completion notifications, observe actual native
getType/text completion, and leave bytes and production parsers unchanged.

Text and cloned node trees cover detach, reconnect, API replacement/round trip,
API destruction, full unmount and retirement immediately after a genuine queued
edit. SVG, HTML, PNG and Mermaid also cover queued cancellation. Canceled work
preserves surviving documents, collaboration stamps and history availability
exactly. Live retries target the intended canvas, preserve the peer, retain cloned
hierarchy and support one undo/redo transaction; only post-history content checks
normalize collaboration stamps and absent/false deletion defaults.

The genuine Mermaid module response is held across reconnect to ensure a retired
continuation cannot style/insert nodes or fall back to text. The image host upload
hook is held after real decoding/FileReader preparation and bitmap release; late
completion must not insert, and a retry succeeds. Neither converter nor image
insertion is replaced. A denied clipboard-read case disables Paste and permits a
live retry. Declarative sp-opened binding uses the navbar as event context instead
of the old unbound listener, and late availability reads ignore retired bindings.

The existing navbar binding signal flows through executePaste, all node insertion
paths, Mermaid conversion and the existing image API into the ECS edit queue.
Standalone paste callers also retire on API destruction. Native reads, module
loads, conversion and host uploads may still finish; cancellation prevents their
unexecuted document writes and cannot roll back a running edit. Core has no
matching Spectrum navbar/queued editing API; paired Core/ECS PNG/SVG resource
contracts remain in the validation group. Rendering, export precision and
performance behavior are unchanged.

## Context menu, clipboard and drop ownership

`context-menu-lifetime.spec.ts` mounts two real Spectrum/React canvases in one
ECS world. A Lit ContextProvider changes only the context menu's API. Native
ClipboardEvents with real DataTransfer objects cover cut/paste across detach,
reconnect, API replacement/round trip, destruction, unmount and retirement after
an actual queued edit. Event data is cleared immediately after dispatch. Canceled
work preserves surviving full documents (including collaboration stamps) and
history availability exactly; live retries support one native undo/redo transaction.
Only post-history content comparisons normalize stamps and deletion defaults.

The public Spectrum Overlay.open factory delegates to the genuine factory and
holds only its completion notification. Late results must remain disconnected
and disabled after retirement, and newer menu requests supersede older ones.
Native right-click must keep the current menu open; API rebinding closes it and
old rendered actions cannot act on the replacement API. Repeated close/rebind
cycles return focus-trap, root cancel, global listener and body overflow state to
a warm baseline. Listener probes preserve native capture identity, once and abort
cleanup; the overlay/renderer and event dispatch are not replaced. The menu omits
Spectrum's anonymous once-pointerup immediate-close workaround, whose subscription
has no cancellation handle; the modal stack already protects its opening gesture.

A genuine native clipboard-write completion is also held across menu reconnect;
it must not delete the old selection. Chromium grants clipboard-write in the
isolated test context and WebKit uses a trusted rendered-menu click.

Menu clipboard availability and paste use a controlled read provider returning
native ClipboardItems in both engines. Permission denial stays disabled and late
availability results belong only to the current overlay. These cases test
ownership and genuine parsing/insertion, not OS clipboard authorization. Native
clipboard events use their own DataTransfer and need no clipboard permission.
SVG file text and the public image upload boundary hold real preparation results;
late completion after reconnect must not insert. Plain text drop also covers
queued cancellation. A URL image's actual PNG network response is delayed across reconnect; the real
image API must finish with AbortError without inserting or falling back to text.
SVG conversion, PNG decoding/FileReader and insertion remain real, with undo/redo
and peer-document checks on live retries.

One context-menu binding AbortSignal flows through existing cut/paste/drop helpers
to the ECS edit queue. The same binding owns eight native canvas listeners and
pending/current overlays. API changes retire the binding synchronously; reconnect
creates a fresh one. Pending I/O may finish, but unexecuted edits cannot survive
retirement; an edit already executing is not rolled back. This shared Spectrum UI
is ECS-backed; Core has no corresponding context-menu/queued edit API. Paired
Core/ECS PNG/SVG export regressions remain relevant; no renderer behavior or new
performance improvement is claimed.

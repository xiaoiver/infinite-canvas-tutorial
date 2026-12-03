# Workflow document queries without borrowed records

The built-in Workflow engine needs an Entity for its batching hints and sampled
connection geometry, and scalar counts for its status. Previously these callers
read mutable serialized nodes first. Each `getNodeById(id)` scanned the document
array even though `API` already maintained an ID-to-Entity map.

## Contract

-   `API.getEntity(id)` directly reads that map. The existing SerializedNode form
    remains supported; missing or removed IDs return undefined. The map belongs to
    one API/canvas and follows existing insertion, deletion and history updates.
-   `API.getNodeIds()` returns a fresh string array in the current document order.
    Mutating or retaining that array cannot mutate or retain document records.
    It projects through the existing `getNodes()` dispatch, preserving custom views
    and StateManagement behavior. It still performs an O(N) scan/allocation.
-   Workflow uses direct Entity lookup after updates and for connection samples.
    Counts make one pass over projected IDs from the actual engine document.
    UI graph counts are not substituted for renderer/document validation.

This does not make the whole API immutable or owned. Live getters, observers,
shallow exports/duplication, input aliases and the diagnostic `replayDocument`
remain as audited in [the ownership audit](workflow-snapshot-boundary-audit.md).
The new projection still calls the existing getter internally. No escape tracker,
revision certificate, Snapshot reuse or comparison shortcut is enabled.

## Core and ECS

This lookup chain is specific to ECS's serialized document and Entity map.
[Core Canvas](../packages/core/src/Canvas.ts) exposes a Shape tree directly;
[Shape](../packages/core/src/shapes/Shape.ts) already carries a primitive numeric
uid. Core callers do not need ECS's serialized-node-to-Entity conversion. There
is no new unused Core API or change to either backend's snapshot semantics.
[Core controls](../__tests__/unit/core-owned-snapshot.spec.ts) continue to exercise
real Shape serialization, nested clone isolation and the absence of a certified
history nonce; [snapshot controls](../__tests__/unit/core-history-snapshot.spec.ts)
retain the existing comparison rules.

## Validation

The [ECS document tests](../__tests__/ecs/history-document.spec.ts) cover detached
ID arrays, current order, retained arrays, deletion, undo/redo, replacement/empty
documents, getter dispatch, string/object Entity lookup compatibility, missing
IDs and two-canvas isolation. A throwing getNodes spy proves direct Entity lookup
does not scan the document. Exported document values remain unchanged by reads.

The existing real Workflow browser regressions cover 24/2400 nodes, completed
trusted pointer drags with ordinary/profiled captures, rendered connection
endpoints, navigation, scene replacement, settings/export, palette ownership,
partial-load teardown and download cancellation. They retain native WebGL and
resource assertions.

Timing measurements use the existing completed-drag driver, separately from these
correctness controls. Fewer array scans alone do not demonstrate smoother zoom or
a frame-time improvement. Cloud software WebGL is not a hardware FPS result.

## 2400-node completed-drag pilot

[Four full captures](workflow-document-projections-benchmark.jsonl) preserve source
metadata, per-input frames/native counters, validation outcomes and teardown.
The baseline is `3e70de8` (tree `91d77cfa`, identical to #781's `c0bac16` merge);
the candidate is `9829dc4` (tree `13578046`). Both were clean, with the same frozen
lockfile. The final PR also adds this results documentation/artifact.

On 2026-12-03, runs were sequential: before ordinary/profiled, then after
ordinary/profiled. Each used the existing driver, 2400 cards + 2400 edges + one
selection record (4801 document records), Chromium 149.0.7827.55 software ANGLE,
Node 24.22.3, a 1500×980 viewport, 1148×914 CSS-pixel canvas and DPR 1. Each
completed 20 trusted pointer moves over the same round trip, with the selected
card and rendered connections validated. The fit view actually showed **6 cards,
6 edges and one selection**; this is not a 2400-visible-card overview measurement.

| Capture         | Engine CPU p50 / p95 (ms) | Input-to-frame p50 / p95 (ms) | All / pre-input / straddled frames |
| --------------- | ------------------------- | ----------------------------- | ---------------------------------- |
| Before ordinary | 12.8 / 27.0               | 14.1 / 27.8                   | 24 / 4 / 0                         |
| After ordinary  | 10.7 / 19.0               | 11.4 / 19.8                   | 30 / 10 / 0                        |
| Before profiled | 10.9 / 24.8               | 11.3 / 25.5                   | 29 / 9 / 0                         |
| After profiled  | 9.1 / 17.8                | 9.4 / 18.2                    | 26 / 6 / 0                         |

Engine CPU means the whole engine executions completing after receipt of an
input, not GPU duration or presentation FPS. Every capture has 20 matched
post-receipt executions; pre-input idle frames are excluded from that timing
comparison. There were no straddled executions. Profiled Snapshot p50/p95 was
3.9/10.9 ms before and 3.7/9.9 ms after; ordinary mode does not time Snapshot.
Neither Snapshot nor its acquisition algorithm was changed.

All four native totals match: 80 drawcalls, 79,230 indices, 80 non-indexed
vertices, 100 buffer uploads / 385,552 bytes, and 40 uniform uploads / 7,680 bytes.
There were zero buffer creations, deletions or allocations during the trajectory.
Allocated GPU buffer bytes stayed at 25,172; both contexts' live resources stayed
at a combined 15 buffers, 19 textures, 4 programs, 8 shaders, 12 framebuffers and
4 vertex arrays. Teardown, pending cancellation, retired-input rejection and
post-retirement frame stability passed in every capture; WebGL errors were zero.

This is one sequential pilot pair per mode, without a randomized or repeated
sampling design. Scheduling, JIT/GC and software rendering vary between runs;
the lower observed CPU timings do not establish a stable gain or hardware zoom
smoothness. Core does not run this ECS Workflow workload, so these numbers are
not presented as Core performance data.

Reproduce on each clean source revision after frozen installation:

```sh
WORKFLOW_DRAG_COUNT=2400 WORKFLOW_DRAG_OUTPUT_DIR=.test-results/projections \
  pnpm exec playwright test -c playwright.workflow-completed-drag-bench.config.ts
```

Recompute all summaries directly from the committed full captures:

```sh
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs';
import { summarizeCompletedDrag } from './scripts/workflow-completed-drag-tools.mjs';
const file = 'docs/workflow-document-projections-benchmark.jsonl';
for (const line of readFileSync(file, 'utf8').trim().split('\n')) {
  const { comparison, mode, data } = JSON.parse(line);
  console.log(JSON.stringify({ comparison, mode, summary: summarizeCompletedDrag(data) }));
}
JS
```

Local verification passed: 243 ECS tests (7 suites), 64 Core tests (4 suites),
267 tooling tests, full ESLint, Workflow/browser and separate backend-test
typechecks, Markdown checks, and 12 Workflow browser tests in **each** Chromium
and WebKit. Browser tests retained native WebGL, assertions and timeouts; only
the local host dependency preflight was skipped. The first local test invocation
used five nonexistent suite paths and assumed undo restored the original array
order. Those test-selection/baseline mistakes were corrected; the final tests
assert the actual document order and all listed suites passed. No production
runtime/history behavior was changed to satisfy that assumption.

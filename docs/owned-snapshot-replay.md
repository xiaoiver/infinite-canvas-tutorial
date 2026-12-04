# Owned snapshot costs on captured Workflow elements

## Decision and scope

This follows [the complete unchanged-input transition controls](full-snapshot-transition-shadow.md)
and [#786](https://github.com/xiaoiver/infinite-canvas-tutorial/pull/786).
Before migrating the normal Workflow API to exclusive ownership, measure the
existing Node-only shadow's admission and commit costs on real record layouts.

The replay adds a benchmark, retained evidence and CI validation. It changes no
Core/ECS runtime package, UI behavior, public document/history/collaboration
contract or default. The later DOMPurify security follow-up below updates its
shared sanitizer dependency separately. Every shadow commit still runs the full original
comparison and validates the candidate. No production fast path is enabled.

The measured shadow does not demonstrate a speedup. Its full-oracle commits stay
in the same cost range as complete comparison. Admission is a separate one-time
cost in this fixture, and individual writes have a separately measured cost.
These results establish neither live Workflow eligibility nor interaction
performance. A large ownership migration and any skipped comparisons still need
an independently qualified runtime producer.

## Inputs and measurement boundary

[The runner](../scripts/owned-snapshot-replay.bench.spec.ts) decodes the original
[snapshot input archive](snapshot-values-inputs.jsonl.gz). These are the actual two
Maps captured before one unchanged and one programmatic-edit comparison, with
2400 generated cards, 2400 edges and one selection record. The existing
[provenance manifest](snapshot-values-data-provenance.json) documents the public
generated workload; no new browser/user document acquisition occurs.

The runner validates both captured transitions with the actual ECS Snapshot class
before measuring anything. Each Map has 4801 records, zero shared previous/live
record roots and 49 finite nonces. Neither versions nor references become proofs.
No record values are removed, normalized or assigned invented nonces.

Timing uses current Snapshot methods bootstrapped from the captured values.
App state was not part of these input captures: calls use undefined and the
backend's default fixture state. This is element-replay cost, not complete API
record/notification/history cost.

Four operations are distinguished:

-   Admission constructs an independent owner, validates finite plain data, detaches
    the Map/record graph and protects it. Its bootstrap and validation commits are
    outside this timer. There are three admission warmups and 15 retained samples.
-   Unchanged commits pair the ordinary full comparison with an owned shadow commit
    that still runs that full comparison, checks reuse and constructs diagnostics.
-   Stable omission is an explicitly constructed control: remove `edge-0-0` from
    the unchanged capture, bootstrap a real tombstone, then repeatedly omit it.
    It is not a captured user deletion. Both paths must preserve fresh Map/Snapshot
    signals while retaining unchanged records and generated deletion metadata.
-   Dirty commits alternate the one actually changed `node-0-2` record between its
    captured old and new values. One owned write and the following full shadow
    commit have separate timers. Every iteration changes exactly that record;
    dirty transitions never become unchanged candidates.

Three fresh Node/Jest processes ran serially after local installs, builds and
other tests stopped. Each commit case has 20 warmups and 100 retained samples.
Baseline/shadow order alternates within each pair. Setup, assertions, document
bootstrap and output serialization stay outside operation timers. The shadow
measurements include its proof checks, full oracle, differential validation and
primitive/ID diagnostic construction; they are not the cost of a hypothetical
future production shortcut. GC pauses are not removed.

## Results

The table reports the minimum and maximum of each run's own p50 or p95, not a
pooled percentile, confidence interval or browser frame measurement. All complete
samples, source/input hashes, counts and per-run percentiles are retained in
[three raw JSONL records](owned-snapshot-replay-results.jsonl).

| Operation                                          | Run p50 range, ms | Run p95 range, ms |
| -------------------------------------------------- | ----------------: | ----------------: |
| Admission, detach and protect                      |     96.115–99.822 |   109.231–120.124 |
| Unchanged: full baseline                           |     26.778–29.138 |     30.676–32.579 |
| Unchanged: shadow including full oracle            |     26.002–28.031 |     29.034–32.258 |
| Stable omission: full baseline                     |     27.364–29.658 |     31.648–35.276 |
| Stable omission: shadow including full oracle      |     28.449–30.246 |     32.092–36.909 |
| One-node edit: full baseline                       |     26.634–28.817 |     30.500–32.690 |
| One-node edit: owned write only                    |       0.118–0.124 |       0.172–0.317 |
| One-node edit: shadow commit including full oracle |     27.358–28.810 |     30.264–33.723 |

Small differences between these paired paths are not interpreted as a benefit:
their source ownership/representation and diagnostic work differ, and the
original comparator always executes. No multiplier, FPS or smoothness claim is
made. The captured 2400-node workload identifies the document size; this Node
replay has no viewport, visible-count measurement, renderer or native draw call.
It does not replace the earlier native completed-drag or continuous-navigation
measurements, and its milliseconds must not be compared directly with Chromium
or browser-profile timings.

Each unchanged/stable-omission owner calls the full oracle 120 times per run and
matches 120 replay candidates. Each dirty owner also calls it 120 times and
proposes zero unchanged candidates. Those counts describe this independently
owned replay, not normal UI qualification. Reports explicitly retain
`runtimeEligible: false` and `liveWorkflowEligibilityMeasured: false`.

All admitted owners are retired in finally blocks. The last populated owner has
9602 source-plus-snapshot record slots before disposal and zero afterwards.
These are private lifecycle counters, not a heap measurement. Native/GPU resources,
heap retention, live producer ownership and browser interaction remain unmeasured.

## Core and compatibility

Core is evaluated separately through the real-serialization qualification control
in [core-owned-snapshot.spec.ts](../__tests__/unit/core-owned-snapshot.spec.ts)
and its [complete transition contract](../__tests__/unit/core-snapshot-transition.spec.ts).
A real serialized Circle has no history nonce and remains unsupported for owned
history reuse. Its Shape can change while the helper retains nonce-based history
eligibility. Core Canvas does not call that helper. The ECS captures are not
relabelled as Core inputs, and no synthetic nonce or Core Canvas timing is added.

The local Core contract run passes 70 controls; the separate ECS run passes 79,
including actual Store notification/history controls. Shared correctness is
retained without changing either backend's legacy eligibility or clone semantics.

## Source, reproduction and validation

Measurements use clean local source
`126247cd2acd9916c7c7d04f5a632d92a81cb0e0`, tree
`d80a3cce467cf7e598d339ef191392bb1d1ae40a`. Public source
[187da12](https://github.com/xiaoiver/infinite-canvas-tutorial/commit/187da12ddd3cd32f4881e87b2887bea4753c72d7)
has that identical tree. The reporting change adds documentation, raw reports and
an explicit typecheck configuration/CI step; it does not change the measured
runner, Snapshot methods or owned helper implementations.

Node 24.22.3, pnpm 9.15.9, Jest 29.7.0 and ts-jest 29.3.1 ran on Linux x64,
kernel 6.18.64, AMD EPYC 9V74. Modules execute in Jest's VM with ts-jest's existing
isolated transformation. This harness and container are part of the measurement
boundary; this is not a standalone production Node or browser benchmark.
The lockfile SHA-256 used for the retained measurements is
`133a00d18580e4acdd9599ca1f2e0117691d00c8e96d9186b479f9a852f422cd`.
Local Jest maps Canvas to an existing Canvas 3 native binary after installation
with scripts disabled. No GPU system is initialized by the replay.

From a clean checkout with normal workspace dependencies installed:

```sh
pnpm exec tsc -p scripts/tsconfig.owned-snapshot-replay.json
pnpm bench:owned-snapshot
```

The runner refuses a dirty working tree. Outputs default to ignored
`.test-results/owned-snapshot-replay.json`. Use `IC_OWNED_REPLAY_OUTPUT` to preserve
separate runs. `IC_OWNED_REPLAY_SAMPLES`, `IC_OWNED_REPLAY_WARMUPS` and
`IC_OWNED_REPLAY_IMPORT_SAMPLES` select bounded integer sample counts. The existing
CI unit job performs a separate two-sample, zero-warmup, one-import smoke run;
its durations are not evidence for the performance table. The replay typecheck
resolves device-api directly to its workspace source, matching the Jest mapper;
it does not require a prebuilt local device-api lib directory.

Initial local validation passed Core 70/70, ECS 79/79, tooling 267/267, full ESLint,
separate ECS-replay/Core test typechecks, standard browser-test typechecking,
format/diff checks, the smoke run and all three formal runs. No formal replay was
failed, retried or discarded. An initial mixed-backend typecheck exposed existing
DOM overload interference; backend checks remain separate, and no runtime cast
or diagnostic suppression was added. Normal commit hooks remain enabled.

The next gate remains actual source/previous-snapshot ownership and a measured
eligibility rate at one controlled editing entry. This unchanged-only candidate
also keeps dirty drag edits on complete comparison. A future runtime change must
preserve notifications, history, collaboration, export and lifecycle behavior,
then repeat the qualified native Workflow interaction measurements before
claiming a benefit.

## CI smoke isolation

The initial smoke on `b6fe7c1` failed before timing: earlier ECS regressions removed
two tracked `transformer-undo-delete` actual/diff PNGs, and the runner correctly
refused that dirty checkout. The full ECS and Core suites had passed. This did
not invalidate a snapshot comparison or any retained formal measurement.

The [CI-only smoke wrapper](../scripts/owned-snapshot-smoke.mjs) now creates a
detached worktree at the exact tested HEAD. It links the current job's installed
root/workspace node_modules, preserving the same dependency and native build
prerequisites. Changed dependency manifests/lockfiles are rejected. The wrapper
runs the canonical benchmark command there with fixed two-sample, zero-warmup,
one-import settings, then removes its temporary worktree on success or failure.
The report stays in the original checkout's ignored
`.test-results/owned-snapshot-smoke.json`.

The earlier test checkout and its deleted PNGs remain untouched for diagnosis.
The formal runner and its all-files clean-worktree assertion are unchanged; no
bypass flag, dirty-file exclusion or timing-data rewrite is introduced. This
wrapper is a bounded correctness smoke, not an additional formal timing run.
[Real Git-worktree tooling controls](../__tests__/tooling/owned-snapshot-smoke.test.mjs)
cover deleted tracked artifacts, staged edits, shared installed builds, exact HEAD,
clean child state, bounded arguments, retained reports, cleanup and child-failure
propagation, and refusal of missing/changed dependency prerequisites.

Local isolation-fix validation reproduces the exact two tracked PNG deletions:
the direct formal runner rejects them before timing, while the isolated real
smoke succeeds and retains both deletions in its parent. Its temporary worktree
registration is removed. Tooling now passes 272/272 (including five isolation
controls), alongside replay typechecking and full ESLint. The existing measured
runner hash and all retained formal samples remain unchanged.

## DOMPurify security follow-up

The CI audit subsequently reported
[GHSA-hrxw-jjj6-2g2j](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j) and
[GHSA-qm7q-q8h9-jg8q](https://github.com/advisories/GHSA-qm7q-q8h9-jg8q).
The workspace sanitizer floor and resolved package are upgraded from DOMPurify
3.4.17 to 3.5.0. The lock change is restricted to this package's version,
integrity and Mermaid dependency reference. Existing audit exceptions are
unchanged; neither alert is suppressed.

Compatibility/security controls resolve the sanitizer through all three actual
consumers: canvas Mermaid, Mermaid-to-Excalidraw and Streamdown Mermaid. They
check an inert nested-form template marker after reparsing, for string and DOM
inputs, with an unsanitized negative control. Separate SVG controls preserve
geometry, markers, text attributes and HTML labels while rejecting scripts,
event handlers and JavaScript URLs. No attacker expression is executed.

This dependency upgrade does not rewrite the retained timing samples or their
recorded old source/lock hashes. Those results remain historical Node/Jest
measurements of the explicitly recorded dependency tree. No new formal timing
comparison is claimed for the upgraded dependency tree. The standalone formal
runner and its clean-source gate remain unchanged.

The DOM-only security controls run in isolated processes with the existing
optional-Canvas test preload, so the audit job still supports --ignore-scripts.
The SVG options include Mermaid's existing foreignobject HTML integration point;
no production sanitizer options are relaxed. Frozen installation validates the
updated package and integrity. The current lockfile SHA-256 is
`2ca6d7247e975534498cc07c1952cd2d46951389b6301e8114cc405a24d4a3b3`.
Local Chromium installation was blocked by CDN HTTP 403; the existing
Chromium/WebKit CI suites provide browser conversion coverage.

Security-upgrade local validation passes the audit job's 33 safety/compatibility
controls, all 278 tooling controls, full ESLint, replay/browser typechecks and
Markdown/format checks. `pnpm audit --audit-level=low` exits successfully; the
pre-existing ignored advisory remains under the unchanged ignore list. Both
DOMPurify alerts are cleared, and all three consumer resolutions report 3.5.0.

## Runtime integration follow-up

The [controlled Workflow runtime plan](workflow-owned-runtime-plan.md) separates
producer qualification from removing comparisons. The existing unchanged-only
candidate does not cover dirty drag commits; qualification must report that
subset explicitly and stop if ownership costs or eligibility do not justify it.
The plan preserves the mutable API and requires separate Core/ECS producer gates.

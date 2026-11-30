import {
  graphicsProfileMode,
  readHardwareGraphics,
  assertHardwareGraphics,
} from './graphics-profile-tools.mjs';
import { drawingBufferMode } from './drawing-buffer-tools.mjs';
import { readDrawingBufferContext } from '../__tests__/browser/fixtures/drawing-buffer';
import {
  strokeUploadMode,
  summarizeStrokeUploads,
} from './stroke-upload-tools.mjs';
import { installStrokeUploadProbe } from '../__tests__/browser/fixtures/stroke-upload-probe';
import { cameraPhaseMode, sumCameraPhases } from './camera-phase-tools.mjs';
import { startCameraTimeline } from './camera-timeline';
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { installProbes } from '../__tests__/browser/fixtures/probes';
import {
  CAMERA_REPLAY_VERSION,
  fixedCameraTrace,
  replayStrokeNodes,
  sameReplayView,
} from '../__tests__/browser/fixtures/camera-replay';
import { cameraTraceHash, summarizeReplay } from './camera-replay-tools.mjs';
import type {} from '../__tests__/browser/fixtures/core-path-instances';
import type { PolylineLODHarness } from '../__tests__/browser/fixtures/polyline-lod';
type HardwareGraphics = Awaited<ReturnType<typeof readHardwareGraphics>>;
declare global {
  interface Window {
    polylineLOD: PolylineLODHarness;
  }
}
test('fixed Core/ECS 2400-stroke camera trace', async ({ browser }) => {
  const preserveDrawingBuffer = drawingBufferMode();
  const graphicsProfile = graphicsProfileMode();
  const phaseMode = cameraPhaseMode();
  const uploadMode = strokeUploadMode();
  const git = (...args: string[]) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  const trace = fixedCameraTrace('strokes'),
    viewport = { width: 1000, height: 760, dpr: 1 };
  const capture = {
    schema: CAMERA_REPLAY_VERSION,
    ...(graphicsProfile ? { graphicsProfile } : {}),
    preserveDrawingBuffer,
    mode: uploadMode
      ? 'stroke-upload-diagnostic'
      : phaseMode
      ? 'camera-phase-diagnostic'
      : process.env.CAMERA_TIMELINE_DIR
      ? 'camera-timeline-diagnostic'
      : undefined,
    workload: 'strokes',
    trace,
    viewport,
    traceHash: cameraTraceHash('strokes', trace, viewport),
    browser: browser.version(),
    node: process.version,
    source: {
      head: git('rev-parse', 'HEAD'),
      tree: git('rev-parse', 'HEAD^{tree}'),
      dirty: !!git('status', '--porcelain'),
    },
    results: [] as any[],
  };
  const directory = process.env.CAMERA_REPLAY_OUTPUT_DIR ?? '.test-results';
  mkdirSync(directory, { recursive: true });
  const save = () =>
    writeFileSync(
      join(
        directory,
        graphicsProfile
          ? 'camera-replay-strokes-hardware.json'
          : 'camera-replay-strokes.json',
      ),
      JSON.stringify(capture, null, 2) + '\n',
    );
  for (const backend of ['core', 'ecs'] as const) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    let timeline: Awaited<ReturnType<typeof startCameraTimeline>>;
    try {
      if (uploadMode) await installStrokeUploadProbe(page);
      await page.addInitScript(installProbes, { resourceStacks: false });
      await page.goto(
        (backend === 'core'
          ? '/core-path-instances.html'
          : '/polyline-lod.html') +
          (phaseMode
            ? '?cameraPhases=1'
            : preserveDrawingBuffer === undefined
            ? ''
            : '?preserveDrawingBuffer=' + Number(preserveDrawingBuffer)),
      );
      await expect(page.locator('#status')).toHaveText('Ready');
      await page.evaluate(
        async ({ backend, nodes }) => {
          if (backend === 'core') {
            window.corePathInstances.strokes(nodes.length);
            window.corePathInstances.enable(true);
            window.corePathInstances.camera(0, 0.13);
          } else {
            await window.polylineLOD.document(nodes);
            await window.polylineLOD.pathInstancing(true);
            await window.polylineLOD.zoom(0.13);
          }
        },
        { backend, nodes: replayStrokeNodes(2400) },
      );
      const document = await page.evaluate(
        (b) =>
          b === 'core'
            ? window.corePathInstances.replayDocument()
            : window.polylineLOD.replayDocument(),
        backend,
      );
      const result = {
        backend,
        mode: 'scoped',
        hardwareGraphics: graphicsProfile
          ? {
              before: undefined as HardwareGraphics | undefined,
              after: undefined as HardwareGraphics | undefined,
            }
          : undefined,
        drawingBufferContextAfter: undefined as
          | ReturnType<typeof readDrawingBufferContext>
          | undefined,
        drawingBufferContext:
          preserveDrawingBuffer === undefined
            ? undefined
            : await page.locator('canvas').evaluate(readDrawingBufferContext),
        rounds: [] as any[],
        documentSame: false,
        teardown: 'pending',
        uploadProbeRestored: undefined as boolean | undefined,
      };
      capture.results.push(result);
      if (graphicsProfile) {
        result.hardwareGraphics!.before = await readHardwareGraphics(
          browser,
          () => page.locator('canvas').evaluate(readDrawingBufferContext),
        );
        assertHardwareGraphics(result.hardwareGraphics!.before);
      }
      timeline = await startCameraTimeline(page, backend);
      for (let index = 0; index < 2; index++) {
        const round = { index, steps: [] as any[] };
        result.rounds.push(round);
        for (const { id, ...view } of trace) {
          if (uploadMode)
            await page.evaluate(() =>
              (window as any).strokeUploadProbe.begin(),
            );
          const dispatchedAt =
            preserveDrawingBuffer === undefined ? undefined : performance.now();
          const step = await page.evaluate(
            async ({ backend, view }) =>
              backend === 'core'
                ? window.corePathInstances.replayCamera(view)
                : await window.polylineLOD.replayCamera(view),
            { backend, view },
          );
          if (preserveDrawingBuffer !== undefined)
            (step as any).drawingBufferHost = {
              dispatchedAt,
              resultObservedAt: performance.now(),
            };
          expect(sameReplayView(step.frames.at(-1)!.view, view)).toBe(true);
          if (id === 'offscreen')
            expect(step.frames.at(-1)!.data.visible).toBe(0);
          if (id === 'overview' || id === 'reentry')
            expect(step.frames.at(-1)!.data.visible).toBe(2400);
          if (id.endsWith('idle'))
            expect(step.frames.at(-1)!.data.native.drawcalls).toBe(0);
          if (uploadMode)
            (step as any).strokeUploads = await page.evaluate(() =>
              (window as any).strokeUploadProbe.take(),
            );
          round.steps.push({ id, ...step });
          save();
        }
      }
      await timeline?.stop(
        result.rounds.flatMap((r) =>
          r.steps.flatMap((s) =>
            s.frames.map((f: any, j: number) => ({
              id: `${backend}/${r.index}/${s.id}/${j}`,
              startedAt: f.startedAt,
              completedAt: f.completedAt,
            })),
          ),
        ),
      );
      if (graphicsProfile) {
        result.hardwareGraphics!.after = await readHardwareGraphics(
          browser,
          () => page.locator('canvas').evaluate(readDrawingBufferContext),
        );
        assertHardwareGraphics(result.hardwareGraphics!.after);
      }
      if (preserveDrawingBuffer !== undefined)
        result.drawingBufferContextAfter = await page
          .locator('canvas')
          .evaluate(readDrawingBufferContext);
      expect(
        await page.evaluate(
          (b) =>
            b === 'core'
              ? window.corePathInstances.replayDocument()
              : window.polylineLOD.replayDocument(),
          backend,
        ),
      ).toEqual(document);
      result.documentSame = true;
      if (uploadMode)
        result.uploadProbeRestored = await page.evaluate(() =>
          (window as any).strokeUploadProbe.dispose(),
        );
      const baseline = await page.evaluate(
        async (b) =>
          b === 'core'
            ? window.corePathInstances.destroy()
            : await window.polylineLOD.destroy(),
        backend,
      );
      if (backend === 'core')
        expect(
          await page.evaluate(() => window.lifecycleProbes.resources()),
        ).toEqual(baseline);
      else
        expect(
          await page.evaluate(() => window.lifecycleProbes.leaks()),
        ).toEqual([]);
      expect(errors).toEqual([]);
      result.teardown = 'passed';
      save();
    } finally {
      await timeline?.abort();
      await page.close();
    }
  }
  if (uploadMode) console.log(JSON.stringify(summarizeStrokeUploads(capture)));
  if (!capture.mode) console.log(JSON.stringify(summarizeReplay(capture)));
  if (phaseMode)
    console.log(
      JSON.stringify(
        capture.results.flatMap((b) =>
          b.rounds.map((r) => ({
            backend: b.backend,
            round: r.index,
            mode: capture.mode,
            ...sumCameraPhases(r.steps.flatMap((s) => s.frames)),
          })),
        ),
      ),
    );
});

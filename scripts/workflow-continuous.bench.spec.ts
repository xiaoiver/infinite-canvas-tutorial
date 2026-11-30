import {
  graphicsProfileMode,
  readHardwareGraphics,
  assertHardwareGraphics,
} from './graphics-profile-tools.mjs';
import {
  installAuxiliaryPaint,
  type AuxiliaryPaintSnapshot,
} from '../__tests__/browser/fixtures/auxiliary-paint';
import { auxiliaryPaintMode } from './workflow-auxiliary-tools.mjs';
import { drawingBufferMode } from './drawing-buffer-tools.mjs';
import { readDrawingBufferContext } from '../__tests__/browser/fixtures/drawing-buffer';
import { startCameraTimeline } from './camera-timeline';
import {
  continuousTimelineMode,
  continuousTimelineWindows,
  analyzeContinuousTimeline,
} from './continuous-timeline-tools.mjs';
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { installProbes } from '../__tests__/browser/fixtures/probes';
import {
  summarizeWorkflowContinuous,
  summarizeWorkflowAuxiliaryPaint,
} from './workflow-continuous-tools.mjs';
import type {} from '../examples/workflow-canvas/benchmark-entry';

type HardwareGraphics = Awaited<ReturnType<typeof readHardwareGraphics>>;
test('continuous trusted wheel stream reaches the final Workflow camera without per-input frame waits', async ({
  browser,
}) => {
  const preserveDrawingBuffer = drawingBufferMode();
  const graphicsProfile = graphicsProfileMode();
  const auxiliaryCondition = auxiliaryPaintMode();
  const timelineMode = continuousTimelineMode();
  if (timelineMode && browser.browserType().name() !== 'chromium')
    throw new Error('Continuous timeline requires Chromium CDP');
  const count = Number(process.env.WORKFLOW_INPUT_COUNT ?? 2400);
  if (![24, 2400].includes(count))
    throw new Error('Use 24 for correctness or 2400 for measurement');
  const commandCount = count === 24 ? 8 : 40,
    cadenceMs = 16;
  const git = (...args: string[]) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  const capture = {
    schema: 1,
    ...(graphicsProfile ? { graphicsProfile } : {}),
    preserveDrawingBuffer,
    hardwareGraphics: graphicsProfile
      ? {
          before: undefined as HardwareGraphics | undefined,
          after: undefined as HardwareGraphics | undefined,
        }
      : undefined,
    drawingBufferContext: undefined as
      | ReturnType<typeof readDrawingBufferContext>
      | undefined,
    drawingBufferContextAfter: undefined as
      | ReturnType<typeof readDrawingBufferContext>
      | undefined,
    mode: auxiliaryCondition
      ? 'continuous-input-auxiliary-paint'
      : timelineMode
      ? 'continuous-input-timeline'
      : 'continuous-input',
    ...(auxiliaryCondition
      ? {
          auxiliaryPaint: {
            condition: auxiliaryCondition,
            graphicsBefore: undefined as
              | ReturnType<typeof readDrawingBufferContext>
              | undefined,
            graphicsAfter: undefined as
              | ReturnType<typeof readDrawingBufferContext>
              | undefined,
            initial: undefined as AuxiliaryPaintSnapshot | undefined,
            final: undefined as AuxiliaryPaintSnapshot | undefined,
          },
        }
      : {}),
    ...(timelineMode
      ? {
          timeline: {
            captureKind: 'trace-only',
            scope: 'continuous-input',
            stopped: false,
            marksCleared: false,
          },
        }
      : {}),
    workload: 'workflow-continuous-wheel',
    count,
    commandCount,
    cadenceMs,
    viewport: { width: 1500, height: 980 },
    dpr: 1,
    browser: browser.version(),
    node: process.version,
    source: {
      head: git('rev-parse', 'HEAD'),
      tree: git('rev-parse', 'HEAD^{tree}'),
      dirty: !!git('status', '--porcelain'),
    },
    gestures: [] as any[],
    documentSame: false,
    teardown: 'pending',
  };
  const directory =
    process.env.WORKFLOW_CONTINUOUS_OUTPUT_DIR ?? '.test-results';
  mkdirSync(directory, { recursive: true });
  const save = () =>
    writeFileSync(
      join(
        directory,
        graphicsProfile
          ? 'workflow-continuous-hardware.json'
          : auxiliaryCondition
          ? 'workflow-auxiliary-paint.json'
          : 'workflow-continuous.json',
      ),
      JSON.stringify(capture, null, 2) + '\n',
    );
  const page = await browser.newPage({
    viewport: capture.viewport,
    deviceScaleFactor: 1,
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let timeline: Awaited<ReturnType<typeof startCameraTimeline>>;
  try {
    await page.addInitScript(installProbes, { resourceStacks: false });
    await page.goto(
      '/?imageBatching=1' +
        (timelineMode ? '&continuousTrace=1' : '') +
        (preserveDrawingBuffer === undefined
          ? ''
          : '&preserveDrawingBuffer=' + Number(preserveDrawingBuffer)),
    );
    await page.waitForFunction(() => window.workflowDemo?.snapshot().ready);
    await page.locator('#scale').selectOption(String(count));
    await page.waitForFunction(
      (n) => {
        const s = window.workflowDemo.snapshot();
        return s.ready && s.renderedNodes === n && s.renderedEdges === n;
      },
      count,
      { timeout: 120000 },
    );
    await page.waitForFunction(() =>
      window.workflowBenchmark
        .replayDocument()
        .some((n) => n.id === 'selection' && n.visibility === 'visible'),
    );
    await page.evaluate(() => window.workflowBenchmark.collect(2, 0));
    if (graphicsProfile) {
      capture.hardwareGraphics!.before = await readHardwareGraphics(
        browser,
        () => page.locator('#canvas').evaluate(readDrawingBufferContext),
      );
      assertHardwareGraphics(capture.hardwareGraphics!.before);
    }
    if (preserveDrawingBuffer !== undefined)
      capture.drawingBufferContext = await page
        .locator('#canvas')
        .evaluate(readDrawingBufferContext);
    // Positive control: this observer cannot certify synthetic DOM dispatch.
    await page.evaluate(() => {
      window.workflowBenchmark.startContinuousWheel('control');
      document
        .querySelector('#canvas')!
        .dispatchEvent(new WheelEvent('wheel', { deltaY: -1 }));
    });
    expect(
      (
        await page.evaluate(() =>
          window.workflowBenchmark.continuousWheelStatus(),
        )
      ).errors,
    ).toEqual(['Trusted input required']);
    await page.evaluate(() => window.workflowBenchmark.cancelContinuousWheel());
    if (auxiliaryCondition) {
      capture.auxiliaryPaint!.graphicsBefore = await page
        .locator('#canvas')
        .evaluate(readDrawingBufferContext);
      capture.auxiliaryPaint!.initial = await page.evaluate(
        installAuxiliaryPaint,
        auxiliaryCondition,
      );
    }
    const documentBefore = await page.evaluate(() =>
      window.workflowBenchmark.replayDocument(),
    );
    if (timelineMode)
      timeline = await startCameraTimeline(
        page,
        'workflow-continuous',
        'continuous-input',
      );
    for (const round of [0, 1]) {
      await page.locator('#overview').click();
      await page.evaluate(() => window.workflowBenchmark.collect(2, 0));
      for (const direction of ['in', 'out'] as const) {
        const deltaY = direction === 'in' ? -20 : 20;
        const box = (await page.locator('#canvas').boundingBox())!;
        const anchor = {
          clientX: box.x + box.width / 2,
          clientY: box.y + box.height / 2,
          viewportX: box.width / 2,
          viewportY: box.height / 2,
        };
        await page.mouse.move(anchor.clientX, anchor.clientY);
        const before = await page.evaluate(() =>
          window.workflowBenchmark.checkInputErrors(),
        );
        expect(before.errors).toEqual([]);
        const auxiliaryBefore = auxiliaryCondition
          ? await page.evaluate(() => window.auxiliaryPaint!.snapshot())
          : undefined;
        const initial = await page.evaluate(
          (label) => window.workflowBenchmark.startContinuousWheel(label),
          `${round}-${direction}`,
        );
        if (direction === 'in')
          expect(initial.state.visible).toMatchObject({
            cards: count,
            edges: count,
          });
        const gesture = {
          round,
          direction,
          deltaY,
          commandCount,
          cadenceMs,
          anchor,
          initial,
          commands: [] as {
            sequence: number;
            scheduledAfterMs: number;
            dispatchedAfterMs: number;
            acknowledgedAfterMs?: number;
          }[],
          stream: undefined as any,
          validationBefore: before,
          ...(auxiliaryCondition
            ? {
                auxiliaryBefore,
                auxiliaryAfter: undefined as AuxiliaryPaintSnapshot | undefined,
              }
            : {}),
          validationAfter: undefined as any,
        };
        capture.gestures.push(gesture);
        save();
        const started = performance.now(),
          pending: Promise<void>[] = [];
        for (let i = 0; i < commandCount; i++) {
          const scheduledAfterMs = i * cadenceMs,
            wait = started + scheduledAfterMs - performance.now();
          if (wait > 0)
            await new Promise((resolve) => setTimeout(resolve, wait));
          const command = {
            sequence: i + 1,
            scheduledAfterMs,
            dispatchedAfterMs: performance.now() - started,
          } as (typeof gesture.commands)[number];
          gesture.commands.push(command);
          // Enqueue on the host clock; do not wait for a target frame or an earlier
          // command's acknowledgement. Browser coalescing is measured, not assumed.
          const acknowledgement = page.mouse.wheel(0, deltaY).then(() => {
            command.acknowledgedAfterMs = performance.now() - started;
          });
          // Observe early rejection while retaining it for Promise.all below.
          void acknowledgement.catch(() => {});
          pending.push(acknowledgement);
        }
        await Promise.all(pending);
        await page.waitForFunction(
          (expected) => {
            const s = window.workflowBenchmark.continuousWheelStatus();
            if (s.errors.length) throw new Error(s.errors.join('; '));
            return (
              Math.abs(s.deltaY - expected) < 1e-6 && s.events > 0 && s.ready
            );
          },
          commandCount * deltaY,
          { timeout: 120000 },
        );
        gesture.stream = await page.evaluate(() =>
          window.workflowBenchmark.finishContinuousWheel(),
        );
        expect(
          gesture.stream.events.reduce(
            (sum: number, e: any) => sum + e.input.deltaY,
            0,
          ),
        ).toBe(commandCount * deltaY);
        if (auxiliaryCondition)
          gesture.auxiliaryAfter = await page.evaluate(() =>
            window.auxiliaryPaint!.snapshot(),
          );
        gesture.validationAfter = await page.evaluate(() =>
          window.workflowBenchmark.checkInputErrors(),
        );
        expect(gesture.validationAfter.errors).toEqual([]);
        save();
      }
    }
    if (timeline) {
      await timeline.stop(continuousTimelineWindows(capture));
      capture.timeline!.stopped = true;
    }
    if (graphicsProfile) {
      capture.hardwareGraphics!.after = await readHardwareGraphics(
        browser,
        () => page.locator('#canvas').evaluate(readDrawingBufferContext),
      );
      assertHardwareGraphics(capture.hardwareGraphics!.after);
    }
    if (preserveDrawingBuffer !== undefined)
      capture.drawingBufferContextAfter = await page
        .locator('#canvas')
        .evaluate(readDrawingBufferContext);
    if (auxiliaryCondition) {
      capture.auxiliaryPaint!.graphicsAfter = await page
        .locator('#canvas')
        .evaluate(readDrawingBufferContext);
      capture.auxiliaryPaint!.final = await page.evaluate(() =>
        window.auxiliaryPaint!.dispose(),
      );
      expect(await page.evaluate(() => window.auxiliaryPaint)).toBeUndefined();
    }
    expect(
      await page.evaluate(() => window.workflowBenchmark.replayDocument()),
    ).toEqual(documentBefore);
    capture.documentSame = true;
    expect(
      await page.evaluate(() => window.workflowBenchmark.dispose()),
    ).toEqual({ run: true, createCanvas: true, submit: true, context: true });
    expect(await page.evaluate(() => window.lifecycleProbes.leaks())).toEqual(
      [],
    );
    expect(errors).toEqual([]);
    if (timelineMode) {
      expect(
        await page.evaluate(
          () =>
            performance
              .getEntriesByType('mark')
              .filter((e) => e.name.startsWith('continuous-wheel-')).length,
        ),
      ).toBe(0);
      capture.timeline!.marksCleared = true;
    }
    capture.teardown = 'passed';
    save();
    if (timelineMode) {
      const raw = JSON.parse(
        readFileSync(
          join(
            process.env.CAMERA_TIMELINE_DIR!,
            'workflow-continuous.raw.json',
          ),
          'utf8',
        ),
      );
      const summary = analyzeContinuousTimeline(raw, capture);
      writeFileSync(
        join(
          process.env.CAMERA_TIMELINE_DIR!,
          'workflow-continuous.continuous-summary.json',
        ),
        JSON.stringify(summary, null, 2) + '\n',
      );
      console.log(
        JSON.stringify({
          mode: summary.mode,
          marks: summary.marks,
          parts: summary.parts.map(({ byThread, ...part }) => ({
            ...part,
            threads: byThread.length,
          })),
        }),
      );
    } else
      console.log(
        JSON.stringify(
          auxiliaryCondition
            ? summarizeWorkflowAuxiliaryPaint(capture)
            : summarizeWorkflowContinuous(capture),
        ),
      );
  } finally {
    try {
      if (auxiliaryCondition && !capture.auxiliaryPaint?.final)
        capture.auxiliaryPaint!.final = await page.evaluate(() =>
          window.auxiliaryPaint?.dispose(),
        );
    } finally {
      try {
        await timeline?.abort();
      } finally {
        try {
          save();
        } finally {
          await page.close();
        }
      }
    }
  }
});

import { expect, type Page } from '@playwright/test';
import { installProbes } from './probes';
import type {} from '../../../examples/workflow-canvas/benchmark-entry';

type InputResult = Awaited<
  ReturnType<Window['workflowBenchmark']['completedDragResult']>
>;
export async function runCompletedWorkflowDrag(
  page: Page,
  options: {
    count: 24 | 2400;
    profiled: boolean;
    url: string;
    save?: (capture: unknown) => void;
  },
) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const capture = {
    mode: 'completed-workflow-drag',
    count: options.count,
    profiled: options.profiled,
    completed: false,
    steps: [] as { progress: number; result: InputResult }[],
    origin: undefined as ReturnType<
      Window['workflowBenchmark']['completedDragOrigin']
    >,
    initial: undefined as
      | ReturnType<Window['workflowBenchmark']['state']>
      | undefined,
    final: undefined as
      | ReturnType<Window['workflowBenchmark']['state']>
      | undefined,
    trustControl: '',
    trustControlDocumentSame: false,
    legacyRejected: false,
    target: undefined as
      | ReturnType<Window['workflowBenchmark']['dragTarget']>
      | undefined,
    cancelledPending: false,
    teardown: false,
    retiredRejected: false,
    retirement: undefined as
      | { framesBefore: number; framesAfter: number; ready: boolean }
      | undefined,
    validation: [] as Awaited<
      ReturnType<Window['workflowBenchmark']['checkInputErrors']>
    >[],
  };
  const save = () => options.save?.(capture);
  let disposed = false;
  try {
    await page.addInitScript(installProbes, { resourceStacks: false });
    await page.goto(options.url);
    await page.waitForFunction(() => window.workflowDemo?.snapshot().ready);
    expect(
      await page.evaluate(
        () => window.workflowBenchmark.completedDragStatus().mode,
      ),
    ).toBe(true);
    await page.locator('#scale').selectOption(String(options.count));
    await page.waitForFunction((count) => {
      const s = window.workflowDemo.snapshot();
      return s.ready && s.renderedNodes === count && s.renderedEdges === count;
    }, options.count);
    await page.locator('#fit').click();
    await page.evaluate(() => window.workflowBenchmark.settleCompletedDrag());
    capture.legacyRejected = await page.evaluate(async () => {
      try {
        await window.workflowBenchmark.collect(2, 0);
        return false;
      } catch (error) {
        return /completed-drag/.test((error as Error).message);
      }
    });
    expect(capture.legacyRejected).toBe(true);
    const documentBefore = await page.evaluate(() =>
      window.workflowBenchmark.replayDocument(),
    );
    capture.trustControl = await page.evaluate(async () => {
      await window.workflowBenchmark.armCompletedDrag(true);
      const result = window.workflowBenchmark.completedDragResult().then(
        () => 'accepted',
        (e: Error) => e.message,
      );
      document
        .querySelector('#canvas')!
        .dispatchEvent(
          new PointerEvent('pointermove', {
            pointerId: 1,
            clientX: 0,
            clientY: 0,
            buttons: 1,
          }),
        );
      return result;
    });
    expect(capture.trustControl).toBe('Trusted input required');
    expect(
      await page.evaluate(() => window.workflowBenchmark.replayDocument()),
    ).toEqual(documentBefore);
    capture.trustControlDocumentSame = true;
    const target = await page.evaluate(() =>
      window.workflowBenchmark.dragTarget(true),
    );
    capture.target = target;
    const box = (await page.locator('#canvas').boundingBox())!;
    const x = box.x + target.point.x,
      y = box.y + target.point.y;
    await page.mouse.move(x, y);
    await page.evaluate(
      (id) => window.workflowBenchmark.startCompletedDrag(id),
      target.id,
    );
    await page.mouse.down();
    await page.evaluate(() => window.workflowBenchmark.settleCompletedDrag());
    capture.origin = await page.evaluate(() =>
      window.workflowBenchmark.completedDragOrigin(),
    );
    expect(capture.origin?.input.isTrusted).toBe(true);
    capture.initial = await page.evaluate(() =>
      window.workflowBenchmark.state(),
    );
    expect(capture.initial!.webglError).toBe(0);
    expect(capture.initial!.count).toBe(options.count * 2 + 1);
    expect(capture.initial!.visible.cards).toBeGreaterThan(0);
    expect(capture.initial!.visible.edges).toBeGreaterThan(0);
    expect(capture.initial!.resources.some((r) => r.live.Buffer > 0)).toBe(
      true,
    );
    await page.evaluate(
      (on) => window.workflowBenchmark.profileCompletedDrag(on),
      options.profiled,
    );
    capture.validation.push(
      await page.evaluate(() => window.workflowBenchmark.checkInputErrors()),
    );
    for (const progress of [
      ...Array.from({ length: 10 }, (_, i) => i + 1),
      ...Array.from({ length: 10 }, (_, i) => 9 - i),
    ]) {
      await page.evaluate(() => window.workflowBenchmark.armCompletedDrag());
      await page.mouse.move(x + progress * 6, y + progress * 2);
      const result = await page.evaluate(() =>
        window.workflowBenchmark.completedDragResult(),
      );
      capture.steps.push({ progress, result });
      expect(result.input.isTrusted).toBe(true);
      expect(result.input.buttons).toBe(1);
      expect(result.input.pointerId).toBe(capture.origin!.input.pointerId);
      const frame = result.frames.at(-1)!;
      const origin = capture.origin!;
      const expectedX = Math.fround(
        origin.position.x +
          (result.input.clientX - origin.input.clientX) / origin.camera.zoom,
      );
      const expectedY = Math.fround(
        origin.position.y +
          (result.input.clientY - origin.input.clientY) / origin.camera.zoom,
      );
      expect(result.requested.x).toBe(expectedX);
      expect(result.requested.y).toBe(expectedY);
      expect(Math.abs(frame.view.x - expectedX)).toBeLessThanOrEqual(1e-3);
      expect(Math.abs(frame.view.y - expectedY)).toBeLessThanOrEqual(1e-3);
      expect(frame.view.zoom).toBeCloseTo(origin.camera.zoom, 6);
      expect(frame.data.native.drawcalls).toBeGreaterThan(0);
      for (const completed of result.frames) {
        const connections = completed.data.connections.filter(
          (e) => e.fromId === target.id || e.toId === target.id,
        );
        expect(connections.length).toBeGreaterThan(0);
        for (const edge of connections) {
          expect(
            Math.hypot(
              edge.start.x - edge.sourcePort.x,
              edge.start.y - edge.sourcePort.y,
            ),
          ).toBeLessThan(0.05);
          expect(
            Math.hypot(
              edge.end.x - edge.targetPort.x,
              edge.end.y - edge.targetPort.y,
            ),
          ).toBeLessThan(0.05);
        }
      }
      expect(frame.observedAt - frame.completedAt).toBeCloseTo(
        frame.observationMs,
        6,
      );
      if (options.profiled) {
        expect(
          result.frames.reduce(
            (sum, f) => sum + (f.data.phases?.['history.elements']?.calls ?? 0),
            0,
          ),
        ).toBe(1);
      }
      save();
    }
    await page.mouse.up();
    await page.evaluate(() => window.workflowBenchmark.settleCompletedDrag());
    await page.evaluate(() =>
      window.workflowBenchmark.profileCompletedDrag(false),
    );
    capture.final = await page.evaluate(() => window.workflowBenchmark.state());
    expect(capture.final!.webglError).toBe(0);
    expect(capture.final!.count).toBe(capture.initial!.count);
    expect(capture.final!.view).toEqual(capture.initial!.view);
    capture.validation.push(
      await page.evaluate(() => window.workflowBenchmark.checkInputErrors()),
    );
    expect(capture.validation.every((v) => v.errors.length === 0)).toBe(true);
    const final = capture.steps.at(-1)!.result.frames.at(-1)!.view;
    expect(final.x).toBe(Math.fround(capture.origin!.position.x));
    expect(final.y).toBe(Math.fround(capture.origin!.position.y));
    capture.cancelledPending = await page.evaluate(async () => {
      await window.workflowBenchmark.armCompletedDrag(true);
      const rejected = window.workflowBenchmark.completedDragResult().then(
        () => false,
        (e: Error) => /disposed/.test(e.message),
      );
      const restored = await window.workflowBenchmark.dispose();
      if (!restored || !Object.values(restored).every(Boolean))
        throw new Error('Diagnostic methods were not restored');
      return rejected;
    });
    disposed = true;
    expect(capture.cancelledPending).toBe(true);
    expect(
      await page.evaluate(() => window.workflowBenchmark.completedDragStatus()),
    ).toEqual({ mode: true, busy: false, listeners: false });
    capture.retiredRejected = await page.evaluate(async () => {
      try {
        await window.workflowBenchmark.armCompletedDrag(true);
        return false;
      } catch (error) {
        return /live completed-drag/.test((error as Error).message);
      }
    });
    expect(capture.retiredRejected).toBe(true);
    capture.retirement = await page.evaluate(async () => {
      const framesBefore = window.workflowDemo.snapshot().frames;
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      const after = window.workflowDemo.snapshot();
      return { framesBefore, framesAfter: after.frames, ready: after.ready };
    });
    expect(capture.retirement.framesAfter).toBe(
      capture.retirement.framesBefore,
    );
    expect(capture.retirement.ready).toBe(false);
    expect(await page.evaluate(() => window.lifecycleProbes.leaks())).toEqual(
      [],
    );
    expect(errors).toEqual([]);
    capture.teardown = true;
    capture.completed = true;
    save();
    return capture;
  } finally {
    try {
      if (!disposed)
        await page.evaluate(() => window.workflowBenchmark?.dispose());
    } finally {
      save();
    }
  }
}

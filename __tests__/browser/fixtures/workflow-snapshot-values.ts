import { expect, type Page } from '@playwright/test';
import { installProbes } from './probes';
import type {} from '../../../examples/workflow-canvas/benchmark-entry';
export async function acquireWorkflowSnapshot(
  page: Page,
  options: {
    count: 24 | 2400;
    change: boolean;
    url: string;
    save?: (value: unknown) => void;
  },
) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(installProbes, { resourceStacks: false });
  await page.goto(options.url);
  await page.waitForFunction(() => window.workflowDemo?.snapshot().ready);
  await page.locator('#scale').selectOption(String(options.count));
  await page.waitForFunction(
    (count) =>
      window.workflowDemo.snapshot().renderedNodes === count &&
      window.workflowDemo.snapshot().renderedEdges === count,
    options.count,
  );
  await page.locator('#fit').click();
  let disposed = false;
  try {
    const acquisition = await page.evaluate(
      (change) => window.workflowBenchmark.acquireSnapshotValues(change),
      options.change,
    );
    options.save?.({ acquisition, completed: false, teardownPassed: false });
    expect(acquisition.observerRestored).toBe(true);
    expect(acquisition.timingEligible).toBe(false);
    expect(acquisition.before.count).toBe(options.count * 2 + 1);
    expect(acquisition.after.count).toBe(acquisition.before.count);
    expect(acquisition.after.view).toEqual(acquisition.before.view);
    expect(acquisition.before.webglError).toBe(0);
    expect(acquisition.after.webglError).toBe(0);
    expect(
      acquisition.change
        ? acquisition.capture.changedIds.length > 0
        : acquisition.capture.changedIds.length === 0,
    ).toBe(true);
    expect(acquisition.capture.previousSize).toBe(options.count * 2 + 1);
    expect(acquisition.capture.incomingSize).toBe(options.count * 2 + 1);
    const restore = await page.evaluate(() =>
      window.workflowBenchmark.dispose(),
    );
    disposed = true;
    expect(restore && Object.values(restore).every(Boolean)).toBe(true);
    expect(await page.evaluate(() => window.lifecycleProbes.leaks())).toEqual(
      [],
    );
    expect(
      await page.evaluate(async () => {
        try {
          await window.workflowBenchmark.acquireSnapshotValues();
          return false;
        } catch {
          return true;
        }
      }),
    ).toBe(true);
    expect(errors).toEqual([]);
    const result = { acquisition, completed: true, teardownPassed: true };
    options.save?.(result);
    return result;
  } finally {
    if (!disposed)
      await page
        .evaluate(() => window.workflowBenchmark.dispose())
        .catch(() => {});
  }
}

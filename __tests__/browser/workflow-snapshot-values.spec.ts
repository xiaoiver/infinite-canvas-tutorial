import { installProbes } from './fixtures/probes';
import { expect } from '@playwright/test';
import { test } from '../isolated-webkit-test';
import { acquireWorkflowSnapshot } from './fixtures/workflow-snapshot-values';
for (const change of [false, true])
  test(`actual pre-snapshot inputs preserve values and cleanup (edit: ${change})`, async ({
    page,
  }) => {
    await acquireWorkflowSnapshot(page, {
      count: 24,
      change,
      url: '/workflow-completed-drag.html',
    });
  });
test('acquisition refuses completed-drag timing mode and overlapping measurement', async ({
  page,
}) => {
  await page.addInitScript(installProbes, { resourceStacks: false });
  await page.goto('/workflow-completed-drag.html?completedDrag=1');
  await page.waitForFunction(() => window.workflowDemo?.snapshot().ready);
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
  await page.evaluate(() => window.workflowBenchmark.dispose());
  await page.goto('/workflow-completed-drag.html');
  await page.waitForFunction(() => window.workflowDemo?.snapshot().ready);
  expect(
    await page.evaluate(async () => {
      const pending = window.workflowBenchmark.acquireSnapshotValues();
      let rejected = false;
      try {
        await window.workflowBenchmark.collect(2, 0);
      } catch (error) {
        rejected = /acquisition/.test((error as Error).message);
      }
      await pending;
      return rejected;
    }),
  ).toBe(true);
  await page.evaluate(() => window.workflowBenchmark.dispose());
});

test('retiring a pending acquisition cannot install a late observer', async ({
  page,
}) => {
  await page.addInitScript(installProbes, { resourceStacks: false });
  await page.goto('/workflow-completed-drag.html');
  await page.waitForFunction(() => window.workflowDemo?.snapshot().ready);
  const result = await page.evaluate(async () => {
    const pending = window.workflowBenchmark.acquireSnapshotValues().then(
      () => false,
      () => true,
    );
    const restored = await window.workflowBenchmark.dispose();
    return {
      rejected: await pending,
      restored,
      status: window.workflowBenchmark.snapshotAcquisitionStatus(),
      leaks: window.lifecycleProbes.leaks(),
    };
  });
  expect(result.rejected).toBe(true);
  expect(result.restored && Object.values(result.restored).every(Boolean)).toBe(
    true,
  );
  expect(result.status).toEqual({ busy: false, restored: true });
  expect(result.leaks).toEqual([]);
});

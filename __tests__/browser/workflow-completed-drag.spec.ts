import { expect } from '@playwright/test';
import { summarizeCompletedDrag } from '../../scripts/workflow-completed-drag-tools.mjs';
import { test } from '../isolated-webkit-test';
import { runCompletedWorkflowDrag } from './fixtures/workflow-completed-drag';
test.use({
  viewport: { width: 1500, height: 980 },
  deviceScaleFactor: 1,
  isMobile: false,
  hasTouch: false,
});
for (const profiled of [false, true])
  test(`completed Workflow drag verifies real ECS frames, input and cleanup (profiled: ${profiled})`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    const capture = await runCompletedWorkflowDrag(page, {
      count: 24,
      profiled,
      url: '/workflow-completed-drag.html?completedDrag=1&imageBatching=1',
    });
    expect(summarizeCompletedDrag(capture).commands).toBe(20);
  });

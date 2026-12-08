import { expect, type Page } from '@playwright/test';
import { test } from '../isolated-webkit-test';
import { installProbes } from './fixtures/probes';
import type { ClosedWorkflow } from '../../examples/workflow-canvas/closed';

declare global {
  interface Window {
    closedWorkflow: ClosedWorkflow;
    closedWorkflowPending: Promise<boolean>;
    closedWorkflowOwnership(): { urls: number; frames: number };
  }
}
async function start(page: Page) {
  await page.addInitScript(installProbes, { resourceStacks: false });
  await page.addInitScript(() => {
    const urls = new Set<string>(),
      frames = new Set<number>();
    const create = URL.createObjectURL.bind(URL),
      revoke = URL.revokeObjectURL.bind(URL);
    const request = requestAnimationFrame.bind(window),
      cancel = cancelAnimationFrame.bind(window);
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      urls.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      urls.delete(url);
      revoke(url);
    };
    window.requestAnimationFrame = (fn) => {
      const id = request((time) => {
        frames.delete(id);
        fn.call(window, time);
      });
      frames.add(id);
      return id;
    };
    window.cancelAnimationFrame = (id) => {
      frames.delete(id);
      cancel(id);
    };
    window.closedWorkflowOwnership = () => ({
      urls: urls.size,
      frames: frames.size,
    });
  });
  await page.goto('/workflow-closed.html');
  await page.waitForFunction(() => Boolean(window.closedWorkflow));
}
async function released(page: Page) {
  await expect
    .poll(() => page.evaluate(() => window.lifecycleProbes.leaks()))
    .toEqual([]);
  await expect
    .poll(() => page.evaluate(() => window.closedWorkflowOwnership()))
    .toEqual({ urls: 0, frames: 0 });
}

test('closed constructor uses the real document, preserves latest intent and exposes detached observations', async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await start(page);
  const initial = await page.evaluate(() => ({
    counts: window.closedWorkflow.counts(),
    document: window.closedWorkflow.documentSnapshot(),
    ownership: window.closedWorkflowOwnership(),
  }));
  expect(initial.counts).toEqual({ nodes: 24, edges: 24 });
  expect(initial.document).toHaveLength(48);
  expect(initial.ownership.urls).toBe(12);
  const result = await page.evaluate(async () => {
    const workflow = window.closedWorkflow;
    const graph = workflow.graphSnapshot();
    const id = graph.nodes[0].id;
    const document = workflow.documentSnapshot();
    const original = structuredClone(document);
    document[0].id = 'caller-copy';
    const card = document.find((record) => record.type === 'rect')!;
    card.fills = [];
    graph.nodes[0].id = 'caller-graph';
    graph.edges.length = 0;
    const unchanged =
      JSON.stringify(workflow.documentSnapshot()) === JSON.stringify(original);
    await workflow.select(id);
    workflow.positionIntent(id, 10, 20);
    const older = workflow.move(id, 10, 20);
    workflow.positionIntent(id, 30, 40);
    const theme = workflow.setAppearance('dark');
    await Promise.all([older, theme]);
    const intent = workflow.graphSnapshot().nodes[0];
    await workflow.move(id, 30, 40);
    await workflow.view(0, 0, 0.7);
    await workflow.resize(1000, 800);
    return { unchanged, intent, document: workflow.documentSnapshot(), id };
  });
  expect(result.unchanged).toBe(true);
  expect(result.intent).toMatchObject({ x: 30, y: 40 });
  expect(result.document.find((node) => node.id === result.id)).toMatchObject({
    x: 30,
    y: 40,
  });
  expect(result.document.find((node) => node.id === 'selection')).toMatchObject(
    { x: 27, y: 37, visibility: 'visible' },
  );
  await expect
    .poll(() => page.evaluate(() => window.closedWorkflow.connections().length))
    .toBe(6);
  const connections = await page.evaluate(() =>
    window.closedWorkflow.connections(),
  );
  for (const connection of connections) {
    expect(connection.start.x).toBeCloseTo(connection.sourcePort.x, 2);
    expect(connection.start.y).toBeCloseTo(connection.sourcePort.y, 2);
    expect(connection.end.x).toBeCloseTo(connection.targetPort.x, 2);
    expect(connection.end.y).toBeCloseTo(connection.targetPort.y, 2);
  }
  await page.evaluate(() => {
    const connections = window.closedWorkflow.connections();
    connections[0].start.x = 999999;
  });
  expect(
    (await page.evaluate(() => window.closedWorkflow.connections()))[0].start.x,
  ).not.toBe(999999);
  await page.evaluate(async () => {
    await window.closedWorkflow.select();
    await window.closedWorkflow.replace(2400);
  });
  expect(await page.evaluate(() => window.closedWorkflow.counts())).toEqual({
    nodes: 2400,
    edges: 2400,
  });
  // Hidden selection is retained according to the existing document contract.
  expect(
    await page.evaluate(() => window.closedWorkflow.documentSnapshot().length),
  ).toBe(4801);
  await page.evaluate(() => window.closedWorkflow.replace(24));
  expect(await page.evaluate(() => window.closedWorkflow.counts())).toEqual({
    nodes: 24,
    edges: 24,
  });
  await page.evaluate(async () => {
    await window.closedWorkflow.dispose();
    await window.closedWorkflow.dispose();
  });
  await released(page);
  expect(errors).toEqual([]);
});

test('pagehide during real partial replacement cancels late completion and releases native resources', async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await start(page);
  await page.evaluate(() => {
    window.closedWorkflowPending = window.closedWorkflow.replace(2400);
  });
  const partial = await page.waitForFunction(() => {
    const counts = window.closedWorkflow.counts();
    if (counts.nodes <= 24 || counts.nodes >= 2400) return;
    window.dispatchEvent(new Event('pagehide'));
    return counts;
  });
  expect((await partial.jsonValue())!.nodes).toBeGreaterThan(24);
  await partial.dispose();
  expect(await page.evaluate(() => window.closedWorkflowPending)).toBe(false);
  await page.evaluate(() => window.closedWorkflow.dispose());
  await released(page);
  expect(await page.evaluate(() => window.closedWorkflow.replace(24))).toBe(
    false,
  );
  expect(errors).toEqual([]);
});

/// <reference types="vite/client" />
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { installProbes } from '../__tests__/browser/fixtures/probes';
import type {} from '../__tests__/browser/fixtures/glyph-atlas';

// Count-only attribution: stack collection intentionally invalidates CPU timing.
test('attribute edit allocations and count full SDF resize churn', async ({
  browser,
}) => {
  test.setTimeout(180000);
  const flag = process.env.SDF_QUAD_EXPECT_REUSE ?? '1';
  if (!['0', '1'].includes(flag))
    throw new Error('Use 0 or 1 for SDF_QUAD_EXPECT_REUSE');
  const destination =
    process.env.SDF_QUAD_PROBE_OUTPUT ?? '.test-results/sdf-quad-probe.json';
  const results = [];
  for (const backend of ['core', 'ecs']) {
    const page = await browser.newPage({
      viewport: { width: 1000, height: 720 },
      deviceScaleFactor: 1,
    });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(installProbes, { resourceStacks: false });
    await page.addInitScript(() => {
      const record = { enabled: false, stacks: [] as string[] };
      (window as any).sdfAllocations = record;
      for (const prototype of [
        WebGLRenderingContext.prototype,
        WebGL2RenderingContext.prototype,
      ]) {
        const original = prototype.createBuffer;
        prototype.createBuffer = function () {
          if (record.enabled) record.stacks.push(new Error().stack!);
          return original.call(this);
        };
      }
    });
    try {
      await page.goto(`/glyph-atlas.html?backend=${backend}`);
      await expect(page.locator('output')).toHaveText('Ready');
      await page.evaluate(async () => {
        await window.mixedRenderer.textBatching(true);
        await window.mixedRenderer.configure(1000, 'grouped', false, 200);
      });
      const result = await page.evaluate(async () => {
        const record = (window as any).sdfAllocations as {
          enabled: boolean;
          stacks: string[];
        };
        await window.mixedRenderer.measure('edit', 2, 15);
        record.enabled = true;
        let edit;
        try {
          edit = await window.mixedRenderer.measure('edit', 2, 1);
        } finally {
          record.enabled = false;
        }
        const editStacks = record.stacks.splice(0);
        await window.mixedRenderer.solidBatching(false);
        const before = window.lifecycleProbes.resources();
        record.enabled = true;
        let resized;
        try {
          for (let i = 0; i < 20; i++)
            resized = await window.mixedRenderer.resizeSolid(100 + i, 50 + i);
        } finally {
          record.enabled = false;
        }
        const resizeStacks = record.stacks.splice(0);
        const after = window.lifecycleProbes.resources();
        const baseline = await window.mixedRenderer.destroy();
        const resources = window.lifecycleProbes.resources();
        return {
          edit,
          editStacks,
          resizeStacks,
          before,
          after,
          resized,
          baseline,
          resources,
        };
      });
      expect(result.edit.visible).toBe(1000);
      expect(result.edit.webglError).toBe(0);
      expect(result.resized.result.webglError).toBe(0);
      expect(result.after).toEqual(result.before);
      expect(result.resizeStacks).toHaveLength(flag === '1' ? 0 : 40);
      if (backend === 'core') expect(result.resources).toEqual(result.baseline);
      else
        expect(
          result.resources.every((c) =>
            Object.values(c.live).every((n) => n === 0),
          ),
        ).toBe(true);
      expect(errors).toEqual([]);
      results.push({ backend, ...result });
    } finally {
      await page.close();
    }
  }
  const git = (...args: string[]) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(
    destination,
    JSON.stringify(
      {
        head: git('rev-parse', 'HEAD'),
        tree: git('rev-parse', 'HEAD^{tree}'),
        dirty: !!git('status', '--porcelain'),
        browser: browser.version(),
        node: process.version,
        countOnly: true,
        reuse: flag === '1',
        results,
      },
      null,
      2,
    ) + '\n',
  );
});

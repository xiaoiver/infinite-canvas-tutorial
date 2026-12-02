import { expect } from '@playwright/test';
import { PNG } from 'pngjs';
import { test } from '../isolated-webkit-test';
import { installProbes } from './fixtures/probes';
import type {} from './fixtures/mixed-renderer';

for (const backend of ['core', 'ecs']) {
  for (const enabled of [false, true]) {
    test(`${backend} paint keeps geometry buffers, pixels, export and teardown correct (${
      enabled ? 'on' : 'off'
    })`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript(installProbes);
      await page.goto(`/mixed-renderer.html?backend=${backend}`);
      await expect(page.locator('output')).toHaveText('Ready');
      await page.evaluate(
        (enabled) => window.mixedRenderer.configure(50, 'grouped', enabled),
        enabled,
      );
      const pixels = async () =>
        PNG.sync.read(await page.locator('canvas').screenshot()).data;
      const before = await pixels();
      for (const color of ['#dc2626', '#2563eb']) {
        const painted = await page.evaluate(
          (color) => window.mixedRenderer.paintGeometry(color),
          color,
        );
        expect(painted.counts).toEqual({ mesh: 0, stroke: 0 });
        expect(painted.result.native.bufferCreates).toBe(0);
        expect(painted.result.native.bufferDeletes).toBe(0);
        expect(painted.result.visible).toBe(50);
        expect(painted.result.webglError).toBe(0);
        expect(painted.result.native.drawcalls).toBeGreaterThan(0);
        expect((await pixels()).equals(before)).toBe(color === '#2563eb');
      }
      // Full-precision exports build their own geometry. Keep their asynchronous
      // drawcalls outside the pure screen-paint counter window.
      const exported = await page.evaluate(() => window.mixedRenderer.raster());
      await page.evaluate(() => window.mixedRenderer.paintGeometry('#dc2626'));
      expect(await page.evaluate(() => window.mixedRenderer.raster())).not.toBe(
        exported,
      );
      await page.evaluate(() => window.mixedRenderer.paintGeometry('#2563eb'));
      expect(await page.evaluate(() => window.mixedRenderer.raster())).toBe(
        exported,
      );
      await page.evaluate(() =>
        window.mixedRenderer.paintGeometry('#2563eb', 6),
      );
      expect((await pixels()).equals(before)).toBe(false);
      await page.evaluate(() =>
        window.mixedRenderer.paintGeometry('#2563eb', 1),
      );
      expect((await pixels()).equals(before)).toBe(true);
      const baseline = await page.evaluate(() =>
        window.mixedRenderer.destroy(),
      );
      const resources = await page.evaluate(() =>
        window.lifecycleProbes.resources(),
      );
      if (backend === 'core') expect(resources).toEqual(baseline);
      else
        expect(
          resources.every((context) =>
            Object.values(context.live).every((n) => n === 0),
          ),
        ).toBe(true);
      expect(errors).toEqual([]);
    });
  }
}

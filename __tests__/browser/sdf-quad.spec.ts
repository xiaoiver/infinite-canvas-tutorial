import { resolve } from 'node:path';
import { expect } from '@playwright/test';
import { test } from '../isolated-webkit-test';
import { installProbes } from './fixtures/probes';
import type {} from './fixtures/glyph-atlas';

for (const backend of ['core', 'ecs'])
  test(`${backend} full SDF edits retain quad buffers, pixels, exports and teardown`, async ({
    page,
  }) => {
    test.setTimeout(120000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(installProbes);
    await page.goto(`/glyph-atlas.html?backend=${backend}`);
    await expect(page.locator('output')).toHaveText('Ready');
    await page.evaluate(async () => {
      await window.mixedRenderer.textBatching(true);
      await window.mixedRenderer.configure(100, 'grouped', false);
      await window.mixedRenderer.solidBatching(false);
    });
    const counts = await page.evaluate(async (url) => {
      const { SDF } = await import(/* @vite-ignore */ url);
      const descriptor = Object.getOwnPropertyDescriptor(
        SDF.prototype,
        'createGeometry',
      )!;
      let builds = 0,
        replacements = 0;
      Object.defineProperty(SDF.prototype, 'createGeometry', {
        ...descriptor,
        value: function (...args: unknown[]) {
          const index = this.indexBuffer,
            vertex = this.vertexBuffers[0];
          const result = descriptor.value.apply(this, args);
          if (!this.instanced && index && vertex) {
            builds++;
            if (index !== this.indexBuffer || vertex !== this.vertexBuffers[0])
              replacements++;
          }
          return result;
        },
      });
      try {
        await window.mixedRenderer.measure('edit', 2, 1);
        for (const size of [24, 42, 30])
          await window.mixedRenderer.resizeSolid(size, size);
        return { builds, replacements };
      } finally {
        Object.defineProperty(SDF.prototype, 'createGeometry', descriptor);
      }
    }, '/@fs' + resolve(__dirname, `../../packages/${backend}/src/drawcalls/SDF.ts`));
    expect(counts.builds).toBeGreaterThan(0);
    expect(counts.replacements).toBe(0);
    const full = await page.locator('canvas').screenshot({ scale: 'css' });
    const exported = await page.evaluate(() => window.mixedRenderer.raster());
    await page.evaluate(async () => {
      await window.mixedRenderer.solidBatching(true);
      await window.mixedRenderer.solidBatching(false);
    });
    expect(await page.locator('canvas').screenshot({ scale: 'css' })).toEqual(
      full,
    );
    expect(await page.evaluate(() => window.mixedRenderer.raster())).toBe(
      exported,
    );
    const baseline = await page.evaluate(() => window.mixedRenderer.destroy());
    const resources = await page.evaluate(() =>
      window.lifecycleProbes.resources(),
    );
    if (backend === 'core') expect(resources).toEqual(baseline);
    else
      expect(
        resources.every((c) => Object.values(c.live).every((n) => n === 0)),
      ).toBe(true);
    expect(errors).toEqual([]);
  });

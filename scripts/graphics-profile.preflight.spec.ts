import { test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readDrawingBufferContext } from '../__tests__/browser/fixtures/drawing-buffer';
import {
  readBrowserGPU,
  assertHardwareGraphics,
} from './graphics-profile-tools.mjs';

test('require actual hardware graphics before measuring', async ({
  browser,
  page,
}) => {
  const git = (...args: string[]) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  const record = {
    schema: 1,
    profile: 'hardware',
    status: 'pending',
    source: {
      head: git('rev-parse', 'HEAD'),
      tree: git('rev-parse', 'HEAD^{tree}'),
      dirty: !!git('status', '--porcelain'),
    },
    browser: browser.version(),
    node: process.version,
    gpu: undefined as Awaited<ReturnType<typeof readBrowserGPU>> | undefined,
    context: undefined as
      | ReturnType<typeof readDrawingBufferContext>
      | undefined,
    error: undefined as string | undefined,
  };
  try {
    await page.setContent(
      '<canvas id="preflight" width="32" height="32"></canvas>',
    );
    await page
      .locator('canvas')
      .evaluate(
        (canvas: HTMLCanvasElement) =>
          !!(canvas.getContext('webgl2') || canvas.getContext('webgl')),
      );
    record.gpu = await readBrowserGPU(browser);
    record.context = await page
      .locator('canvas')
      .evaluate(readDrawingBufferContext);
    assertHardwareGraphics(record);
    record.status = 'qualified';
  } catch (error) {
    record.status = 'unavailable';
    record.error = String(error);
    throw error;
  } finally {
    const directory = process.env.BENCH_GRAPHICS_OUTPUT_DIR ?? '.test-results';
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      join(directory, 'graphics-preflight.json'),
      JSON.stringify(record, null, 2) + '\n',
    );
  }
});

import { Buffer } from 'node:buffer';
import { expect, type Download } from '@playwright/test';
import { test } from '../isolated-webkit-test';
import type {} from './fixtures/screenshot-download';

async function bytes(download: Download) {
  const stream = await download.createReadStream();
  if (!stream) throw new Error('Download has no body');
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}
for (const backend of ['core', 'ecs'] as const) {
  test.describe(`${backend} screenshot`, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(`/screenshot-download.html?backend=${backend}`);
      await expect(page.locator('output')).toHaveText('Ready');
    });
    test(`downloads preserve PNG bytes and release every Blob URL`, async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const png = await page.evaluate(() => window.screenshotDownload.png);
      for (let i = 0; i < 2; i++) {
        const pending = page.waitForEvent('download');
        await page.evaluate(() => window.screenshotDownload.download());
        const downloaded = await pending;
        expect(downloaded.suggestedFilename()).toBe(
          `${
            backend === 'core'
              ? 'core-screenshot'
              : 'infinite-canvas-screenshot'
          }.png`,
        );
        expect(await bytes(downloaded)).toEqual(
          Buffer.from(png.split(',')[1], 'base64'),
        );
      }
      await expect
        .poll(() => page.evaluate(() => window.screenshotDownload.state()))
        .toEqual({
          active: 0,
          created: 2,
          revoked: 2,
          notifications: backend === 'ecs' ? 2 : 0,
        });
      await page.evaluate(() => window.screenshotDownload.dispose());
      expect(errors).toEqual([]);
    });

    test(`releases the URL when activation throws`, async ({ page }) => {
      const result = await page.evaluate(async () => {
        const descriptor = Object.getOwnPropertyDescriptor(
          HTMLAnchorElement.prototype,
          'click',
        );
        Object.defineProperty(HTMLAnchorElement.prototype, 'click', {
          configurable: true,
          value() {
            throw new Error('injected activation failure');
          },
        });
        try {
          await window.screenshotDownload.download();
          return 'unexpected success';
        } catch (error) {
          return String(error);
        } finally {
          if (descriptor)
            Object.defineProperty(
              HTMLAnchorElement.prototype,
              'click',
              descriptor,
            );
          else
            delete (HTMLAnchorElement.prototype as Partial<HTMLAnchorElement>)
              .click;
        }
      });
      expect(result).toContain('injected activation failure');
      expect(
        await page.evaluate(() => window.screenshotDownload.state()),
      ).toEqual({ active: 0, created: 1, revoked: 1, notifications: 0 });
      await page.evaluate(() => window.screenshotDownload.dispose());
    });

    test(`page exit during activation releases once and permits a later download`, async ({
      page,
    }) => {
      await page.evaluate(async () => {
        const descriptor = Object.getOwnPropertyDescriptor(
          HTMLAnchorElement.prototype,
          'click',
        );
        Object.defineProperty(HTMLAnchorElement.prototype, 'click', {
          configurable: true,
          value() {
            window.dispatchEvent(new Event('pagehide'));
          },
        });
        try {
          await window.screenshotDownload.download();
        } finally {
          if (descriptor)
            Object.defineProperty(
              HTMLAnchorElement.prototype,
              'click',
              descriptor,
            );
          else
            delete (HTMLAnchorElement.prototype as Partial<HTMLAnchorElement>)
              .click;
        }
      });
      expect(
        await page.evaluate(() => window.screenshotDownload.state()),
      ).toEqual({
        active: 0,
        created: 1,
        revoked: 1,
        notifications: backend === 'ecs' ? 1 : 0,
      });
      const pending = page.waitForEvent('download');
      await page.evaluate(() => window.screenshotDownload.download());
      expect((await bytes(await pending)).length).toBeGreaterThan(50);
      await expect
        .poll(() => page.evaluate(() => window.screenshotDownload.state()))
        .toEqual({
          active: 0,
          created: 2,
          revoked: 2,
          notifications: backend === 'ecs' ? 2 : 0,
        });
      await page.evaluate(() => window.screenshotDownload.dispose());
    });

    test(`retains SVG downloads and the legacy click fallback`, async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const svg = await page.evaluate(() => window.screenshotDownload.svg);
      const pending = page.waitForEvent('download');
      await page.evaluate(() => window.screenshotDownload.download('svg'));
      const downloaded = await pending;
      expect(downloaded.suggestedFilename()).toBe(
        `${
          backend === 'core' ? 'core-screenshot' : 'infinite-canvas-screenshot'
        }.svg`,
      );
      expect((await bytes(downloaded)).toString()).toBe(
        decodeURIComponent(svg.split(',')[1]),
      );
      expect(
        await page.evaluate(() => window.screenshotDownload.state()),
      ).toEqual({
        active: 0,
        created: 0,
        revoked: 0,
        notifications: backend === 'ecs' ? 1 : 0,
      });
      const fallback = page.waitForEvent('download');
      await page.evaluate(async () => {
        const descriptor = Object.getOwnPropertyDescriptor(
          HTMLAnchorElement.prototype,
          'click',
        );
        Object.defineProperty(HTMLAnchorElement.prototype, 'click', {
          configurable: true,
          value: undefined,
        });
        try {
          await window.screenshotDownload.download();
        } finally {
          if (descriptor)
            Object.defineProperty(
              HTMLAnchorElement.prototype,
              'click',
              descriptor,
            );
          else
            delete (HTMLAnchorElement.prototype as Partial<HTMLAnchorElement>)
              .click;
        }
      });
      expect((await bytes(await fallback)).length).toBeGreaterThan(50);
      await expect
        .poll(() => page.evaluate(() => window.screenshotDownload.state()))
        .toEqual({
          active: 0,
          created: 1,
          revoked: 1,
          notifications: backend === 'ecs' ? 2 : 0,
        });
      if (backend === 'ecs') {
        await page.evaluate(() =>
          window.screenshotDownload.download('png', false),
        );
        expect(
          await page.evaluate(() => window.screenshotDownload.state()),
        ).toEqual({ active: 0, created: 1, revoked: 1, notifications: 3 });
      }
      await page.evaluate(() => window.screenshotDownload.dispose());
      expect(errors).toEqual([]);
    });
  });
}

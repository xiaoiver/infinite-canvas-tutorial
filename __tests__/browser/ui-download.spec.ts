import { Buffer } from 'node:buffer';
import { expect, type Download, type Page } from '@playwright/test';
import { test } from '../isolated-webkit-test';
import type {} from './fixtures/ui-download';

async function bytes(download: Download) {
  const stream = await download.createReadStream();
  if (!stream) throw new Error('Download has no body');
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}
async function activate(page: Page, format: 'ic' | 'figma') {
  if (format === 'ic') {
    await page.locator('[data-document-action="export"]').click();
  } else {
    const item = page
      .locator('ic-spectrum-top-navbar sp-menu-item[value="figma"]')
      .filter({ hasText: 'Figma (.json)' });
    await expect(item).toHaveCount(1);
    // Exercise the rendered menu's change listener with the actual menu item.
    await item.evaluate((element) =>
      element.dispatchEvent(
        new Event('change', { bubbles: true, composed: true }),
      ),
    );
  }
}
for (const format of ['ic', 'figma'] as const) {
  for (const mode of ['factory', 'href', 'click'] as const) {
    test(`${format} UI ${mode} failure cleans up and allows complete retries`, async ({
      page,
    }) => {
      const errors: string[] = [];
      let navigations = 0;
      page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame()) navigations++;
      });
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto('/ui-download.html');
      await expect(page.locator('[data-document-action="export"]')).toBeEnabled(
        { timeout: 30000 },
      );
      const scene = await page.evaluate(() => window.uiDownload.scene());
      const expected = await page.evaluate(
        (format) => window.uiDownload.expected(format),
        format,
      );
      await page.evaluate((mode) => window.uiDownload.fail(mode), mode);
      await activate(page, format);
      await expect
        .poll(() => page.evaluate(() => window.uiDownload.state().faults))
        .toBe(1);
      if (format === 'ic') {
        await expect(
          page.locator('.document-controls [role="alert"]'),
        ).toHaveText(
          `injected anchor ${mode === 'click' ? 'activation' : mode} failure`,
        );
      }
      const allocated = mode === 'factory' ? 0 : 1;
      expect(await page.evaluate(() => window.uiDownload.state())).toEqual({
        active: 0,
        created: allocated,
        revoked: allocated,
        anchors: 0,
        faults: 1,
      });
      for (let index = 0; index < 2; index++) {
        const pending = page.waitForEvent('download');
        await activate(page, format);
        const download = await pending;
        expect(download.suggestedFilename()).toBe(
          format === 'ic' ? 'exact-export.ic' : 'my-scene.figma.json',
        );
        expect(await bytes(download)).toBe(expected);
        await expect
          .poll(() => page.evaluate(() => window.uiDownload.state()))
          .toEqual({
            active: 0,
            created: allocated + index + 1,
            revoked: allocated + index + 1,
            anchors: 0,
            faults: 1,
          });
      }
      expect(await page.evaluate(() => window.uiDownload.scene())).toEqual(
        scene,
      );
      await page.evaluate(() => window.uiDownload.dispose());
      expect(navigations).toBe(1);
      expect(errors).toEqual([]);
    });
  }
}

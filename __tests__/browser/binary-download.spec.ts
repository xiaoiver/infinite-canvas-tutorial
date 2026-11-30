import { Buffer } from 'node:buffer';
import { expect, type Page } from '@playwright/test';
import { test } from '../isolated-webkit-test';
import type { BinaryKind } from './fixtures/binary-download';

const pageErrors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on('pageerror', (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page)).toEqual([]);
});

for (const kind of [
  'ic',
  'glb',
  'glb-async',
  'animation',
] as const satisfies readonly BinaryKind[]) {
  test(`${kind} activation failure releases URL and temporary anchor`, async ({
    page,
  }) => {
    await page.goto(`/binary-download.html?kind=${kind}`);
    await expect(page.locator('#status')).toHaveText('Ready', {
      timeout: 20000,
    });
    const error = await page.evaluate(async () => {
      const descriptor = Object.getOwnPropertyDescriptor(
        HTMLAnchorElement.prototype,
        'click',
      );
      Object.defineProperty(HTMLAnchorElement.prototype, 'click', {
        configurable: true,
        value() {
          throw new Error('injected binary activation failure');
        },
      });
      try {
        await window.binaryDownload.download();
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
    expect(error).toContain('injected binary activation failure');
    expect(await page.evaluate(() => window.binaryDownload.state())).toEqual({
      active: 0,
      created: 1,
      revoked: 1,
      timers: 0,
      anchors: 0,
      notifications: 0,
    });
    await page.evaluate(() => window.binaryDownload.dispose());
  });
}

for (const kind of ['ic', 'glb', 'glb-async', 'animation'] as const) {
  test.describe(`${kind} binary transport`, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(`/binary-download.html?kind=${kind}`);
      await expect(page.locator('#status')).toHaveText('Ready', {
        timeout: 20000,
      });
    });
    test('real bytes, filename, click fallback and download-disabled behavior are preserved', async ({
      page,
    }) => {
      const expected = Buffer.from(
        await page.evaluate(() => window.binaryDownload.expected),
      );
      const scene = await page.evaluate(() => window.binaryDownload.scene());
      if (kind === 'animation')
        expect(expected.subarray(0, 6).toString()).toMatch(/^GIF8[79]a$/);
      else if (kind !== 'ic')
        expect(expected.subarray(0, 4).toString()).toBe('glTF');
      const filename =
        kind === 'ic'
          ? 'scene.ic'
          : kind === 'animation'
          ? 'scene.gif'
          : 'infinite-canvas.glb';
      async function take(action: () => Promise<unknown>, name = filename) {
        const pending = page.waitForEvent('download');
        await action();
        const download = await pending;
        expect(download.suggestedFilename()).toBe(name);
        const stream = await download.createReadStream();
        if (!stream) throw new Error('Download has no body');
        const chunks: Buffer[] = [];
        for await (const chunk of stream) chunks.push(Buffer.from(chunk));
        expect(Buffer.concat(chunks)).toEqual(expected);
      }
      await take(() => page.evaluate(() => window.binaryDownload.download()));
      await take(() =>
        page.evaluate(async () => {
          const descriptor = Object.getOwnPropertyDescriptor(
            HTMLAnchorElement.prototype,
            'click',
          );
          Object.defineProperty(HTMLAnchorElement.prototype, 'click', {
            configurable: true,
            value: undefined,
          });
          try {
            await window.binaryDownload.download();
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
        }),
      );
      let count = 2;
      if (kind === 'animation') {
        await take(
          () => page.evaluate(() => window.binaryDownload.download(true, '')),
          'infinite-canvas-animation.bin',
        );
        count++;
      }
      if (kind !== 'ic') {
        const result = await page.evaluate(() =>
          window.binaryDownload.download(false, 'quiet.gif'),
        );
        if (kind !== 'animation')
          expect(Buffer.from(result!)).toEqual(expected);
        else
          expect(
            await page.evaluate(() => window.binaryDownload.notifications()),
          ).toEqual([
            { size: expected.length, type: 'image/gif', fileName: 'scene.gif' },
            { size: expected.length, type: 'image/gif', fileName: 'scene.gif' },
            { size: expected.length, type: 'image/gif', fileName: '' },
            { size: expected.length, type: 'image/gif', fileName: 'quiet.gif' },
          ]);
      }
      await expect
        .poll(() => page.evaluate(() => window.binaryDownload.state()))
        .toEqual({
          active: 0,
          created: count,
          revoked: count,
          timers: 0,
          anchors: 0,
          notifications: kind === 'animation' ? 4 : 0,
        });
      expect(await page.evaluate(() => window.binaryDownload.scene())).toEqual(
        scene,
      );
      await page.evaluate(() => window.binaryDownload.dispose());
    });

    for (const after of [false, true])
      test(`pagehide ${
        after ? 'after' : 'during'
      } activation releases once and cancels pending cleanup`, async ({
        page,
      }) => {
        await page.evaluate(async (after) => {
          const descriptor = Object.getOwnPropertyDescriptor(
            HTMLAnchorElement.prototype,
            'click',
          );
          const click = HTMLAnchorElement.prototype.click;
          Object.defineProperty(HTMLAnchorElement.prototype, 'click', {
            configurable: true,
            value(this: HTMLAnchorElement) {
              if (descriptor)
                Object.defineProperty(
                  HTMLAnchorElement.prototype,
                  'click',
                  descriptor,
                );
              else
                delete (
                  HTMLAnchorElement.prototype as Partial<HTMLAnchorElement>
                ).click;
              if (after) {
                click.call(this);
                queueMicrotask(() => {
                  window.binaryDownloadCheckpoint =
                    window.binaryDownload.state();
                  window.dispatchEvent(new Event('pagehide'));
                });
              } else window.dispatchEvent(new Event('pagehide'));
            },
          });
          await window.binaryDownload.download();
        }, after);
        if (after)
          expect(
            await page.evaluate(() => window.binaryDownloadCheckpoint),
          ).toMatchObject({
            active: 1,
            created: 1,
            revoked: 0,
            timers: 1,
            anchors: 0,
          });
        expect(
          await page.evaluate(() => window.binaryDownload.state()),
        ).toEqual({
          active: 0,
          created: 1,
          revoked: 1,
          timers: 0,
          anchors: 0,
          notifications: kind === 'animation' ? 1 : 0,
        });
        // A later activation in the same document must receive fresh ownership.
        const pending = page.waitForEvent('download');
        await page.evaluate(() => window.binaryDownload.download());
        const stream = await (await pending).createReadStream();
        if (!stream) throw new Error('Retry download has no body');
        const chunks: Buffer[] = [];
        for await (const chunk of stream) chunks.push(Buffer.from(chunk));
        expect(Buffer.concat(chunks)).toEqual(
          Buffer.from(
            await page.evaluate(() => window.binaryDownload.expected),
          ),
        );
        await expect
          .poll(() => page.evaluate(() => window.binaryDownload.state()))
          .toEqual({
            active: 0,
            created: 2,
            revoked: 2,
            timers: 0,
            anchors: 0,
            notifications: kind === 'animation' ? 2 : 0,
          });
        await page.evaluate(() => window.binaryDownload.dispose());
      });
  });
}

test('IC allocation failure removes its already attached anchor', async ({
  page,
}) => {
  await page.goto('/binary-download.html?kind=ic');
  await expect(page.locator('#status')).toHaveText('Ready', { timeout: 20000 });
  const error = await page.evaluate(async () => {
    const create = URL.createObjectURL;
    URL.createObjectURL = () => {
      throw new Error('injected URL allocation failure');
    };
    try {
      await window.binaryDownload.download();
      return 'unexpected success';
    } catch (error) {
      return String(error);
    } finally {
      URL.createObjectURL = create;
    }
  });
  expect(error).toContain('injected URL allocation failure');
  expect(await page.evaluate(() => window.binaryDownload.state())).toEqual({
    active: 0,
    created: 0,
    revoked: 0,
    timers: 0,
    anchors: 0,
    notifications: 0,
  });
  await page.evaluate(() => window.binaryDownload.dispose());
});

import { expect } from '@playwright/test';
import { test } from '../isolated-webkit-test';
import { installAuxiliaryPaint } from './fixtures/auxiliary-paint';

test.beforeEach(async ({ page }) => {
  await page.setContent(
    '<canvas id="minimap" width="20" height="20"></canvas><canvas id="sparkline" width="20" height="20"></canvas><canvas id="other" width="20" height="20"></canvas>',
  );
});
for (const condition of ['normal', 'freeze'] as const) {
  test(
    condition + ' auxiliary paint is target-local and restores descriptors',
    async ({ page }) => {
      const initial = await page.evaluate(installAuxiliaryPaint, condition);
      expect(initial.disposed).toBe(false);
      const result = await page.evaluate(() => {
        const paint = () => {
          for (const id of ['minimap', 'sparkline', 'other']) {
            const c = (
              document.getElementById(id) as HTMLCanvasElement
            ).getContext('2d')!;
            c.clearRect(0, 0, 20, 20);
            c.fillStyle = 'red';
            c.fillRect(0, 0, 20, 20);
            c.strokeRect(1, 1, 4, 4);
            c.beginPath();
            c.moveTo(1, 1);
            c.lineTo(3, 3);
            c.stroke();
          }
        };
        const pixel = (id: string) => [
          ...(document.getElementById(id) as HTMLCanvasElement)
            .getContext('2d')!
            .getImageData(10, 10, 1, 1).data,
        ];
        paint();
        const during = window.auxiliaryPaint!.snapshot();
        const pixels = ['minimap', 'sparkline', 'other'].map(pixel);
        const control = window.auxiliaryPaint!;
        const restored = control.dispose();
        const twice = control.dispose();
        const noOwnMethods = ['minimap', 'sparkline'].every((id) =>
          ['clearRect', 'fillRect', 'strokeRect', 'stroke'].every(
            (k) =>
              !Object.hasOwn(
                (document.getElementById(id) as HTMLCanvasElement).getContext(
                  '2d',
                )!,
                k,
              ),
          ),
        );
        paint();
        return {
          during,
          pixels,
          restored,
          twice,
          noOwnMethods,
          after: ['minimap', 'sparkline', 'other'].map(pixel),
          globalCleared: window.auxiliaryPaint === undefined,
        };
      });
      expect(result.pixels[2]).toEqual([255, 0, 0, 255]);
      expect(result.pixels[0]).toEqual(
        condition === 'normal' ? [255, 0, 0, 255] : [0, 0, 0, 0],
      );
      expect(result.pixels[1]).toEqual(result.pixels[0]);
      for (const target of result.during.targets)
        for (const count of Object.values(target.methods))
          expect(count).toEqual({
            observed: 1,
            forwarded: condition === 'normal' ? 1 : 0,
            blocked: condition === 'freeze' ? 1 : 0,
          });
      expect(result.restored).toEqual(result.twice);
      expect(result.restored.disposed).toBe(true);
      expect(result.restored.targets.every((t) => t.restored)).toBe(true);
      expect(result.noOwnMethods && result.globalCleared).toBe(true);
      expect(result.after).toEqual(Array(3).fill([255, 0, 0, 255]));
    },
  );
}
test('restores an existing own method and rolls back partial installation', async ({
  page,
}) => {
  const own = await page.evaluate(() => {
    const c = (
      document.getElementById('minimap') as HTMLCanvasElement
    ).getContext('2d')!;
    const original = c.fillRect;
    const wrapped = function (
      this: CanvasRenderingContext2D,
      ...args: Parameters<typeof original>
    ) {
      return original.apply(this, args);
    };
    Object.defineProperty(c, 'fillRect', {
      value: wrapped,
      configurable: true,
      writable: false,
      enumerable: true,
    });
    (window as any).previousAuxiliaryMethod = wrapped;
    const d = Object.getOwnPropertyDescriptor(c, 'fillRect')!;
    return {
      configurable: d.configurable,
      writable: d.writable,
      enumerable: d.enumerable,
    };
  });
  await page.evaluate(installAuxiliaryPaint, 'normal');
  expect(
    await page.evaluate(() => {
      window.auxiliaryPaint!.dispose();
      const c = (
        document.getElementById('minimap') as HTMLCanvasElement
      ).getContext('2d')!;
      const d = Object.getOwnPropertyDescriptor(c, 'fillRect')!;
      return {
        same: d.value === (window as any).previousAuxiliaryMethod,
        configurable: d.configurable,
        writable: d.writable,
        enumerable: d.enumerable,
      };
    }),
  ).toEqual({
    same: true,
    configurable: own.configurable,
    writable: false,
    enumerable: true,
  });
  await page.evaluate(() =>
    Object.preventExtensions(
      (document.getElementById('sparkline') as HTMLCanvasElement).getContext(
        '2d',
      )!,
    ),
  );
  await expect(
    page.evaluate(installAuxiliaryPaint, 'freeze'),
  ).rejects.toThrow();
  expect(
    await page.evaluate(() => {
      const c = (
        document.getElementById('minimap') as HTMLCanvasElement
      ).getContext('2d')!;
      return (
        window.auxiliaryPaint === undefined &&
        c.fillRect === (window as any).previousAuxiliaryMethod &&
        !Object.hasOwn(c, 'clearRect')
      );
    }),
  ).toBe(true);
});
test('foreign ownership is preserved and cleanup failure is observable', async ({
  page,
}) => {
  await page.evaluate(installAuxiliaryPaint, 'freeze');
  const result = await page.evaluate(() => {
    const c = (
      document.getElementById('minimap') as HTMLCanvasElement
    ).getContext('2d')!;
    const foreign = () => {};
    Object.defineProperty(c, 'fillRect', {
      value: foreign,
      configurable: true,
    });
    let error = '';
    try {
      window.auxiliaryPaint!.dispose();
    } catch (e) {
      error = String(e);
    }
    return {
      error,
      preserved: c.fillRect === foreign,
      otherRestored: !Object.hasOwn(c, 'stroke'),
      cleared: window.auxiliaryPaint === undefined,
    };
  });
  expect(result.error).toContain('cleanup failed');
  expect(result.preserved && result.otherRestored && result.cleared).toBe(true);
});

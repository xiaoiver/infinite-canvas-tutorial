import { expect } from '@playwright/test';
import { test } from '../isolated-webkit-test';
import { PNG } from 'pngjs';
import type {} from './fixtures/ecs-blend';
import type { ThemeMode, TesselationMethod } from '../../packages/ecs/src';

test('repaints inherited group color and fill rules through theme switches, overrides and undo', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/ecs-blend.html');
  await expect(page.locator('#status')).toHaveText('Ready');
  await page.evaluate(async () => {
    const api = window.blendTest.api();
    await api.edit(
      () =>
        api.setAppState({
          themeMode: 'light' as ThemeMode,
          variables: {
            paint: {
              type: 'color',
              value: [
                { value: 'red' },
                { value: 'blue', theme: { Mode: 'Dark' } },
              ],
            },
          },
        }),
      { capture: 'NEVER' },
    );
    await window.blendTest.renderNodes([
      {
        id: 'group',
        type: 'g',
        zIndex: 0,
        x: 0,
        y: 0,
        fills: [{ type: 'solid', value: '$paint' }],
      },
      {
        id: 'child',
        type: 'rect',
        parentId: 'group',
        zIndex: 1,
        x: 40,
        y: 40,
        width: 100,
        height: 100,
      },
      {
        id: 'rough',
        type: 'rough-rect',
        parentId: 'group',
        zIndex: 2,
        x: 200,
        y: 40,
        width: 100,
        height: 100,
        roughFillStyle: 'solid',
        roughRoughness: 0,
        roughSeed: 1,
      },
      {
        id: 'rule',
        type: 'path',
        parentId: 'group',
        zIndex: 3,
        d: 'M400 40h100v100h-100Z M430 70h40v40h-40Z',
        // libtess supports both fill rules; Earcut uses contour winding.
        tessellationMethod: 'libtess' as TesselationMethod,
      },
    ]);
    api.clearHistory();
  });
  const pixel = async (x = 40) => {
    await page.evaluate(() => window.blendTest.settle());
    const url = await page
      .locator('#actual')
      .evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
    const actual = PNG.sync.read(Buffer.from(url.split(',')[1], 'base64'));
    return [
      ...actual.data.subarray(
        (40 * actual.width + x) * 4,
        (40 * actual.width + x) * 4 + 4,
      ),
    ];
  };
  expect(await pixel()).toEqual([255, 0, 0, 255]);
  expect(await pixel(120)).toEqual([255, 0, 0, 255]);
  await page.evaluate(async () => {
    const api = window.blendTest.api();
    await api.edit(() => api.setAppState({ themeMode: 'dark' as ThemeMode }), {
      capture: 'NEVER',
    });
  });
  expect(await pixel()).toEqual([0, 0, 255, 255]);
  expect(await pixel(120)).toEqual([0, 0, 255, 255]);
  await page.evaluate(async () => {
    const api = window.blendTest.api();
    await api.edit(() =>
      api.updateNode(api.getNodeById('child'), {
        fills: [{ type: 'solid', value: 'lime' }],
      }),
    );
  });
  expect(await pixel()).toEqual([0, 255, 0, 255]);
  await page.evaluate(async () => {
    const api = window.blendTest.api();
    await api.edit(() =>
      api.updateNode(api.getNodeById('child'), { fills: undefined }),
    );
  });
  expect(await pixel()).toEqual([0, 0, 255, 255]);
  await page.evaluate(() => window.blendTest.api().undo());
  expect(await pixel()).toEqual([0, 255, 0, 255]);
  await page.evaluate(() => window.blendTest.api().redo());
  expect(await pixel()).toEqual([0, 0, 255, 255]);
  expect(await pixel(225)).toEqual([0, 0, 255, 255]);
  await page.evaluate(async () => {
    const api = window.blendTest.api();
    await api.edit(() =>
      api.updateNode(api.getNodeById('group'), { fillRule: 'evenodd' }),
    );
  });
  const background = await pixel(310);
  expect(background).not.toEqual([0, 0, 255, 255]);
  expect(await pixel(225)).toEqual(background);
  await page.evaluate(() => window.blendTest.api().undo());
  expect(await pixel(225)).toEqual([0, 0, 255, 255]);
  await page.evaluate(async () => {
    const api = window.blendTest.api();
    await api.edit(() => {
      const parent = api.getNodeById('group');
      if (parent.type !== 'g') throw new Error('Expected the group fixture');
      api.updateNodes([
        { ...parent, fills: [{ type: 'solid', value: 'red' }] },
      ]);
    });
  });
  expect(await pixel()).toEqual([255, 0, 0, 255]);
  expect(await pixel(120)).toEqual([255, 0, 0, 255]);
  expect(
    await page.evaluate(() =>
      Object.prototype.hasOwnProperty.call(
        window.blendTest.api().getNodeById('child'),
        'fills',
      ),
    ),
  ).toBe(false);
  await page.evaluate(() => window.blendTest.api().undo());
  expect(await pixel()).toEqual([0, 0, 255, 255]);
  expect(await pixel(120)).toEqual([0, 0, 255, 255]);
  expect(errors).toEqual([]);
});

for (const action of ['undo', 'redo'] as const) {
  test(`keeps restored variable colors intact through repeated ${action} after an inactive notification alias is mutated`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/ecs-blend.html');
    await expect(page.locator('#status')).toHaveText('Ready');
    const result = await page.evaluate(async (action) => {
      const fixture = window.blendTest,
        api = fixture.api();
      const variables = (value: string) => ({
        paint: {
          type: 'color' as const,
          value: [{ value }, { value: 'navy', theme: { Mode: 'Dark' } }],
        },
      });
      await api.edit(
        () =>
          api.setAppState(
            { themeMode: 'light' as ThemeMode, variables: variables('red') },
            { replaceVariables: true },
          ),
        { capture: 'NEVER' },
      );
      await fixture.renderNodes([
        {
          id: 'group',
          type: 'g',
          x: 0,
          y: 0,
          zIndex: 0,
          fills: [{ type: 'solid', value: '$paint' }],
        },
        {
          id: 'child',
          type: 'rect',
          parentId: 'group',
          x: 40,
          y: 40,
          width: 100,
          height: 100,
          zIndex: 1,
        },
      ]);
      api.clearHistory();
      await api.edit(() => api.setAppState({ variables: variables('blue') }));
      if (action === 'redo') {
        api.undo();
        await fixture.settle();
      }
      let retained: ReturnType<typeof variables> | undefined;
      const stop = api.subscribe(({ appState }) => {
        retained = appState.variables as ReturnType<typeof variables>;
      });
      api[action]();
      await fixture.settle();
      stop();
      const read = async () => {
        await fixture.settle();
        return {
          variables: structuredClone(api.getAppState().variables),
          nodes: api.getNodesSnapshot(),
          history: api.getHistoryState(),
          png: document
            .querySelector<HTMLCanvasElement>('#actual')!
            .toDataURL(),
        };
      };
      const first = await read();
      api[action === 'undo' ? 'redo' : 'undo']();
      const opposite = await read();
      if (!retained) throw new Error('Expected the real history notification');
      retained.paint.value[0].value = 'lime';
      retained.paint.value[1].theme!.Mode = 'Light';
      const inactive = await read();
      api[action]();
      const again = await read();
      return { first, opposite, inactive, again };
    }, action);
    // Inactive mutation must preserve the entire live state, including stamps.
    expect(result.inactive).toEqual(result.opposite);
    expect(result.again.variables).toEqual(result.first.variables);
    const content = (nodes: typeof result.first.nodes) =>
      nodes.map(({ version, versionNonce, updated, ...node }) => node);
    const captures = [result.first, result.opposite, result.again];
    const groups = captures.map(
      (capture) => capture.nodes.find((node) => node.id === 'group')!,
    );
    for (const [i, capture] of captures.entries()) {
      // Rebinding keeps document content/order; each actual restore generates
      // one new group version. The unaffected child keeps its complete record.
      expect(content(capture.nodes)).toEqual(content(result.first.nodes));
      expect(capture.nodes.find((node) => node.id === 'child')).toEqual(
        result.first.nodes.find((node) => node.id === 'child'),
      );
      const group = groups[i];
      expect(Number.isSafeInteger(group.version)).toBe(true);
      expect(Number.isSafeInteger(group.versionNonce)).toBe(true);
      expect(Number.isSafeInteger(group.updated)).toBe(true);
      expect(group.updated).toBeGreaterThan(0);
      if (i) expect(group.version).toBe(groups[i - 1].version! + 1);
    }
    expect(result.again.history).toEqual({
      canUndo: action === 'redo',
      canRedo: action === 'undo',
    });
    const expected = action === 'undo' ? [255, 0, 0, 255] : [0, 0, 255, 255];
    const opposite = action === 'undo' ? [0, 0, 255, 255] : [255, 0, 0, 255];
    for (const [capture, color] of [
      [result.first, expected],
      [result.opposite, opposite],
      [result.again, expected],
    ] as const) {
      const actual = PNG.sync.read(
        Buffer.from(capture.png.split(',')[1], 'base64'),
      );
      const offset = (64 * actual.width + 64) * 4;
      expect([...actual.data.subarray(offset, offset + 4)]).toEqual(color);
    }
    expect(errors).toEqual([]);
  });
}

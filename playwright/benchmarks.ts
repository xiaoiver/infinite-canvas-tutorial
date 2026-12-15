import type { PlaywrightTestConfig } from '@playwright/test';
import workflowDemo from '../examples/workflow-canvas/playwright.config';
import { graphicsProfileUse } from '../scripts/graphics-profile-tools.mjs';
import batching from './batching.config';
import browser from './browser.config';
import polyline from './polyline-lod.config';
import text from './text-lod.config';

const timing = { trace: 'off', screenshot: 'off' } as const;

const renderer = {
  ...polyline,
  use: { ...polyline.use, ...timing },
} satisfies PlaywrightTestConfig;

const glyphs = {
  ...renderer,
  webServer: {
    ...renderer.webServer,
    url: 'http://127.0.0.1:4175/glyph-atlas.html',
  },
};

const strokes = {
  ...renderer,
  timeout: 300000,
  use: {
    ...renderer.use,
    launchOptions: {
      ...renderer.use.launchOptions,
      executablePath: process.env.WORKFLOW_CHROMIUM || undefined,
    },
  },
  webServer: {
    cwd: '..',
    command:
      'node node_modules/vite/bin/vite.js --config __tests__/browser/stroke-batching.vite.config.ts',
    url: 'http://127.0.0.1:4175/core-path-instances.html',
    reuseExistingServer: false,
    timeout: 60000,
  },
};

const workflow = {
  ...workflowDemo,
  timeout: 600000,
  use: {
    ...workflowDemo.use,
    baseURL: 'http://127.0.0.1:4181',
    ...timing,
  },
  webServer: {
    cwd: '..',
    command:
      'node node_modules/vite/bin/vite.js --config examples/workflow-canvas/vite.bench.config.ts',
    url: 'http://127.0.0.1:4181',
    reuseExistingServer: false,
    timeout: 60000,
  },
} satisfies PlaywrightTestConfig;

// Select the server before Playwright starts. Several fixtures share port 4175
// but require different Vite entry points and readiness URLs.
export function benchmarkConfig(
  name: string | undefined,
): PlaywrightTestConfig {
  function bench(
    base: PlaywrightTestConfig,
    { spec = name, output = name + '-bench' } = {},
  ) {
    return {
      ...base,
      testDir: '../scripts',
      testMatch: spec + '.bench.spec.ts',
      outputDir: '../.test-results/' + output,
    };
  }

  switch (name) {
    case 'svg-import':
      return {
        ...browser,
        testMatch: 'svg-import-profile.bench.ts',
        testIgnore: [],
      };
    case 'batching':
      return bench(batching, { output: 'browser' });
    case 'text-lod':
      return bench({ ...text, use: { ...text.use, ...timing } });
    case 'polyline-lod':
    case 'path-instancing':
    case 'core-path-instancing':
    case 'mixed-renderer':
      return bench(renderer);

    case 'glyph-atlas':
    case 'glyph-sharing':
    case 'text-batching':
    case 'batch-allocations':
    case 'edit-phases':
    case 'idle-rendering':
      return bench(glyphs);
    case 'sdf-quad-probe':
      return bench(glyphs, { output: name });

    case 'image-texture-sharing':
    case 'image-batching': {
      const batch = name === 'image-batching';
      const base = batch ? strokes : renderer;
      return bench(
        {
          ...base,
          use: { ...base.use, viewport: { width: 1000, height: 760 } },
          webServer: {
            ...base.webServer,
            url: 'http://127.0.0.1:4175/image-sharing.html',
            reuseExistingServer: false,
            timeout: 120000,
          },
        },
        { output: batch ? 'image-batch-bench' : undefined },
      );
    }
    case 'stroke-batching':
      return bench(strokes, { output: 'stroke-batch-bench' });
    case 'stroke-reuse':
      return bench(strokes);
    case 'camera-replay':
      return bench({
        ...strokes,
        use: { ...strokes.use, ...graphicsProfileUse(strokes.use) },
      });

    case 'workflow':
      return bench(workflow, { spec: 'workflow-navigation' });
    case 'document-versions':
    case 'workflow-replay':
    case 'workflow-completed-drag':
      return bench(workflow);
    case 'snapshot-values':
      return bench(workflow, {
        spec: 'workflow-snapshot-values',
        output: 'snapshot-values-acquisition',
      });
    case 'workflow-input':
    case 'workflow-continuous': {
      const webkit = process.env.WORKFLOW_INPUT_BROWSER === 'webkit';
      return bench({
        ...workflow,
        use: {
          ...workflow.use,
          browserName: webkit ? 'webkit' : 'chromium',
          launchOptions: webkit ? {} : workflow.use.launchOptions,
          ...graphicsProfileUse(workflow.use),
        },
      });
    }
    default:
      throw new Error(
        'Unknown benchmark "' +
          (name ?? '') +
          '". Run node playwright/bench.mjs <scenario>.',
      );
  }
}

import { defineConfig } from '@playwright/test';
import {
  graphicsProfileUse,
  graphicsProfileMode,
} from '../scripts/graphics-profile-tools.mjs';
if (!graphicsProfileMode())
  throw new Error('Set BENCH_GRAPHICS_PROFILE=hardware');
export default defineConfig({
  testDir: '../scripts',
  testMatch: 'graphics-profile.preflight.spec.ts',
  outputDir: '../.test-results/graphics-preflight',
  workers: 1,
  retries: 0,
  timeout: 60000,
  use: {
    browserName: 'chromium',
    trace: 'off',
    screenshot: 'off',
    ...graphicsProfileUse({
      launchOptions: {
        executablePath: process.env.WORKFLOW_CHROMIUM || undefined,
      },
    }),
  },
});

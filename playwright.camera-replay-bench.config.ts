import { defineConfig } from '@playwright/test';
import base from './playwright.stroke-reuse-bench.config';
import { graphicsProfileUse } from './scripts/graphics-profile-tools.mjs';
export default defineConfig({
  ...base,
  testMatch: 'camera-replay.bench.spec.ts',
  outputDir: '.test-results/camera-replay-bench',
  use: { ...base.use, ...graphicsProfileUse(base.use) },
});

import { defineConfig } from '@playwright/test';
import base from './playwright.edit-phases-bench.config';
export default defineConfig({
  ...base,
  testMatch: 'sdf-quad-probe.bench.spec.ts',
  outputDir: '.test-results/sdf-quad-probe',
});

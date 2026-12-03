import { defineConfig } from '@playwright/test';
import base from './playwright.workflow-bench.config';
export default defineConfig({
  ...base,
  testMatch: 'workflow-snapshot-values.bench.spec.ts',
  outputDir: '.test-results/snapshot-values-acquisition',
});

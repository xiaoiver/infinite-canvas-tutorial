import { defineConfig } from '@playwright/test';
import { benchmarkConfig } from './benchmarks';

export default defineConfig(benchmarkConfig(process.env.PW_BENCH));

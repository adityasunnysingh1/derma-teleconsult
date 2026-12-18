import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    environment: 'node',
    include: ['test/**/*.spec.ts', 'src/**/*.spec.ts'],
    fileParallelism: false, // DB-backed suites must not race each other
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
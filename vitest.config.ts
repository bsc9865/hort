import { defineConfig } from 'vitest/config';

// Per-package Vitest projects are added once the first packages exist (phase 0, step 2).
export default defineConfig({
  test: {
    include: ['{apps,packages}/*/src/**/*.test.{ts,tsx}'],
    passWithNoTests: true,
  },
});

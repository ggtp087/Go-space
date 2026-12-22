import { defineConfig } from 'vitest/config'

// API tests against the real database (schema app only); each test file
// creates its own gospace-test-…@example.test accounts and deletes them.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
    environment: 'node',
    // One file at a time: the files share the database.
    fileParallelism: false,
    testTimeout: 30_000,
    // `npm --prefix server run coverage`: statements + branches (v8) over every file in src/.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text-summary', 'json-summary', 'html'],
      reportsDirectory: 'coverage',
    },
    hookTimeout: 30_000,
  },
})

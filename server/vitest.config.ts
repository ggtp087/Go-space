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
    hookTimeout: 30_000,
  },
})

import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'pipeline',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    // The pipeline e2e writes to the local stack: `npm run e2e --workspace @sarvis/pipeline` (P6.12).
    exclude: ['test/e2e/**', '**/node_modules/**'],
  },
});

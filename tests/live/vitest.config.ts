/**
 * @fileoverview Vitest config for the tests that read the publishers' sites. The root config leaves them out, so that the default run needs no network. It doesn't extend the framework's base config, which the package ships without types.
 * @module tests/live/vitest.config
 */

import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: fileURLToPath(new URL('../..', import.meta.url)),
  test: {
    name: 'live',
    include: ['tests/live/**/*.test.ts'],
    // One call may take 45 seconds, and MCP clients give up after 60.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});

/**
 * @fileoverview Gives the server a store of its own for one test file. The configuration is read once per process, and defining a tool already reads it, so a test file imports this before anything else.
 * @module tests/mcp-server/tools/tool-env
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';

/** Where the store of this test file is. */
export const FOLDER = mkdtempSync(join(tmpdir(), 'open-standards-tools-'));

process.env.STANDARDS_DATA_DIR = FOLDER;
process.env.STANDARDS_INDEX = 'off';
delete process.env.STANDARDS_CLAMP_LIMITS;

afterAll(() => rmSync(FOLDER, { recursive: true, force: true }));

/**
 * @fileoverview The server's own environment variables. The framework reads its own.
 * @module src/config/server-config
 */

import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { z } from '@cyanheads/mcp-ts-core';
import { parseEnvConfig } from '@cyanheads/mcp-ts-core/config';

/**
 * A folder of the server's own in the user's cache directory. `XDG_CACHE_HOME` counts wherever it is set, macOS included, and only when it is an absolute path, as its specification says.
 */
function defaultDataDir(): string {
  const { LOCALAPPDATA: local, XDG_CACHE_HOME: xdg } = process.env;
  const folder = 'open-standards-mcp-server';
  if (process.platform === 'win32') {
    return join(local?.trim() || join(homedir(), 'AppData', 'Local'), folder, 'Cache');
  }
  if (xdg !== undefined && isAbsolute(xdg)) return join(xdg, folder);
  const cache = process.platform === 'darwin' ? join('Library', 'Caches') : '.cache';
  return join(homedir(), cache, folder);
}

const ServerConfigSchema = z.object({
  dataDir: z
    .string()
    .default(defaultDataDir)
    .transform((path) => resolve(path.trim()))
    .describe('Folder for the database, as an absolute path. It may not exist yet.'),
  index: z.stringbool().default(true).describe('Runs the background fill and refresh.'),
  clampLimits: z
    .stringbool()
    .default(true)
    .describe('Lowers a limit over the cap to the cap. When false, such a limit is an error.'),
  githubToken: z
    .string()
    .trim()
    .optional()
    .describe('Raises the GitHub API limit from 60 requests an hour. Sent only to api.github.com.'),
});

export type ServerConfig = z.infer<typeof ServerConfigSchema>;

let parsed: ServerConfig | undefined;

/**
 * The parsed variables, read once per process. It resolves the data folder's path and creates nothing.
 *
 * Call it in `setup()`, so that a bad value stops the server at startup.
 *
 * @throws ConfigurationError naming the variable at fault.
 */
export function getServerConfig(): ServerConfig {
  parsed ??= parseEnvConfig(ServerConfigSchema, {
    dataDir: 'STANDARDS_DATA_DIR',
    index: 'STANDARDS_INDEX',
    clampLimits: 'STANDARDS_CLAMP_LIMITS',
    githubToken: 'GITHUB_TOKEN',
  });
  return parsed;
}

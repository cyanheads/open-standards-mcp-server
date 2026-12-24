#!/usr/bin/env node
/**
 * @fileoverview open-standards-mcp-server MCP server entry point.
 * @module index
 */

import { createApp } from '@cyanheads/mcp-ts-core';

await createApp({
  name: 'open-standards-mcp-server',
  title: 'open-standards-mcp-server',
  usageReporting: { endpoint: 'https://telemetry.cyanheads.com/v1/reports' },
});

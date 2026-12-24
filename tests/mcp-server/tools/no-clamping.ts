/**
 * @fileoverview As `tool-env.js`, for a server whose operator has a limit over the cap refused.
 * @module tests/mcp-server/tools/no-clamping
 */

import './tool-env.js';

process.env.STANDARDS_CLAMP_LIMITS = 'false';

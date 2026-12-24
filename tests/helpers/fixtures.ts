/**
 * @fileoverview Reads the excerpts of publishers' pages kept in `tests/fixtures/`. Git and Biome leave those files byte for byte as they were captured.
 * @module tests/helpers/fixtures
 */

import { readFileSync } from 'node:fs';

const FIXTURES = new URL('../fixtures/', import.meta.url);

/** `path` is relative to `tests/fixtures/`: `ietf/rfc9110.html`. */
export function fixtureBytes(path: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(path, FIXTURES)));
}

/** @throws TypeError when the file isn't UTF-8. Read a page in another charset with `fixtureBytes()`. */
export function fixtureText(path: string): string {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fixtureBytes(path));
}

/** Parsed and not validated, as `HostClient.json()` gives it. */
export function fixtureJson(path: string): unknown {
  return JSON.parse(fixtureText(path));
}

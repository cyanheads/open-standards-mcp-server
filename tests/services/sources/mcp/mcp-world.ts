/**
 * @fileoverview Entries of the two MCP lists as the catalog holds them, and the outline of a document, for the tests of what is read.
 * @module tests/services/sources/mcp/mcp-world
 */

import { currencyOf } from '../../../../src/domain/currency.js';
import type { CatalogEntry, ParsedDocument, ParsedSection } from '../../../../src/domain/model.js';
import { mcpAdapter } from '../../../../src/services/sources/mcp.js';
import type { ReadRequest } from '../../../../src/services/sources/source-adapter.js';
import { type FakePage, fakeHosts, READ_AT } from '../../../helpers/fake-hosts.js';
import { extensions, site } from '../../../helpers/mcp-repository.js';

/** An entry of either list. */
export async function mcpEntry(id: string): Promise<CatalogEntry> {
  const { io } = fakeHosts({ ...site(), ...extensions() });
  for (const { id: list } of mcpAdapter.lists) {
    const load = await mcpAdapter.loadList(list, undefined, io);
    if (load.state !== 'loaded') continue;
    const entries = new Map(load.entries.map((entry) => [entry.id, entry]));
    const found = entries.get(id);
    if (found) {
      return { ...found, currency: currencyOf(found, (other) => entries.get(other), READ_AT) };
    }
  }
  throw new Error(`No list has ${id}.`);
}

/** Reads from hosts that have these pages and no others. */
export function readFrom(pages: Record<string, FakePage>, request: ReadRequest) {
  const { io, requests } = fakeHosts(pages);
  if (!mcpAdapter.read) throw new Error('The source reads nothing.');
  return { result: mcpAdapter.read(request, io), requests };
}

export async function documentFrom(
  pages: Record<string, FakePage>,
  request: ReadRequest,
): Promise<ParsedDocument> {
  const result = await readFrom(pages, request).result;
  if (result.state !== 'read') throw new Error(`The read ended as ${JSON.stringify(result)}.`);
  return result.document;
}

/** Id, number, heading, and depth of each section. */
export const outline = (sections: readonly ParsedSection[]) =>
  sections.map(({ heading, id, level, number = '' }) => [id, number, heading, level]);

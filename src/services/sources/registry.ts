/**
 * @fileoverview Every publisher's adapter, once. The catalog gives each list to the adapter that brings it, and an entry is read by the adapter whose list it came from.
 * @module src/services/sources/registry
 */

import { BODY_IDS } from '../../domain/bodies.js';
import { cloudeventsAdapter } from './cloudevents.js';
import { commonmarkAdapter } from './commonmark.js';
import { ecmaAdapter } from './ecma.js';
import { graphqlAdapter } from './graphql.js';
import { ietfDraftAdapter } from './ietf-draft.js';
import { ietfRfcAdapter } from './ietf-rfc.js';
import { jsonSchemaAdapter } from './json-schema.js';
import { mcpAdapter } from './mcp.js';
import { nistAdapter } from './nist.js';
import { oasisAdapter } from './oasis.js';
import { ociAdapter } from './oci.js';
import { openapiAdapter } from './openapi.js';
import { openidAdapter } from './openid.js';
import { opentelemetryAdapter } from './opentelemetry.js';
import type { SourceAdapter } from './source-adapter.js';
import { w3cAdapter } from './w3c.js';
import { webrefAdapter } from './webref.js';
import { whatwgAdapter } from './whatwg.js';

/** In the order in which a citation that several lists could hold is looked up. */
export const SOURCE_ADAPTERS: readonly SourceAdapter[] = [
  ietfRfcAdapter,
  ietfDraftAdapter,
  w3cAdapter,
  webrefAdapter,
  whatwgAdapter,
  ecmaAdapter,
  openidAdapter,
  openapiAdapter,
  jsonSchemaAdapter,
  graphqlAdapter,
  mcpAdapter,
  cloudeventsAdapter,
  ociAdapter,
  commonmarkAdapter,
  opentelemetryAdapter,
  nistAdapter,
  oasisAdapter,
];

/**
 * Checks what no type can: that no adapter, list, or publisher within a list is named twice, and that every publisher has a list of its documents. `CatalogService` checks the lists' `needs` when it is made.
 *
 * @throws Error naming the mistake, which stops the server at startup.
 */
export function checkAdapters(adapters: readonly SourceAdapter[]): void {
  if (new Set(adapters).size < adapters.length) throw new Error('An adapter is named twice.');
  const lists = adapters.flatMap((adapter) => adapter.lists);
  const seen = new Set<string>();
  for (const { bodies, id } of lists) {
    if (seen.has(id)) throw new Error(`The list ${id} is named twice.`);
    seen.add(id);
    // The part before a slash is the list that a part belongs to.
    if (id.includes('/')) throw new Error(`The list ${id} is named like a part of another.`);
    if (new Set(bodies).size < bodies.length) {
      throw new Error(`The list ${id} names a publisher twice.`);
    }
  }
  const covered = new Set(
    lists.flatMap(({ bodies, gives = ['entries'] }) => (gives.includes('entries') ? bodies : [])),
  );
  const missing = BODY_IDS.filter((body) => !covered.has(body));
  if (missing.length > 0) throw new Error(`No list has the documents of ${missing.join(', ')}.`);
}

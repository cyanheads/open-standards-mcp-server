/**
 * @fileoverview Documents in `content[]`: the card, and the short form of one that a reference may mean.
 * @module src/mcp-server/tools/render/card
 */

import type { z } from '@cyanheads/mcp-ts-core';
import type { candidateSchema, DocumentCard } from '../wire/document-card.js';
import {
  blocks,
  code,
  codes,
  fact,
  field,
  line,
  link,
  list,
  type Part,
  plain,
  standingParts,
} from './lines.js';
import { quoteIfAny } from './quote.js';

type Ref = DocumentCard['currency']['superseded_by'][number];

/** A document that another one leads to. `name` is the field it is in. */
function refLine(name: string, ref: Ref): string {
  const id = ref.document === undefined ? '' : `${code(ref.document)} `;
  return line(
    `${name}: ${id}${link(ref.title, ref.url)}`,
    fact('version', ref.version),
    fact('status', ref.status),
    fact('is_current', ref.is_current),
    fact('is_draft', ref.is_draft),
    fact('in_force', ref.in_force),
    codes('via', ref.via),
  );
}

/** A card. `extra` is what a tool adds to it, as more items of its list. */
export function card(document: DocumentCard, extra: readonly Part[] = []): string {
  const { currency } = document;
  return blocks(
    `**document** ${code(document.id)}: ${link(document.title, document.url)}`,
    list([
      line(...standingParts(currency), fact('checked_at', currency.checked_at)),
      ...currency.superseded_by.map((ref) => refLine('superseded_by', ref)),
      ...currency.updated_by.map((ref) => refLine('updated_by', ref)),
      ...currency.newer_in_series.map((ref) => refLine('newer_in_series', ref)),
      line(fact('withdrawn_on', currency.withdrawn_on), fact('expires_on', currency.expires_on)),
      line(
        fact('body', document.body),
        fact('version', document.version),
        fact('published', document.published),
        fact('text', document.text),
        fact('text_read_on', document.text_read_on),
        fact('extracted_from', document.extracted_from),
      ),
      field('attribution', plain(document.attribution)),
      field('licence', link(document.licence, document.licence_url)),
      fact('status_text', document.status_text),
      ...extra,
    ]),
    quoteIfAny("publisher_note: the publisher's own warning", document.publisher_note),
  );
}

/** The documents a reference may mean, one item for each. */
export const candidateLines = (
  candidates: readonly z.infer<typeof candidateSchema>[] = [],
): string[] =>
  candidates.map(({ id, is_current, status, title, url }) =>
    line(
      `candidate: ${code(id)} ${link(title, url)}`,
      fact('status', status),
      fact('is_current', is_current),
    ),
  );

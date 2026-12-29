/**
 * @fileoverview The credit line and licence that go with a publisher's text, and when its whole legal notice has to go with it too.
 * @module src/domain/attribution
 */

import { BODIES } from './bodies.js';
import type { Attribution, CatalogEntry, ParsedDocument } from './model.js';
import { nameKey } from './text.js';

/** Headings under which publishers print a document's terms, by `nameKey()`. */
const TERMS_HEADINGS: ReadonlySet<string> = new Set([
  'notices',
  'copyright notice',
  'copyright and software license',
  'copyright and licensing',
  'intellectual property rights',
]);

/** Where the terms of a document that prints its own can be read: its section when it has been parsed, else the document. */
function termsAddress(entry: CatalogEntry, document?: Pick<ParsedDocument, 'sections'>): string {
  const { licenceInDocument, licenceUrl } = BODIES[entry.body];
  if (!licenceInDocument) return licenceUrl;
  const section = document?.sections.find(
    ({ heading, role }) => role === 'boilerplate' && TERMS_HEADINGS.has(nameKey(heading)),
  );
  if (section) return section.url;
  const url = entry.textUrl ?? entry.url;
  const fragment =
    typeof licenceInDocument.fragment === 'function'
      ? licenceInDocument.fragment(entry)
      : licenceInDocument.fragment;
  return fragment === undefined ? url : `${url.replace(/#.*$/, '')}#${fragment}`;
}

/**
 * Credits a document: its title, id, and authors as the list names them, and its copyright line once the text has been read.
 *
 * The licence is the one the document itself links, and otherwise its publisher's.
 */
export function attributionFor(
  entry: CatalogEntry,
  document?: Pick<ParsedDocument, 'copyright' | 'licence' | 'sections' | 'statusText'>,
): Attribution {
  const parts = [entry.title, entry.id, entry.authors?.join(', '), document?.copyright]
    .map((part) => part?.trim().replace(/\.$/, ''))
    .filter(Boolean);
  return {
    credit: `${parts.join('. ')}.`,
    licence: document?.licence?.name ?? BODIES[entry.body].licence,
    licenceUrl: document?.licence?.url ?? termsAddress(entry, document),
    ...(document?.statusText !== undefined && { statusText: document.statusText }),
  };
}

/** The share of an RFC's or a draft's text above which its copyright section goes with it. */
const NOTICE_SHARE = 1 / 5;

/**
 * The document's own copyright section, word for word, when a response shows more than a fifth of an IETF document. Undefined otherwise, and for an RFC from before they had one.
 *
 * `shownCharacters` counts the text of the blocks shown.
 */
export function dueLegalNotice(
  entry: Pick<CatalogEntry, 'body'>,
  document: ParsedDocument,
  shownCharacters: number,
): string | undefined {
  if (entry.body !== 'ietf' || document.legal === undefined) return undefined;
  let total = 0;
  for (const { blocks } of document.sections) for (const { text } of blocks) total += text.length;
  return shownCharacters > total * NOTICE_SHARE ? document.legal : undefined;
}

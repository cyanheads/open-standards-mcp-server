/**
 * @fileoverview Reads the publications that NIST keeps as web pages: SP 800-63-4, the Digital Identity Guidelines, and its volumes A, B, and C.
 * @module src/services/sources/nist/pages
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type { Block, ParsedSection, SourceStamp } from '../../../domain/model.js';
import { canonicalUrl } from '../../../domain/reference/urls.js';
import { readHtml } from '../shared/html-reader.js';
import { decodeHtml } from '../shared/html-walk.js';
import { sp80063 } from '../shared/profiles/sp800-63.js';
import { statedInformative } from '../shared/section-roles.js';
import type { SourceIo } from '../source-adapter.js';

const SITE = 'https://pages.nist.gov/800-63-4';

/** The page of each publication by its id. */
export const PUBLICATION_PAGES: ReadonlyMap<string, string> = new Map([
  ['SP800-63-4', `${SITE}/sp800-63.html`],
  ['SP800-63A-4', `${SITE}/sp800-63a.html`],
  ['SP800-63B-4', `${SITE}/sp800-63b.html`],
  ['SP800-63C-4', `${SITE}/sp800-63c.html`],
]);

/** What reading a page gave. */
export type PageText =
  | { state: 'unchanged' }
  | { state: 'unreadable'; why: 'broken_link' }
  | { state: 'read'; sections: ParsedSection[]; stamp: SourceStamp };

/** "Section 1 introduces the document. This section is informative." and "Appendix B discusses syncable authenticators. This appendix is normative." */
const CHAPTER_KIND =
  /^(?:Section|Appendix) (\d+|[A-Z]) [^.]+\. This (?:section|appendix) is (informative|normative)\b/;
const REFERENCES_KIND = /^The References section [^.]+\. This section is informative\b/;

const saysItself = ({ blocks }: ParsedSection) =>
  blocks.slice(0, 3).some(({ text }) => statedInformative(text) !== undefined);

/**
 * Marks the chapters that § 1.2, "Document Structure", calls informative.
 *
 * What a chapter says of itself goes first, and the reader has found that. SP 800-63A-4 has two appendices B, and its sentence about "Appendix B" is of the second. A chapter that neither speaks of stays normative.
 */
function withKinds(sections: readonly ParsedSection[]): ParsedSection[] {
  const structure = sections.find(({ heading }) => /^document structure$/i.test(heading));
  const informative = new Set<string>();
  for (const { text } of structure?.blocks ?? []) {
    const [, number, kind] = CHAPTER_KIND.exec(text) ?? [];
    if (number !== undefined && kind === 'informative') informative.add(number);
    if (REFERENCES_KIND.test(text)) informative.add('references');
  }
  let isInformative = false;
  return sections.map((section) => {
    if (section.parent === undefined) {
      isInformative =
        !saysItself(section) && informative.has(section.number ?? section.heading.toLowerCase());
    }
    return isInformative ? { ...section, informative: true } : section;
  });
}

const idsOf = ({ ids = [] }: Block, prefix: string) =>
  ids.flatMap((id) => (id.startsWith(prefix) ? id.slice(prefix.length) : []));

/** Puts each footnote after the block that has its number, as in the publications read from PDF. A page has them at the end of the chapter, and counts them from 1 in each. */
function withFootnotes(sections: readonly ParsedSection[]): ParsedSection[] {
  const notes = new Map<string, Block>();
  for (const block of sections.flatMap(({ blocks }) => blocks)) {
    for (const name of idsOf(block, 'fn:')) notes.set(name, block);
  }
  const marks = sections.flatMap(({ blocks }) => blocks.flatMap((block) => idsOf(block, 'fnref:')));
  const placed = new Set(marks.map((name) => notes.get(name)));
  return sections.map((section) => ({
    ...section,
    blocks: section.blocks.flatMap((block) => [
      ...(placed.has(block) ? [] : [block]),
      ...idsOf(block, 'fnref:').flatMap((name) => notes.get(name) ?? []),
    ]),
  }));
}

/**
 * Reads a publication from its page.
 *
 * @throws McpError with `data.reason: 'source_unavailable'` for a page that was cut off, has no headings, or is another publication's.
 */
export async function readPublicationPage(
  id: string,
  url: string,
  have: SourceStamp | undefined,
  io: SourceIo,
): Promise<PageText> {
  const answer = await io.http.bytes({ url, have, expect: [404] }, io);
  if (answer.state === 'unchanged') return { state: 'unchanged' };
  if (answer.state === 'status') return { state: 'unreadable', why: 'broken_link' };
  const broken = (message: string) =>
    serviceUnavailable(message, { reason: 'source_unavailable', url });
  if (canonicalUrl(answer.url) !== canonicalUrl(url)) {
    throw broken(`The page of ${id} leads to ${answer.url}.`);
  }
  const page = { html: decodeHtml(answer.body, answer.contentType), url };
  const { complete, pageTitle = '', sections } = readHtml([page], sp80063());
  if (!complete) throw broken(`The page of ${id} was cut off.`);
  // "NIST Special Publication 800-63B", and "NIST Special Publication 800-63-4" for the first volume.
  const printed = /^NIST Special Publication (800-63[A-C]?)(?:-4)?$/.exec(pageTitle)?.[1];
  if (`SP${printed}-4` !== id) throw broken(`The page for ${id} is "${pageTitle}".`);
  return { state: 'read', sections: withFootnotes(withKinds(sections)), stamp: answer.stamp };
}

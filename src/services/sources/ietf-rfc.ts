/**
 * @fileoverview The source for RFCs: their index, errata, and unissued numbers, and the text of one RFC from the RFC Editor's HTML.
 * @module src/services/sources/ietf-rfc
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type { ParsedSection } from '../../domain/model.js';
import { nameKey } from '../../domain/text.js';
import { loadErrata } from './ietf-rfc/errata.js';
import { loadNeverIssued, loadRfcIndex } from './ietf-rfc/rfc-index.js';
import { documentNotices } from './shared/document-notices.js';
import { readHtml } from './shared/html-reader.js';
import { decodeHtml, generatorOf, walkHtml } from './shared/html-walk.js';
import { type PagedSource, readPagedHtml } from './shared/page-text.js';
import { xml2rfc } from './shared/profiles/xml2rfc.js';
import type { ReadRequest, ReadResult, SourceAdapter, SourceIo } from './source-adapter.js';

/** An RFC read from its page. `number` is the one the page gives itself. */
interface RfcPage {
  isWhole: boolean;
  number: string | undefined;
  sections: ParsedSection[];
}

/** `Request for Comments: 2119`, `Request for Comments: #104`, `Request for Comments: RFC 1006`, spelled `Commments` in RFC 2348 and without `for` in RFC 297; or `RFC:  791`, `RFC#:    396`, `NWG/RFC# 640`, `RFC-29`. */
const PRINTED_NUMBER =
  /\b(?:(requests?\s+(?:for\s+)?com+ents?)|RFC)[\s:#-]*(?:(?:no\.?|rfc)[\s#]*)?(\d{1,5})\b/gi;
const OPENING_LENGTH = 3000;

/** The header of RFC 6312 has the number of another RFC. */
const MISPRINTS: ReadonlyMap<string, string> = new Map([['6312', '6212']]);

/** The number that an old RFC gives itself in its first lines. Those can mention other RFCs too: the first number and the first after "Request for Comments" count, and without those words it is enough that `expected` is among them. One without any number, RFC 701, is known by its title. */
function printedNumber(
  opening: string,
  { expected, title }: { expected: string; title: string },
): string | undefined {
  const all = [...opening.matchAll(PRINTED_NUMBER)];
  const numbers = all.map(([, , number]) => number);
  const stated = all.find(([, words]) => words !== undefined)?.[2];
  const isIt =
    stated === undefined
      ? numbers.includes(expected) ||
        (all.length === 0 && nameKey(opening).includes(nameKey(title)))
      : [stated, numbers[0]].includes(expected) || MISPRINTS.get(expected) === stated;
  return isIt ? expected : (stated ?? numbers[0]);
}

/** The first lines as printed. The sections made from them put the title first, and leave out page headers. */
function openingOf(html: string): string {
  let opening = '';
  walkHtml(html.slice(0, 10 * OPENING_LENGTH), {
    open: () => undefined,
    close: () => undefined,
    text(text) {
      if (opening.length < OPENING_LENGTH) opening += text;
    },
  });
  return opening.slice(0, OPENING_LENGTH);
}

/** Reads the page by what made it: xml2rfc since RFC 8650, and before that a tool that puts each printed page in a `pre`. */
function readPage(html: string, expected: string, source: PagedSource): RfcPage {
  if (/^xml2rfc \d/.test(generatorOf(html) ?? '')) {
    const { complete, pageTitle, sections } = readHtml([{ html, url: source.url }], xml2rfc);
    return { isWhole: complete, number: /^RFC (\d+)\b/.exec(pageTitle ?? '')?.[1], sections };
  }
  const { sections } = readPagedHtml(html, source);
  return {
    // RFC 28 closes a heading after it.
    isWhole: /<\/pre>\s*(?:<\/span>)?$/i.test(html.trimEnd().slice(-20)),
    number: printedNumber(openingOf(html), { expected, title: source.title }),
    sections,
  };
}

async function read({ entry, have }: ReadRequest, io: SourceIo): Promise<ReadResult> {
  const { id, published, textUrl: url, title } = entry;
  // The early ones that exist only as scans.
  if (url === undefined) return { state: 'unreadable', why: 'no_text' };
  if (published === undefined) throw new Error(`${id} has no date in the catalog.`);
  const answer = await io.http.bytes({ url, have, expect: [404] }, io);
  if (answer.state === 'unchanged') return { state: 'unchanged' };
  if (answer.state === 'status') return { state: 'unreadable', why: 'broken_link' };

  const html = decodeHtml(answer.body, answer.contentType);
  // RFC 570 has this line in place of a text.
  if (/^<pre>This RFC is available in \.PS/.test(html)) {
    return { state: 'unreadable', why: 'no_text' };
  }
  const expected = id.slice('RFC'.length);
  const { isWhole, number, sections } = readPage(html, expected, { title, url });
  if (number === undefined || Number(number) !== Number(expected)) {
    throw serviceUnavailable(
      number === undefined
        ? `The page for ${id} is not that RFC.`
        : `The page for ${id} holds RFC ${number}.`,
      { reason: 'source_unavailable', url },
    );
  }
  if (!isWhole) {
    throw serviceUnavailable(`The page of ${id} was cut off.`, {
      reason: 'source_unavailable',
      url,
    });
  }
  return {
    state: 'read',
    document: {
      entryId: id,
      version: published,
      isLatest: true,
      partial: false,
      sections,
      stamp: answer.stamp,
      ...documentNotices(sections),
    },
  };
}

/**
 * RFCs, each of which has one version whose text never changes.
 *
 * `ParsedDocument.version` is the date in the index, which is less precise while the XML index stands in for the JSON one. It says nothing about whether a stored copy is current.
 */
export const ietfRfcAdapter: SourceAdapter = {
  parserVersion: 1,
  lists: [
    { id: 'ietf-rfc', bodies: ['ietf'], ids: /^(?:RFC|BCP|STD|FYI)\d+$/i, refreshHours: 24 },
    {
      id: 'ietf-errata',
      bodies: ['ietf'],
      gives: ['errata'],
      needs: ['ietf-rfc'],
      refreshHours: 24,
    },
    {
      id: 'ietf-never-issued',
      bodies: ['ietf'],
      gives: ['never_issued'],
      ids: /^RFC\d+$/i,
      isNamed: false,
      refreshHours: 168,
    },
  ],
  loadList(id, have, io) {
    switch (id) {
      case 'ietf-rfc':
        return loadRfcIndex(have, io);
      case 'ietf-errata':
        return loadErrata(have, io);
      case 'ietf-never-issued':
        return loadNeverIssued(have, io);
      default:
        return Promise.reject(new Error(`The RFC source has no list "${id}".`));
    }
  },
  read,
};

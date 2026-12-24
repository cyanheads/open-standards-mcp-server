/**
 * @fileoverview The words of a PDF's pages and of the document read from them, to show that nothing was lost or added, and short forms of sections and blocks to compare with a printed page. The words come from PDF.js's plain text, without tags, positions, or fonts.
 * @module tests/helpers/pdf-pages
 */

import { getDocumentProxy } from 'unpdf';
import type { Block, ParsedSection } from '../../src/domain/model.js';
import { readPdf } from '../../src/services/sources/shared/pdf-reader.js';
import { fixtureBytes } from './fixtures.js';

/** Address of every file that `readPages()` reads. */
export const PDF_URL = 'https://nvlpubs.nist.gov/file.pdf';

/** The sections of an excerpt in `tests/fixtures/`. */
export async function readPages(path: string): Promise<ParsedSection[]> {
  const reading = await readPdf({
    bytes: fixtureBytes(path),
    signal: new AbortController().signal,
    url: PDF_URL,
  });
  if (reading.state !== 'read') throw new Error(`${path} is unreadable: ${reading.why}`);
  return reading.sections;
}

/** The text of each page as PDF.js gives it, line by line in the order of drawing. */
export async function plainPages(path: string): Promise<string[]> {
  const document = await getDocumentProxy(fixtureBytes(path), { verbosity: 0 });
  const pages: string[] = [];
  for (let number = 1; number <= document.numPages; number++) {
    const { items } = await (await document.getPage(number)).getTextContent();
    pages.push(
      items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : '')).join(''),
    );
  }
  await document.loadingTask.destroy();
  return pages;
}

const wordsIn = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? [];

/** The words of a document: the number, the heading, and the blocks of each section. The heading of `front` is the reader's own. */
const documentWords = (sections: readonly ParsedSection[]) =>
  sections.flatMap(({ blocks, heading, id, number = '' }) =>
    wordsIn(
      [
        ...(id === 'front' ? [] : [number, heading]),
        ...blocks.flatMap(({ marker = '', text }) => [marker, text]),
      ].join('\n'),
    ),
  );

/** What is left of `words` when each of `others` has taken out one like it, sorted. */
function without(words: readonly string[], others: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const word of others) counts.set(word, (counts.get(word) ?? 0) + 1);
  return words
    .filter((word) => {
      const count = counts.get(word) ?? 0;
      counts.set(word, count - 1);
      return count <= 0;
    })
    .sort();
}

/**
 * The words that are on the pages of an excerpt and not in its document, and the other way round.
 *
 * @param furniture The running heads and feet, which the document leaves out on purpose: patterns with the flag `g`, tried on every page.
 * @throws Error when one of them matches nothing, so that the list says no more than is true.
 */
export async function wordChanges(
  path: string,
  sections: readonly ParsedSection[],
  furniture: readonly RegExp[],
): Promise<{ added: string[]; lost: string[] }> {
  let text = (await plainPages(path)).join('\n');
  for (const pattern of furniture) {
    const rest = text.replace(pattern, ' ');
    if (rest === text) throw new Error(`Nothing on the pages matches ${pattern}`);
    text = rest;
  }
  const printed = wordsIn(text);
  const read = documentWords(sections);
  return { added: without(read, printed), lost: without(printed, read) };
}

/** A text of more than twelve words by its first six and its last four, so that it can be written down from the page. */
export function brief(text: string): string {
  const words = text.split(' ');
  return words.length <= 12 ? text : [...words.slice(0, 6), '…', ...words.slice(-4)].join(' ');
}

const NAMES: Partial<Record<Block['kind'], string>> = { list_item: 'item', paragraph: 'text' };

/**
 * A block in one line: `p3 item 2 [(a)] The first words … and the last`. The number after the kind is the depth, and for a table that of its header rows.
 */
export const blockLine = ({ depth, headerRows, kind, marker, page, text }: Block): string =>
  [
    `p${page}`,
    NAMES[kind] ?? kind,
    ...(depth === undefined ? [] : [depth]),
    ...(headerRows === undefined ? [] : [headerRows]),
    ...(marker === undefined ? [] : [`[${marker}]`]),
    brief(text),
  ].join(' ');

/** The lines of a section's blocks. */
export const blockLines = ({ blocks }: ParsedSection): string[] => blocks.map(blockLine);

/**
 * A section in one line: `## A.2.1 Key Pair Generation (A.2.1 in A.2, body) p3`. The signs before the number are its level, and the brackets hold its id, its parent, and its role.
 */
export const headLine = (section: ParsedSection): string => {
  const { heading, id, informative, level, number, parent, role, url } = section;
  const place = parent === undefined ? id : `${id} in ${parent}`;
  const about = `(${place}, ${role}${informative ? ', informative' : ''})`;
  const words = number === undefined ? [heading] : [number, heading];
  return ['#'.repeat(level), ...words, about, url.replace(`${PDF_URL}#page=`, 'p')].join(' ');
};

/** The section with an id. */
export function sectionAt(sections: readonly ParsedSection[], id: string): ParsedSection {
  const section = sections.find((each) => each.id === id);
  if (!section) throw new Error(`No section has the id "${id}".`);
  return section;
}

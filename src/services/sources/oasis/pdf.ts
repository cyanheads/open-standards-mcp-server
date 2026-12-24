/**
 * @fileoverview The standards that OASIS has only as PDF: what its files have in common, and the text of one.
 * @module src/services/sources/oasis/pdf
 */

import type { Block, ParsedSection, SourceStamp } from '../../../domain/model.js';
import { TERMINOLOGY } from '../../../domain/statements.js';
import type { PageRow, PageRows } from '../shared/pdf/page-rows.js';
import type { PdfLayout } from '../shared/pdf/untagged-page.js';
import { MOST_BYTES, readPdf } from '../shared/pdf-reader.js';
import type { ReadResult, SourceIo } from '../source-adapter.js';
import { definitionOf, tabledDefinitions } from './html.js';

/** Two numbers that end this close to each other, in points, stand in one column. */
const SAME_COLUMN = 2;
/** The numbers count the lines of a document when they stand beside at least this part of its rows. */
const LEAST_NUMBERED = 0.3;
/** The number of a program's line is smaller than this part of its text. */
const SMALL_NUMBER = 0.7;
/** The title page can have a count of its own. */
const MOST_COUNTS = 2;
/** Lines that can be missing between two numbers. */
const MOST_MISSING = 3;

/** The first text of a row, when it is a number and nothing else. */
function numberOf({ runs }: PageRow) {
  const at = runs.findIndex(({ text }) => /\S/.test(text));
  const run = runs[at];
  if (run === undefined || !/^\s*\d{1,4}\s*$/.test(run.text)) return;
  const printed = run.text.trimEnd().length / run.text.length;
  return {
    end: run.start + run.width * printed,
    number: Number(run.text),
    own: runs.slice(at + 1),
    size: run.size,
  };
}

/** Where the column of line numbers ends, in points from the left. Undefined when the document has none. */
function numberColumn(pages: readonly PageRows[]): number | undefined {
  const rows = pages.flatMap((page) => page.rows);
  const ends = new Map<number, number>();
  for (const row of rows) {
    const end = numberOf(row)?.end;
    if (end !== undefined) ends.set(Math.round(end), (ends.get(Math.round(end)) ?? 0) + 1);
  }
  const [column, count] = [...ends].reduce(
    (most, each) => (each[1] > most[1] ? each : most),
    [0, 0],
  );
  return count > rows.length * LEAST_NUMBERED ? column : undefined;
}

/** Reads a small number that stands before a program's line. Beside a blank line it is the whole row, and beside one of a letter or two most of it, so that its size and place have to be known from the others. */
function programNumbers(pages: readonly PageRows[]) {
  const placeOf = ({ end, size }: { end: number; size: number }) =>
    `${Math.round(size * 2)} ${Math.round(end)}`;
  const places = new Set<string>();
  for (const row of pages.flatMap(({ rows }) => rows)) {
    const found = numberOf(row);
    if (found && found.size < row.size * SMALL_NUMBER) places.add(placeOf(found));
  }
  return (row: PageRow) => {
    const found = numberOf(row);
    return found && places.has(placeOf(found)) ? found : undefined;
  };
}

/** OASIS's template numbers the lines in the left margin, most often through the whole document. A drawing and a table have no numbers. */
export const OASIS_LAYOUT: PdfLayout = {
  hasPlainPrograms: true,
  hasRuledTables: true,
  hasTightParagraphs: true,
  ignoresTags: true,
  omitsUsualParts: true,
  readMargins(pages) {
    const column = numberColumn(pages);
    if (column === undefined) {
      // AMQP numbers the lines of its programs alone, in half the size of their letters.
      const read = programNumbers(pages);
      return (row) => ({ ids: [], runs: read(row)?.own ?? row.runs });
    }
    const inColumn = (row: PageRow) => {
      const found = numberOf(row);
      return found && Math.abs(found.end - column) <= SAME_COLUMN ? found : undefined;
    };
    const firsts = pages.map(({ rows }) => rows.map(inColumn).find(Boolean)?.number);
    // A page without any numbers is no drawing: EDXL-DE has its contents list on one.
    const plain = new Set(pages.flatMap(({ rows }, i) => (firsts[i] === undefined ? rows : [])));
    // Numbers that begin again on every page are no addresses.
    const isCounted = firsts.filter((number) => number === 1).length <= MOST_COUNTS;
    let last = 0;
    return (row) => {
      if (plain.has(row)) return { ids: [], runs: row.runs };
      const found = inColumn(row);
      if (found === undefined) return;
      const { number, own } = found;
      if (!isCounted || number <= last || number > last + 1 + MOST_MISSING) {
        return { ids: [], isText: true, runs: own };
      }
      last = number;
      return { ids: [`line-${number}`], isText: true, runs: own };
    };
  },
};

/** Whether an address is that of a PDF. */
export const isPdf = (url: string): boolean => /\.pdf$/i.test(url);

/** Whether most of the characters are letters. The fonts of a file can lack the table that says which letter a shape is, as in the SAML Token Profile 1.0: `08 26>   % $ 6`. */
function hasWords(sections: readonly ParsedSection[]): boolean {
  let [letters, all] = [0, 0];
  for (const { text } of sections.flatMap(({ blocks }) => blocks)) {
    letters += text.match(/\p{L}/gu)?.length ?? 0;
    all += text.match(/\S/gu)?.length ?? 0;
  }
  return letters > all / 2;
}

/** `Claim – A claim is a declaration made by an entity`. */
const TERM_AND_TEXT = /^(\S.{0,68}?\S)\s+[–—-]\s+(?=\S)/;
/** `Reliable Messaging (RM):`, above the paragraph that describes it. */
const TERM_ALONE = /^\S.{0,68}[^.,;?!]$/;
/** Terms set in one way show that a section defines them. */
const FEWEST_TERMS = 3;

/** The terms of one section, each with its description. */
function definitionsIn(blocks: readonly Block[]): Block[] {
  const termAt = (at: number, pattern: RegExp) => {
    const { kind, text = '' } = blocks[at] ?? {};
    return kind === 'paragraph' ? pattern.exec(text) : null;
  };
  const isAbove = (at: number) =>
    termAt(at, TERM_ALONE) !== null && blocks[at + 1]?.kind === 'paragraph';
  const beside = blocks.filter((_, at) => termAt(at, TERM_AND_TEXT)).length >= FEWEST_TERMS;
  const above = blocks.filter(({ text }, at) => isAbove(at) && text.endsWith(':')).length;
  const found: Block[] = [];
  for (let at = 0; at < blocks.length; at++) {
    const [block, next] = [blocks[at], blocks[at + 1]];
    if (block === undefined) break;
    const [opening, term] = (beside && termAt(at, TERM_AND_TEXT)) || [];
    if (opening !== undefined && term !== undefined) {
      found.push({ ...block, ...definitionOf(term, block.text.slice(opening.length)) });
    } else if (above >= FEWEST_TERMS && isAbove(at) && next !== undefined) {
      const ids = [...(block.ids ?? []), ...(next.ids ?? [])];
      const own = definitionOf(block.text.replace(/\s*:$/, ''), next.text);
      found.push({ ...block, ...own, ...(ids.length > 0 && { ids }) });
      at++;
    } else found.push(block);
  }
  return found;
}

/** Gives the title page the role `front` when its lines are set as headings: what stands before the last contents list above the first numbered section. */
function withFront(sections: readonly ParsedSection[]): ParsedSection[] {
  const first = sections.findIndex(({ number, role }) => number !== undefined && role === 'body');
  const contents = sections
    .slice(0, Math.max(first, 0))
    .findLastIndex(({ role }) => role === 'toc');
  return sections.map((section, i) =>
    i < contents && section.role === 'body' ? { ...section, role: 'front' } : section,
  );
}

/** Makes definitions of the terms under a terminology heading, and of the rows of a table of terms. */
function withDefinitions(sections: readonly ParsedSection[]): ParsedSection[] {
  const glossaries = new Set<string>();
  return sections.map((section) => {
    const { blocks, heading, id, parent, role } = section;
    if (role !== 'body') return section;
    if (TERMINOLOGY.test(heading) || (parent !== undefined && glossaries.has(parent))) {
      glossaries.add(id);
    }
    const own = glossaries.has(id) ? definitionsIn(blocks) : blocks;
    return { ...section, blocks: own.flatMap((block) => tabledDefinitions(block, false)) };
  });
}

/** The text of a file, as the page of another document gives it. */
export interface OasisPdf {
  sections: ParsedSection[];
  stamp: SourceStamp;
  state: 'text';
  /** The lines that the title page begins with. */
  title: string;
  /** After redirects. */
  url: string;
}

/**
 * Reads the PDF of a document. Whether it is the one that was asked for is left to the caller.
 *
 * @throws McpError with `data.reason: 'source_unavailable'` when the file can't be had or is damaged.
 */
export async function readOasisPdf(
  { have, url }: { have: SourceStamp | undefined; url: string },
  io: SourceIo,
): Promise<OasisPdf | Extract<ReadResult, { state: 'unchanged' | 'unreadable' }>> {
  const answer = await io.http.bytes(
    { url, have, download: true, expect: [404], maxBytes: MOST_BYTES },
    io,
  );
  if (answer.state === 'unchanged') return { state: 'unchanged' };
  if (answer.state === 'status') return { state: 'unreadable', why: 'broken_link' };
  if (answer.state === 'too_large') return { state: 'unreadable', why: 'too_large' };
  const reading = await readPdf({
    bytes: answer.body,
    layout: OASIS_LAYOUT,
    signal: io.signal,
    url,
  });
  if (reading.state === 'unreadable') return reading;
  if (!hasWords(reading.sections)) return { state: 'unreadable', why: 'no_text' };
  const title = reading.sections
    .slice(0, 3)
    .flatMap(({ blocks, heading, role }) => [
      ...(role === 'front' ? [] : [heading]),
      ...blocks.map(({ text }) => text),
    ])
    .slice(0, 4)
    .join(' ');
  const sections = withDefinitions(withFront(reading.sections));
  return { state: 'text', sections, stamp: answer.stamp, title, url: answer.url };
}

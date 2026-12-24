/**
 * @fileoverview Reads the PDF of a NIST publication: turns its definition tables into definitions, and sets its chapters around the controls that NIST keeps as data.
 * @module src/services/sources/nist/pdf
 */

import type { Block, ParsedSection, SourceStamp } from '../../../domain/model.js';
import { nameKey } from '../../../domain/text.js';
import { MOST_BYTES, readPdf } from '../shared/pdf-reader.js';
import type { ReadResult, SourceIo } from '../source-adapter.js';

const DEFINES = /\b(?:glossary|definitions|terms|acronyms|abbreviations|symbols)\b/i;
/** `Term` and `Definition` above the columns. Some files mark a first row as a header when it is a definition. */
const COLUMN_NAME =
  /^(?:terms?|acronyms?|abbreviations?|symbols?|definitions?|meanings?|descriptions?|expansions?)$/i;

/** The rows of a table that has text in two columns throughout, whatever others are empty from top to bottom. Undefined for any other. */
function pairsIn({ kind, text }: Block): [term: string, meaning: string][] | undefined {
  if (kind !== 'table') return undefined;
  const pairs: [string, string][] = [];
  const rows = text.split('\n').map((row) => row.split('\t'));
  const used = new Set(
    rows.flatMap((cells) => cells.flatMap((cell, i) => (cell.trim() ? [i] : []))),
  );
  const isTwoWide = rows.every((cells) => cells.length === 2);
  for (const row of rows) {
    const [term, meaning, ...more] = isTwoWide ? row : row.filter((_, i) => used.has(i));
    if (term === undefined || meaning === undefined || more.length > 0) return undefined;
    pairs.push([term.trim(), meaning.trim()]);
  }
  const [first = []] = pairs;
  return first.every((cell) => COLUMN_NAME.test(cell)) ? pairs.slice(1) : pairs;
}

/** `[OMB A-130]` after a term. The brackets of a symbol, as in `x [i]`, hold less. */
const CITATION = /^ \[[^[\]]{4,}\][,;]?$/;

/** The definition in one row. The documents it was taken from stand under the term, `adequate security [OMB A-130]`, and are no part of it. */
function definitionOf(cell: string, meaning: string): Pick<Block, 'terms' | 'text'> {
  // A first row without a term goes on with something the reader placed elsewhere.
  if (cell === '') return { text: meaning };
  let end = cell.length;
  for (let at = cell.lastIndexOf(' ['); at > 0; at = cell.lastIndexOf(' [', at - 1)) {
    if (!CITATION.test(cell.slice(at, end))) break;
    end = at;
  }
  const term = cell.slice(0, end);
  return { terms: [term], text: `${term}\n${`${cell.slice(end)} ${meaning}`.trim()}`.trim() };
}

/** The blocks of a glossary with a definition for each row of its tables. A row without a term goes on with the one above it, which can be in the table of the page before. */
function withDefinitions(blocks: readonly Block[]): Block[] {
  const made: Block[] = [];
  let open: Block | undefined;
  for (const block of blocks) {
    const pairs = pairsIn(block);
    if (!pairs) {
      made.push(block);
      // A footnote can stand between the two halves of a table.
      if (block.kind !== 'note') open = undefined;
      continue;
    }
    for (const [term, meaning] of pairs) {
      if (term === '' && open) {
        const isWhole = '.;:'.includes(open.text.at(-1) ?? '');
        if (meaning !== '') open.text += `${isWhole ? '\n' : ' '}${meaning}`;
        continue;
      }
      open = {
        kind: 'definition',
        ...definitionOf(term, meaning),
        ...(block.page !== undefined && { page: block.page }),
      };
      made.push(open);
    }
  }
  return made;
}

/** A publication's text, or why there is none. */
export type PublicationText =
  | { state: 'read'; sections: ParsedSection[]; stamp: SourceStamp }
  | Extract<ReadResult, { state: 'unchanged' | 'unreadable' }>;

/**
 * Reads a publication's PDF into sections.
 *
 * @throws McpError with `data.reason: 'source_unavailable'` when the file can't be had or is damaged.
 */
export async function readPublicationText(
  url: string,
  have: SourceStamp | undefined,
  io: SourceIo,
): Promise<PublicationText> {
  const answer = await io.http.bytes(
    { url, have, download: true, expect: [404], maxBytes: MOST_BYTES },
    io,
  );
  switch (answer.state) {
    case 'unchanged':
      return { state: 'unchanged' };
    case 'status':
      return { state: 'unreadable', why: 'broken_link' };
    case 'too_large':
      return { state: 'unreadable', why: 'too_large' };
    case 'ok': {
      const reading = await readPdf({ bytes: answer.body, signal: io.signal, url });
      if (reading.state === 'unreadable') return reading;
      const sections = reading.sections.map((section) =>
        DEFINES.test(section.heading)
          ? { ...section, blocks: withDefinitions(section.blocks) }
          : section,
      );
      return { state: 'read', sections, stamp: answer.stamp };
    }
    default:
      return answer satisfies never;
  }
}

/** `ac-1` for the heading `AC-1 POLICY AND PROCEDURES`, and for one whose number the reader found. */
const leadOf = ({ heading, number }: ParsedSection) =>
  (number ?? heading.split(' ', 1)[0] ?? '').toLowerCase();

/** The number of a control whose text follows: `GV.OC-01: The organizational mission …`, or `Organizational Context (GV.OC): …`. */
const STATED = /^(?:[^\t\n:()]*\()?([A-Z]{2}(?:[.-][\dA-Z]+)*)\)?:/;

/**
 * The chapters and appendices of a publication, with its controls where the PDF has them. What the PDF says of the controls themselves is left out: `controls` has the same text by item.
 *
 * @param controls Every family and control, from NIST's data, in order. A family also gets the number of its section in the PDF, as 3.1 is for "Access Control".
 */
export function aroundControls(
  chapters: readonly ParsedSection[],
  controls: readonly ParsedSection[],
): ParsedSection[] {
  const numbers = new Set(controls.flatMap(({ number }) => number?.toLowerCase() ?? []));
  const families = new Map(
    controls.filter(({ level }) => level === 1).map(({ heading, id }) => [nameKey(heading), id]),
  );
  const familyNumbers = new Map<string, string>();
  const isStated = (cell: string) => numbers.has(STATED.exec(cell)?.[1]?.toLowerCase() ?? '');
  const repeatsControls = ({ text }: Block) =>
    text.split('\n').some((row) => row.split('\t').some(isStated));

  const left = new Set<string>();
  const kept: ParsedSection[] = [];
  let place: number | undefined;
  for (const section of chapters) {
    const { heading, id, level, number, parent, role } = section;
    // Rev. 4 of SP 800-53 has "FAMILY: ACCESS CONTROL".
    const name = nameKey(heading.replace(/^family: /i, ''));
    const family = level > 1 ? families.get(name) : undefined;
    const isUnderOne = parent !== undefined && left.has(parent);
    if (role !== 'toc' && (isUnderOne || family || numbers.has(leadOf(section)))) {
      left.add(id);
      place ??= kept.length;
      if (family && number !== undefined) familyNumbers.set(family, number);
      continue;
    }
    // SP 800-218 and the CSF state theirs in a table and in a list, under a heading that has more.
    const blocks = section.blocks.filter((block) => role !== 'body' || !repeatsControls(block));
    kept.push({ ...section, blocks });
    if (blocks.length < section.blocks.length) place ??= kept.length;
  }
  const placed = controls.map((control) => {
    const number = familyNumbers.get(control.id);
    return number === undefined
      ? control
      : { ...control, ids: [...new Set([...(control.ids ?? []), number])] };
  });
  return kept.toSpliced(place ?? kept.length, 0, ...placed);
}

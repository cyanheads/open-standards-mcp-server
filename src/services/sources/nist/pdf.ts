/**
 * @fileoverview Reads the PDF of a NIST publication: turns its definition tables into definitions, and sets its chapters around the controls that NIST keeps as data.
 * @module src/services/sources/nist/pdf
 */

import type { Block, ParsedSection, SourceStamp } from '../../../domain/model.js';
import { nameKey } from '../../../domain/text.js';
import type { TextBlock } from '../shared/pdf/page-block.js';
import { MOST_BYTES, readPdf } from '../shared/pdf-reader.js';
import type { ReadResult, SourceIo } from '../source-adapter.js';

const DEFINES = /\b(?:glossary|terminology|definitions|terms|acronyms|abbreviations|symbols)\b/i;
/** `Term` and `Definition` above the columns. Some files mark a first row as a header when it is a definition. */
const COLUMN_NAME =
  /^(?:terms?|acronyms?|abbreviations?|symbols?|definitions?|meanings?|descriptions?|expansions?)$/i;
/** Opens a FIPS announcement, whether in `front`, in `Keywords`, or in its own section. */
const ANNOUNCING = /^Announcing the\b/i;
/** Family sections of SP 800-171 Rev. 1/2 and SP 800-172 (2021). */
const REQUIREMENT_FAMILY = /^3\.(?:[1-9]|1[0-4])$/;
const REQUIREMENT_CATEGORY = /^(?:Basic|Derived|Enhanced) Security Requirements$/i;
const REQUIREMENT_TAIL =
  /^(?:Mapping .+ requirements to controls|NARA, SECURITY REQUIREMENTS, AND THE FAR CLAUSE)$/i;
const REQUIREMENT_DISCUSSION = /^(?:DISCUSSION|PROTECTION STRATEGY|ADVERSARY EFFECTS)$/i;

/** The rows of a table that has text in two columns throughout, whatever others are empty from top to bottom. Undefined for any other. */
function pairsIn({ kind, text, page }: Block, rowPages?: number[]) {
  if (kind !== 'table') return;
  const pairs = [];
  const rows = text.split('\n').map((row) => row.split('\t'));
  const used = new Set(
    rows.flatMap((cells) => cells.flatMap((cell, i) => (cell.trim() ? [i] : []))),
  );
  const isTwoWide = rows.every((cells) => cells.length === 2);
  for (const [i, row] of rows.entries()) {
    const [term, meaning, ...more] = isTwoWide ? row : row.filter((_, i) => used.has(i));
    if (term === undefined || meaning === undefined || more.length > 0) return;
    pairs.push({ term: term.trim(), meaning: meaning.trim(), page: rowPages?.[i] ?? page });
  }
  const [first] = pairs;
  return first && COLUMN_NAME.test(first.term) && COLUMN_NAME.test(first.meaning)
    ? pairs.slice(1)
    : pairs;
}

/** `[OMB A-130]` after a term. The brackets of a symbol, as in `x [i]`, hold less. */
const CITATION = /^ \[[^[\]]{4,}\][,;]?$/;

/** The definition in one row. The documents it was taken from stand under the term, `adequate security [OMB A-130]`, and are no part of it. */
function definitionOf(
  cell: string,
  meaning: string,
  citation = CITATION,
): Pick<Block, 'terms' | 'text'> {
  // A first row without a term goes on with something the reader placed elsewhere.
  if (cell === '') return { text: meaning };
  let end = cell.length;
  for (let at = cell.lastIndexOf(' ['); at > 0; at = cell.lastIndexOf(' [', at - 1)) {
    if (!citation.test(cell.slice(at, end))) break;
    end = at;
  }
  const term = cell.slice(0, end);
  return { terms: [term], text: `${term}\n${`${cell.slice(end)} ${meaning}`.trim()}`.trim() };
}

const PAIRED = /^(?:glossary|terms and definitions|definitions|terminology)\b/i;

/** Some pages of SP 800-171r3 put all the text in one tag. A full blank line before a label and normal leading after it separate the pairs. Split before joining across pages. */
const splitGlossary = (heading: string, block: TextBlock): TextBlock[] => {
  const { lines } = block;
  if (lines.length < 3 || !PAIRED.test(heading)) return [block];
  const parts = [];
  let start = 0;
  for (let i = 1; i + 1 < lines.length; i++) {
    const above = lines[i - 1];
    const label = lines[i];
    const below = lines[i + 1];
    if (!above || !label || !below) continue;
    const gap = above.baseline - label.baseline;
    const leading = label.baseline - below.baseline;
    if (
      gap < 2 * label.size ||
      leading <= 0 ||
      leading > 1.6 * label.size ||
      Math.abs(label.start - below.start) > 3 ||
      !/[.\]]$/.test(above.text) ||
      !/^[\p{L}\p{N}][\p{L}\p{N} ()-]*$/u.test(label.text)
    )
      continue;
    parts.push({ ...block, lines: lines.slice(start, i) }, { ...block, lines: [label] });
    start = i + 1;
  }
  return start ? [...parts, { ...block, lines: lines.slice(start) }] : [block];
};

/** Separately tagged terms and meanings. Run-in prose, source fragments and introductory captions aren't terms. */
function paragraphTerm(
  previous: Block | undefined,
  label: Block,
  next: Block | undefined,
): Block | undefined {
  if (label.kind !== 'paragraph' || !next) return;
  // An unpunctuated value can finish a scale such as AAL1 to AAL3 immediately before run-in prose.
  if (previous?.kind === 'paragraph' && /^[\p{L}\p{N} -]+$/u.test(previous.text)) return;
  const listed = next.kind === 'list_item';
  if (
    !listed &&
    (next.kind !== 'paragraph' || !/[.:–—]/.test(next.text) || /^[.[]/.test(next.text))
  )
    return;
  // Glossary paragraphs also use short reference numbers. In symbol tables these can be indices.
  const pair = definitionOf(label.text, listed ? '' : next.text, /^ \[(?:\d+|[^[\]]{4,})\][,;]?$/);
  const term = pair.terms?.[0];
  if (
    !term ||
    !/^[\p{L}\p{N}(]/u.test(term) ||
    /[.:;!?[\]–—]/.test(term) ||
    /(?:\bterms and definitions$|^note\s*\d*$|^\([ivxlcdm]+\) )/i.test(term)
  )
    return;
  return { ...label, kind: 'definition', ...pair };
}

/** The blocks of a glossary with a definition for each row of its tables. A row without a term goes on with the one above it, which can be in the table of the page before. */
function withDefinitions(
  { blocks, heading }: ParsedSection,
  rowPages: ReadonlyMap<Block, number[]>,
): Block[] {
  const made: Block[] = [];
  const paired = PAIRED.test(heading);
  let open: Block | undefined;
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (!block) continue;
    const next = blocks[i + 1];
    const term = paired && paragraphTerm(made.at(-1), block, next);
    if (term) {
      made.push(term);
      if (next?.kind === 'paragraph') i++;
      open = undefined;
      continue;
    }
    const pairs = pairsIn(block, rowPages.get(block));
    if (!pairs) {
      made.push(block);
      // A footnote can stand between the two halves of a table.
      if (block.kind !== 'note') open = undefined;
      continue;
    }
    for (const { term, meaning, page } of pairs) {
      if (term === '' && open) {
        const isWhole = '.;:'.includes(open.text.at(-1) ?? '');
        if (meaning !== '') open.text += `${isWhole ? '\n' : ' '}${meaning}`;
        continue;
      }
      open = {
        kind: 'definition',
        ...definitionOf(term, meaning),
        ...(page !== undefined && { page }),
      };
      made.push(open);
    }
  }
  return made;
}

/**
 * Gives the announcement at the front of a FIPS the role `body`, so that it is searched and its requirements are listed.
 *
 * When it stands inside `front` or `Keywords`, the text from `"Announcing the …"` onward becomes its own `announcement` section, leaving the title page and keywords with role `front`. When it already has sections of its own (FIPS 140-3, 198-1, 201-3), those keep their ids and take role `body`.
 */
export function withFipsAnnouncement(
  sections: readonly ParsedSection[],
  url: string,
): ParsedSection[] {
  const firstMain = sections.findIndex(({ role }) => role === 'toc' || role === 'body');
  const limit = firstMain === -1 ? sections.length : firstMain;
  let foundSection = -1;
  let foundBlock = -1;
  for (let i = 0; i < limit; i++) {
    const section = sections[i];
    if (section?.role !== 'front') continue;
    const at = section.blocks.findIndex(({ text }) => ANNOUNCING.test(text));
    if (at !== -1) {
      foundSection = i;
      foundBlock = at;
      break;
    }
  }
  if (foundSection === -1) return [...sections];
  const host = sections[foundSection];
  if (!host) return [...sections];

  const isSplitHost = host.id === 'front' || /^keywords\b/i.test(host.heading);
  if (isSplitHost) {
    const kept = host.blocks.slice(0, foundBlock);
    const announced = host.blocks.slice(foundBlock);
    const page = announced[0]?.page ?? 1;
    const usedIds = new Set(sections.map(({ id }) => id));
    let id = 'announcement';
    for (let n = 2; usedIds.has(id); n++) id = `announcement~${n}`;
    const announcement: ParsedSection = {
      id,
      heading: 'Announcement',
      level: 1,
      role: 'body',
      informative: false,
      url: `${url}#page=${page}`,
      blocks: announced,
    };
    const next = [...sections];
    if (kept.length > 0) {
      next.splice(foundSection, 1, { ...host, blocks: kept }, announcement);
    } else {
      next.splice(foundSection, 1, announcement);
    }
    return next;
  }

  return sections.map((section, i) => {
    if (i === foundSection) return { ...section, role: 'body' };
    if (i > foundSection && i < limit && section.role === 'front' && section.number !== undefined) {
      return { ...section, role: 'body' };
    }
    return section;
  });
}

/**
 * Splits the security requirement paragraphs of SP 800-171 Rev. 1 & 2 (`3.x.y`) and SP 800-172 of 2021 (`3.x.ye`) into addressable sections under their family section (`3.1`–`3.14`), with each requirement's sentence marked as a numbered requirement.
 *
 * The labels `Basic Security Requirements`, `Derived Security Requirements`, `Enhanced Security Requirements`, and Rev. 1's trailing mapping labels stay in the family section and end the requirement before them.
 */
export function withSecurityRequirements(
  sections: readonly ParsedSection[],
  url: string,
): ParsedSection[] {
  const out: ParsedSection[] = [];
  for (const section of sections) {
    const family = section.number;
    if (
      section.role !== 'body' ||
      family === undefined ||
      !REQUIREMENT_FAMILY.test(family) ||
      !section.blocks.some(({ text }) => REQUIREMENT_CATEGORY.test(text))
    ) {
      out.push(section);
      continue;
    }
    const pattern = new RegExp(`^(${RegExp.escape(family)}\\.\\d{1,2}e?)\\s+\\S`);
    const familyBlocks: Block[] = [];
    const reqSections: ParsedSection[] = [];
    let current: { informative: boolean; section: ParsedSection } | undefined;
    let inTail = false;

    for (const block of section.blocks) {
      if (inTail || REQUIREMENT_TAIL.test(block.text)) {
        inTail = true;
        current = undefined;
        familyBlocks.push(block);
        continue;
      }
      if (REQUIREMENT_CATEGORY.test(block.text)) {
        current = undefined;
        familyBlocks.push(block);
        continue;
      }
      const match = block.kind === 'paragraph' ? pattern.exec(block.text) : null;
      const reqId = match?.[1];
      if (reqId !== undefined) {
        const statement: Block = {
          ...block,
          ids: [...new Set([...(block.ids ?? []), reqId])],
          requirements: [{ id: reqId, text: block.text }],
        };
        const created: ParsedSection = {
          id: reqId,
          number: reqId,
          heading: '',
          level: section.level + 1,
          parent: section.id,
          role: 'body',
          informative: false,
          url: `${url}#page=${block.page ?? 1}`,
          blocks: [statement],
        };
        reqSections.push(created);
        current = { section: created, informative: false };
        continue;
      }
      if (!current) {
        familyBlocks.push(block);
        continue;
      }
      if (REQUIREMENT_DISCUSSION.test(block.text)) current.informative = true;
      current.section.blocks.push(
        current.informative && block.informative !== true ? { ...block, informative: true } : block,
      );
    }

    if (reqSections.length === 0) {
      out.push(section);
    } else {
      out.push({ ...section, blocks: familyBlocks }, ...reqSections);
    }
  }
  return out;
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
      const rowPages = new Map<Block, number[]>();
      const reading = await readPdf({
        bytes: answer.body,
        rowPages,
        signal: io.signal,
        splitParagraph: splitGlossary,
        url,
      });
      if (reading.state === 'unreadable') return reading;
      const withGlossaries = reading.sections.map((section) =>
        DEFINES.test(section.heading)
          ? { ...section, blocks: withDefinitions(section, rowPages) }
          : section,
      );
      const sections = withSecurityRequirements(withFipsAnnouncement(withGlossaries, url), url);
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

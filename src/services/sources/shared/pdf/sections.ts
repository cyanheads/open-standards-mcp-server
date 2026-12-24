/**
 * @fileoverview Makes the sections of a document from the blocks of its pages and the places where its headings stand.
 * @module src/services/sources/shared/pdf/sections
 */

import type { Block, ParsedSection } from '../../../../domain/model.js';
import { markedInformative, sectionRole, statedInformative } from '../section-roles.js';
import type { FoundHeading } from './headings.js';
import { hyphenRule } from './hyphens.js';
import { joinBlocks, LineEnds } from './join-blocks.js';
import { placeItems } from './lists.js';
import type { PageBlock, TableBlock, TextBlock } from './page-block.js';
import { type NumberedHeading, readHeading } from './section-number.js';
import { type HyphenRule, joinLines, type TextLine } from './text-lines.js';

/** A section before its blocks are text. */
interface Draft extends NumberedHeading {
  blocks: PageBlock[];
  /** The addresses beside its heading. */
  ids?: string[];
  /** It begins before the last line of the contents list. */
  isBeforeContents: boolean;
  level: number;
  page: number;
  /** Set on the two sections that no heading begins. */
  role?: 'front' | 'toc';
}

const plainText = (block: TextBlock, hyphens: HyphenRule) => joinLines(block.lines, hyphens);

/** Cuts the blocks at the headings. The first section holds what stands before them. */
function cutSections(
  blocks: readonly PageBlock[],
  headings: readonly FoundHeading[],
  hyphens: HyphenRule,
): Draft[] {
  const lastContents = blocks.findLastIndex(({ kind }) => kind === 'contents');
  const front: Draft = {
    blocks: blocks.slice(0, headings[0]?.first),
    heading: 'Front matter',
    isBeforeContents: true,
    level: 1,
    page: blocks[0]?.page ?? 1,
    role: 'front',
  };
  /** How many levels deeper than their numbers the last numbered heading was. An outline can put everything a level lower, under the title. */
  let extra = 0;
  const drafts = headings.map(({ end, first, level, page, title }, i): Draft => {
    const printed = blocks
      .slice(first, end)
      .flatMap((block) =>
        block.kind === 'table' ? [] : [block.marker ?? '', plainText(block, hyphens)],
      )
      .join(' ')
      .replace(/\s+/g, ' ');
    const named = readHeading(title ?? printed);
    const ids = blocks.slice(first, end).flatMap((block) => block.ids ?? []);
    const depth = named.number?.split('.').length;
    if (depth !== undefined) extra = Math.max(0, level - depth);
    return {
      ...named,
      ...(ids.length > 0 && { ids }),
      blocks: blocks.slice(end, headings[i + 1]?.first),
      isBeforeContents: first < lastContents,
      level: depth ?? Math.max(1, level - extra),
      page,
    };
  });
  numberLetters(drafts);
  return front.blocks.length > 0 ? [front, ...drafts] : drafts;
}

/** Takes the letter off headings such as "B Examples". It is a number only when the headings count from A on: "A Statistical Test Suite" is a title. */
function numberLetters(drafts: readonly Draft[]): void {
  const lettered: [draft: Draft, letter: string, words: string][] = [];
  for (const draft of drafts) {
    if (draft.number !== undefined) continue;
    const [, letter, words] = /^([A-Z])\.?\s+(?=[\p{Lu}\p{N}])(.+)$/u.exec(draft.heading) ?? [];
    if (letter === undefined || words === undefined) continue;
    if (letter.charCodeAt(0) - 65 === lettered.length) lettered.push([draft, letter, words]);
  }
  if (lettered.length < 2) return;
  for (const [draft, letter, words] of lettered) {
    draft.number = letter;
    draft.heading = words;
    draft.level = 1;
  }
}

/** Whether a block is the heading of a list of contents, figures, or tables. Some files give it the tag of the list's lines. */
const isContentsHeading = (block: PageBlock, hyphens: HyphenRule): block is TextBlock =>
  block.kind !== 'table' &&
  block.lines.length <= 2 &&
  sectionRole(plainText(block, hyphens)) === 'toc';

/** Moves the lines of the contents list, with its headings, into a section of their own. Lists that have a section stay there. */
function separateContents(drafts: Draft[], hyphens: HyphenRule): Draft[] {
  let contents = drafts.find(({ heading }) => sectionRole(heading) === 'toc');
  return drafts.flatMap((draft) => {
    if (sectionRole(draft.heading) === 'toc') return [draft];
    if (!draft.blocks.some(({ kind }) => kind === 'contents')) return [draft];
    const moved: PageBlock[] = [];
    const kept: PageBlock[] = [];
    for (const [i, block] of draft.blocks.entries()) {
      const isHeading =
        isContentsHeading(block, hyphens) && draft.blocks[i + 1]?.kind === 'contents';
      (block.kind === 'contents' || isHeading ? moved : kept).push(block);
    }
    const rest = { ...draft, blocks: kept };
    if (contents !== undefined) {
      contents.blocks.push(...moved);
      return [rest];
    }
    const heading = moved.find((block) => isContentsHeading(block, hyphens));
    contents = {
      blocks: moved.filter((block) => block !== heading),
      heading: heading ? plainText(heading, hyphens) : 'Contents',
      isBeforeContents: true,
      level: 1,
      page: moved[0]?.page ?? draft.page,
      role: 'toc',
      ...(heading?.ids && { ids: heading.ids }),
    };
    return [rest, contents];
  });
}

/** The width of a letter in a font whose letters all have one, in parts of its size. */
const MONO_WIDTH = 0.6;
/** In letters. No line of a page is wider. */
const MOST_INDENT = 200;

/** The lines of a program, indented as on the page. */
function codeText({ lines }: TextBlock): string {
  const printed = lines.filter(({ text }) => text !== '');
  const left = printed.reduce((least, { start }) => Math.min(least, start), Infinity);
  return lines
    .map(({ size, start, text }) => {
      const indent = Math.round((start - left) / (size * MONO_WIDTH));
      return text === '' ? '' : ' '.repeat(Math.min(indent, MOST_INDENT)) + text;
    })
    .join('\n');
}

const SOFT_HYPHEN = String.fromCodePoint(0xad);

/** The rows of a table, each whole: FIPS 197 has a row for every printed line of its glossary, and words go on from one to the next. */
function wholeRows(rows: TableBlock['rows']): TextLine[][][] {
  const whole: TextLine[][][] = [];
  for (const { cells } of rows) {
    const above = whole.at(-1);
    const isRest = cells.every(
      (lines, i) => lines.length === 0 || above?.[i]?.at(-1)?.text.trimEnd().endsWith(SOFT_HYPHEN),
    );
    if (above && isRest) for (const [i, lines] of cells.entries()) above[i]?.push(...lines);
    else whole.push(cells.map((lines) => [...lines]));
  }
  return whole;
}

function toBlock(block: PageBlock, hyphens: HyphenRule): Block | undefined {
  const { ids, page } = block;
  if (block.kind === 'table') {
    const text = wholeRows(block.rows)
      .map((cells) => cells.map((lines) => joinLines(lines, hyphens)).join('\t'))
      .join('\n');
    return { kind: 'table', headerRows: block.headerRows, page, text, ...(ids && { ids }) };
  }
  const text = block.kind === 'code' ? codeText(block) : plainText(block, hyphens);
  const { depth, kind, marker, term } = block;
  if (text === '' && marker === undefined && term === undefined) return undefined;
  const own = { page, text, ...(marker !== undefined && { marker }), ...(ids && { ids }) };
  switch (kind) {
    case 'definition': {
      const name = joinLines(term ?? [], hyphens);
      return { kind, ...own, terms: [name], text: `${name}\n${text}`.trim() };
    }
    case 'note':
      return { kind, ...own, informative: true };
    case 'contents':
      return { kind: 'list_item', ...own, depth: 1 };
    case 'list_item':
      return { kind, ...own, depth: depth ?? 1 };
    case 'code':
      return { kind, ...own };
    case 'figure':
    case 'heading':
    case 'paragraph':
      return { kind: 'paragraph', ...own, ...(depth !== undefined && { depth }) };
    default:
      return kind satisfies never;
  }
}

/** What a section says of itself: a word after its heading, or a sentence at its beginning. */
function isInformative(heading: string, blocks: readonly Block[]): boolean | undefined {
  const inHeading = markedInformative(heading);
  if (inHeading !== undefined) return inHeading;
  if (/^\(informative\)$/i.test(blocks[0]?.text.trim() ?? '')) return true;
  for (const { text } of blocks.slice(0, 3)) {
    const stated = statedInformative(text);
    if (stated !== undefined) return stated;
  }
  return undefined;
}

/** A heading as an id: `executive-summary`. */
const slug = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '') || 'section';

/** An id for each section. The body has the first claim to a number: a FIPS numbers its announcement from 1, too. */
function assignIds(drafts: readonly Draft[]): Map<Draft, string> {
  const ids = new Map<Draft, string>();
  const uses = new Map<string, number>();
  const isBody = (draft: Draft) => !draft.isBeforeContents || draft.role !== undefined;
  for (const draft of [...drafts.filter(isBody), ...drafts.filter((each) => !isBody(each))]) {
    const id = draft.role === 'front' ? 'front' : (draft.number ?? slug(draft.heading));
    const used = (uses.get(id) ?? 0) + 1;
    uses.set(id, used);
    ids.set(draft, used === 1 ? id : `${id}~${used}`);
  }
  return ids;
}

/** Builds every section of a document, in its order. `url` is the address of the file. */
export function buildSections(
  blocks: readonly PageBlock[],
  headings: readonly FoundHeading[],
  url: string,
): ParsedSection[] {
  const hyphens = hyphenRule(blocks);
  const drafts = separateContents(cutSections(blocks, headings, hyphens), hyphens);
  const ends = new LineEnds(blocks);
  const ids = assignIds(drafts);
  /** The sections that the next one can be inside. */
  const open: ParsedSection[] = [];
  return drafts.map((draft) => {
    const { heading, isBeforeContents, level, number, page } = draft;
    const read = placeItems(joinBlocks(draft.blocks, ends)).flatMap(
      (block) => toBlock(block, hyphens) ?? [],
    );
    while ((open.at(-1)?.level ?? 0) >= level) open.pop();
    const parent = open.at(-1);
    const inherited = parent?.role === 'front' || parent?.role === 'toc' ? 'body' : parent?.role;
    // A document without a single heading is all text and no front matter.
    const role =
      headings.length === 0
        ? 'body'
        : (sectionRole(heading) ??
          draft.role ??
          (isBeforeContents ? 'front' : (inherited ?? 'body')));
    const section: ParsedSection = {
      blocks: read,
      heading,
      id: ids.get(draft) ?? '',
      informative: isInformative(heading, read) ?? parent?.informative ?? false,
      level,
      role,
      url: `${url}#page=${page}`,
      ...(draft.ids && { ids: draft.ids }),
      ...(number !== undefined && { number }),
      ...(parent && { parent: parent.id }),
    };
    open.push(section);
    return section;
  });
}

/**
 * @fileoverview Reads documents that were typed for a printer: RFC 1 to 8649, whose HTML is one `pre` for each printed page, and plain-text Internet-Drafts. Sections, lists, and paragraphs are told apart by layout alone.
 * @module src/services/sources/shared/page-text
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type { ParsedSection } from '../../../domain/model.js';
import { headingSlug } from './html-reader.js';
import { leaveOutPageFurniture } from './page-furniture.js';
import { keepLayout, readLayout, textColumn } from './printed-blocks.js';
import {
  indentOf,
  isBlank,
  isTitle,
  type Line,
  type PrintedPages,
  readPrintedPages,
} from './printed-lines.js';
import { type FoundHeading, Outline } from './printed-outline.js';
import { sectionRole, statedInformative } from './section-roles.js';

/** What is known of a document before its text is read. */
export interface PagedSource {
  /** For a page that marks no title. */
  title: string;
  /** Without a fragment. */
  url: string;
}

export interface PagedDocument {
  /** Document order. */
  sections: ParsedSection[];
  /** From the RFC Editor's markup. Absent in plain text. */
  title?: string;
}

/** A line of a person's address without the e-mail address. Empty when nothing else but its label was there. */
function withoutEmail(line: string): string {
  if (!line.includes('@')) return line;
  const kept = line
    .split(/(\s+)/)
    .filter((word) => !/[^\s@]@[^\s@]/.test(word))
    .join('')
    .trimEnd();
  return /^\W*(?:(?:e-?mail|internet|arpanet|net)\W*(?:address\W*)?)?$/i.test(kept) ? '' : kept;
}

/** Lines between blank ones, which can go on over a page break. */
interface Chunk {
  ids: string[];
  /** From the document's table of contents. */
  isContents: boolean;
  lines: string[];
}

const newChunk = (): Chunk => ({ ids: [], isContents: false, lines: [] });

/** Builds the sections. */
class PagedReader {
  readonly #lines: readonly Line[];
  readonly #pageIds: PrintedPages['pageIds'];
  readonly #printedIds: PrintedPages['printedIds'];
  readonly #outline: Outline;
  readonly #body: number;
  readonly #url: string;
  readonly #hasAnchors: boolean;
  readonly #sections: ParsedSection[] = [];
  readonly #byNumber = new Map<string, ParsedSection>();
  readonly #usedIds = new Map([['front', 1]]);
  #section: ParsedSection | undefined;
  #chunk = newChunk();
  /** The open section holds the authors' or contributors' addresses. */
  #listsPeople = false;
  #page = -1;
  /** Fragments that wait for the next heading or block. */
  #pendingIds: string[] = [];

  constructor(
    { lines, pageIds, printedIds }: PrintedPages,
    outline: Outline,
    url: string,
    hasAnchors: boolean,
  ) {
    this.#lines = lines;
    this.#pageIds = pageIds;
    this.#printedIds = printedIds;
    this.#outline = outline;
    this.#body = outline.body;
    this.#url = url;
    this.#hasAnchors = hasAnchors;
  }

  read(title: string): ParsedSection[] {
    const lines = this.#lines;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line === undefined || line.isLeftOut || this.#outline.continuations.has(i)) continue;
      const heading = this.#outline.headings.get(i);
      if (heading) {
        this.#endChunk(title);
        this.#take(line);
        this.#startSection(heading, line);
        if (heading.rest) {
          // It keeps its column when there are lines below to read it with.
          const isAlone = lines[i + 1] === undefined || isBlank(lines[i + 1] as Line);
          const column = isAlone ? this.#body : line.text.length - heading.rest.length;
          this.#chunk.lines.push(' '.repeat(column) + heading.rest);
        }
      } else if (!isBlank(line)) {
        this.#take(line);
        const text = this.#listsPeople ? withoutEmail(line.text) : line.text;
        if (text === '') continue;
        this.#chunk.ids.push(...this.#pendingIds.splice(0));
        this.#chunk.isContents = this.#outline.tableLines.has(i);
        this.#chunk.lines.push(text);
      } else if (this.#chunk.lines.length > 0) {
        const next = this.#continuation(i);
        if (next === undefined) this.#endChunk(title);
        else i = next - 1;
      }
    }
    this.#endChunk(title);
    return this.#sections;
  }

  /** Notes the fragments that lead to a line, its page's among them when it is the first one there. */
  #take({ ids, page }: Line): void {
    if (page !== this.#page) {
      this.#page = page;
      const id = this.#pageIds[page] ?? this.#printedIds[page];
      if (id !== undefined) this.#pendingIds.push(id);
    }
    this.#pendingIds.push(...ids);
  }

  /** The line on the next page that carries on the open paragraph, if one does. */
  #continuation(at: number): number | undefined {
    const lines = this.#lines;
    let i = at;
    while (lines[i]?.isLeftOut || (lines[i] && isBlank(lines[i] as Line))) i++;
    const next = lines[i];
    const last = this.#chunk.lines.at(-1);
    if (next === undefined || last === undefined) return undefined;
    if (next.page === lines[at - 1]?.page) return undefined;
    if (this.#outline.headings.has(i) || this.#outline.continuations.has(i)) return undefined;
    const isEnd = /[.:;!?)"\]]$/.test(last) && !/^\s*[a-z(]/.test(next.text);
    const isItem = /^\s*(?:o|\*|-|\+|\d+\.|\(\w+\)|\w\))\s/.test(next.text);
    const isDrawn = /^\s*[|+]|[|+]$/.test(last);
    if (isEnd || isItem || isDrawn || last.trim().length < 35) return undefined;
    const column = indentOf(next.text);
    // An item whose first line ends the page goes on below its text, not below its mark.
    return column === indentOf(last) || column === textColumn(last) ? i : undefined;
  }

  #startSection({ anchor, heading: printed, number, within }: FoundHeading, line: Line): void {
    // An even right edge widens the gaps in a heading, and RFC 1011 has a row of dashes in some.
    const heading = printed.replace(/\s+/g, ' ').replace(/ [-=_]{3,}(?= |$)/g, '');
    const pageId = this.#pageIds[line.page];
    const parent = within === undefined ? this.#parentOf(number) : this.#byNumber.get(within);
    const landing = this.#hasAnchors ? (anchor ?? pageId) : undefined;
    const ids = [...(anchor === undefined ? [] : [anchor]), ...this.#pendingIds.splice(0)];
    const inherited = parent?.role === 'toc' ? 'body' : parent?.role;
    const section: ParsedSection = {
      id: this.#uniqueId(number ?? (headingSlug(heading) || 'section')),
      heading,
      level: (parent?.level ?? 0) + 1,
      informative: parent?.informative ?? false,
      role: sectionRole(heading, { number, parent: inherited }) ?? inherited ?? 'body',
      url: landing === undefined ? this.#url : `${this.#url}#${encodeURI(landing)}`,
      blocks: [],
      ...(number !== undefined && { number }),
      ...(landing !== undefined && { anchor: landing }),
      ...(parent && { parent: parent.id }),
      ...(ids.length > 0 && { ids }),
    };
    this.#sections.push(section);
    this.#section = section;
    this.#listsPeople =
      (section.role === 'boilerplate' || section.role === 'acknowledgements') &&
      /\baddress(?:es)?\b|\bcontributors?\b/i.test(heading);
    if (number !== undefined) this.#byNumber.set(number, section);
  }

  /** The section with the longest number that begins this one. */
  #parentOf(number: string | undefined): ParsedSection | undefined {
    const parts = number?.split('.') ?? [];
    while (parts.length > 1) {
      parts.pop();
      const parent = this.#byNumber.get(parts.join('.'));
      if (parent) return parent;
    }
    return undefined;
  }

  #uniqueId(id: string): string {
    const times = (this.#usedIds.get(id) ?? 0) + 1;
    this.#usedIds.set(id, times);
    return times === 1 ? id : `${id}~${times}`;
  }

  #endChunk(title: string): void {
    const { ids, isContents, lines } = this.#chunk;
    if (lines.length === 0) return;
    this.#chunk = newChunk();
    this.#section ??= this.#frontSection(title);
    const section = this.#section;
    const layouts = isContents
      ? [keepLayout(lines)]
      : readLayout(lines, this.#body, section.role === 'references');
    // Text that stands under "Appendices", or after a table of contents without a heading of its own.
    const isText = layouts.some(({ kind }) => kind !== 'code');
    if (section.role === 'toc' && isText) section.role = 'body';
    for (const [i, layout] of layouts.entries()) {
      const anchor = this.#hasAnchors && i === 0 ? ids[0] : undefined;
      section.blocks.push({
        ...layout,
        ...(anchor !== undefined && { anchor }),
        ...(i === 0 && ids.length > 0 && { ids }),
      });
      if (section.blocks.length <= 3) {
        section.informative = statedInformative(layout.text) ?? section.informative;
      }
    }
  }

  #frontSection(title: string): ParsedSection {
    const front: ParsedSection = {
      id: 'front',
      heading: title,
      level: 1,
      informative: false,
      role: 'front',
      url: this.#url,
      blocks: [],
    };
    this.#sections.push(front);
    return front;
  }
}

/**
 * Leaves out the blank line after every line of a document typed with double spacing, such as RFC 783 and RFC 814. Two blank lines stand between its paragraphs.
 */
function closeDoubleSpacing(lines: readonly Line[]): void {
  const goesOn = (line: Line, next: Line | undefined) =>
    line.text.length >= 45 &&
    next !== undefined &&
    // The bullet `o` is no word.
    /^\s*(?:a|[a-z]{2,})\b/.test(next.text) &&
    indentOf(line.text) === indentOf(next.text);
  const blanks: Line[] = [];
  let single = 0;
  let double = 0;
  for (const [i, line] of lines.entries()) {
    const [below, next] = [lines[i + 1], lines[i + 2]];
    if (goesOn(line, below)) single++;
    if (below === undefined || !isBlank(below) || isBlank(line)) continue;
    if (goesOn(line, next)) double++;
    if (next?.page === line.page) blanks.push(below);
  }
  // A few sentences can go on below a blank line in any document.
  if (double >= 5 && double > single) for (const blank of blanks) blank.isLeftOut = true;
}

function readPages(
  pages: PrintedPages,
  { title: listed, url }: PagedSource,
  hasAnchors: boolean,
): PagedDocument {
  if (pages.lines.every(isBlank)) {
    throw serviceUnavailable('The publisher sent a page without any text.', {
      reason: 'source_unavailable',
      url,
    });
  }
  leaveOutPageFurniture(pages);
  closeDoubleSpacing(pages.lines);
  const title = pages.lines
    .filter((line) => isTitle(line) && !line.isLeftOut)
    .map((line) => line.text.trim())
    .filter((text) => !/^-+$/.test(text))
    .join(' ');
  const numbered = new Outline(pages.lines);
  const numbers = [...numbered.headings.values()].flatMap(({ number }) => number ?? []);
  // A single number is more often an item of a list, as in RFC 773, when there are titles without one.
  const plain = numbers.length < 2 ? new Outline(pages.lines, true) : undefined;
  const outline = plain && plain.headings.size > numbered.headings.size ? plain : numbered;
  const sections = new PagedReader(pages, outline, url, hasAnchors).read(title || listed);
  for (const section of sections) if (holdsTheText(section, sections)) section.role = 'body';
  return { sections, ...(title !== '' && { title }) };
}

/** Whether a section that should only introduce the document holds its text, because no heading after it was printed: a letter, or a list of abstracts under "Copyright Notice". */
const holdsTheText = (section: ParsedSection, sections: readonly ParsedSection[]) =>
  (section.role === 'front' && sections.length === 1) ||
  (section.role === 'boilerplate' &&
    section.blocks.length > 12 &&
    /^(?:status of|copyright)/i.test(section.heading));

/** Reads the RFC Editor's HTML of RFC 1 to 8649. A link into it names a section, or the page a section starts on when the section has no anchor. */
export const readPagedHtml = (html: string, source: PagedSource): PagedDocument =>
  readPages(readPrintedPages(html, 'html'), source, true);

/** Reads a text file as it was sent to a printer. Its sections have no anchors, since nothing in a text file can be linked to. */
export const readPagedText = (text: string, source: PagedSource): PagedDocument =>
  readPages(readPrintedPages(text, 'text'), source, false);

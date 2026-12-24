/**
 * @fileoverview Finds the blocks of a PDF that begin its sections: those its outline leads to or, in a file without one, those that its contents list names or its tags call headings.
 * @module src/services/sources/shared/pdf/headings
 */

import { sectionRole } from '../section-roles.js';
import { printed, withoutPage } from './contents.js';
import type { OutlineEntry } from './outline.js';
import type { PageBlock, TextBlock } from './page-block.js';
import { readHeading } from './section-number.js';

/** A place where a section begins. */
export interface FoundHeading {
  /** The heading's blocks: from `first` up to and without `end`. The two are the same when a paragraph begins with the title and keeps its text. */
  end: number;
  first: number;
  /** Depth as the outline or the tags have it, 1 at the top. */
  level: number;
  /** Where it stands. An outline can lead to the page before or after. */
  page: number;
  /** Set when the outline spells the title better than the page's own text. */
  title?: string;
}

type Match = Pick<FoundHeading, 'end' | 'first' | 'title'>;

/** An outline of fewer entries than this is no list of sections. */
const FEWEST_ENTRIES = 5;
/** A heading is never cut into more blocks than this. */
const MOST_BLOCKS = 4;
/** Lines of a block that are compared with a title. A longer block can only begin with one. */
const MOST_LINES = 8;
/** How far below the place an entry names its heading can stand, in points. */
const NEAR = 60;

/** Letters and digits only: spacing, punctuation, and ligatures differ between an outline and the page. */
const fold = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');

/** What can stand before a title and still be its number. */
const isNumbering = (folded: string) =>
  /^(?:appendix|section|chapter|annex)?[a-z]?\d*$/.test(folded);
/** The words before a number, which a contents list and a heading don't always both have. */
const LABEL = /^(?:appendix|section|annex|chapter)/;
/** The caption of something that a contents list names and that is no section. */
const CAPTION = /^(?:algorithm|exhibit|fig(?:ure)?|table)\d/;

/** Whether the letters of `short` stand in `long` in their order: "Defnitions" in "Definitions". */
function isWithin(short: string, long: string): boolean {
  let at = 0;
  for (const letter of long) if (letter === short[at]) at++;
  return at === short.length;
}

/** Whether a heading names a part that most documents have, such as "Notices" or "A. Acknowledgments". An outline or a contents list can leave it out. */
function isUsualPart({ isWhole, kind, ...block }: Compared): boolean {
  if (kind !== 'heading' || !isWhole) return false;
  const role = sectionRole(
    printed({ ...block, kind })
      .trim()
      .replace(/^[A-Z]\.\s+/, ''),
  );
  return role === 'acknowledgements' || role === 'boilerplate' || role === 'changes';
}

type Compared = TextBlock & { folded: string; isWhole: boolean };

/** Text of a block that a title can be compared with. */
function compared(block: PageBlock): Compared | undefined {
  if (block.kind === 'table' || block.kind === 'contents' || block.kind === 'note') return;
  const lines = block.lines.slice(0, MOST_LINES).map(({ text }) => text);
  const folded = fold([block.marker ?? '', ...lines].join(' '));
  if (folded === '') return;
  return { ...block, folded, isWhole: block.lines.length <= MOST_LINES };
}

class HeadingFinder {
  readonly #blocks: readonly PageBlock[];
  readonly #texts: readonly (Compared | undefined)[];
  /** The places of each page's blocks. */
  readonly #onPage = new Map<number, { first: number; end: number }>();
  /** Whether the heading of a usual part counts when no list names it. */
  readonly #takesUsualParts: boolean;
  readonly #used = new Set<number>();

  constructor(blocks: readonly PageBlock[], takesUsualParts: boolean) {
    this.#blocks = blocks;
    this.#takesUsualParts = takesUsualParts;
    this.#texts = blocks.map(compared);
    for (const [i, { page }] of blocks.entries()) {
      const range = this.#onPage.get(page);
      if (range) range.end = i + 1;
      else this.#onPage.set(page, { first: i, end: i + 1 });
    }
  }

  /** The folded text of up to four blocks from a place on, as long as they have text. */
  *#joined(from: number): Generator<{ folded: string; end: number }> {
    let folded = '';
    for (let i = from; i < from + MOST_BLOCKS; i++) {
      const text = this.#texts[i];
      if (text === undefined || !text.isWhole || this.#used.has(i)) return;
      folded += text.folded;
      yield { folded, end: i + 1 };
    }
  }

  #take(first: number, end: number): void {
    for (let i = first; i < end; i++) this.#used.add(i);
  }

  /** The blocks of a page that can still be a heading. */
  #places(page: number): number[] {
    const { first, end } = this.#onPage.get(page) ?? { first: 0, end: 0 };
    const places: number[] = [];
    for (let i = first; i < end; i++) {
      if (this.#texts[i] !== undefined && !this.#used.has(i)) places.push(i);
    }
    return places;
  }

  /**
   * Finds the heading of each entry on the page it leads to, or on the one before or after. An entry whose title is only in a table cell is no section.
   *
   * Entries whose words the page has go first, so that none of the others takes their heading.
   */
  fromOutline(entries: readonly OutlineEntry[]): FoundHeading[] {
    const rules = [
      (entry: OutlineEntry) => this.#findWords(entry, entry.page),
      (entry: OutlineEntry) => this.#findBeginning(entry, entry.page),
      ({ page, ...entry }: OutlineEntry) =>
        [page - 1, page + 1].reduce<Match | undefined>(
          (match, beside) =>
            match ??
            this.#findWords(entry, beside) ??
            (/^\d/.test(entry.title) ? this.#findBeginning(entry, beside) : undefined),
          undefined,
        ),
      (entry: OutlineEntry) => this.#findNear(entry),
      (entry: OutlineEntry) => this.#findInside(entry),
    ];
    const matches = new Map<OutlineEntry, Match>();
    for (const rule of rules) {
      for (const entry of entries) {
        const match = matches.has(entry) ? undefined : rule(entry);
        if (match) matches.set(entry, match);
      }
    }

    const levels: number[] = [];
    const found = entries.flatMap((entry): FoundHeading[] => {
      const level = entry.parent === undefined ? 1 : (levels[entry.parent] ?? 0) + 1;
      const match = matches.get(entry);
      // A title that leads the whole outline, such as the document's own, is no level of its own.
      levels.push(match ? level : level - 1);
      if (!match) return [];
      return [{ ...match, level, page: this.#blocks[match.first]?.page ?? entry.page }];
    });
    return this.#withMissing(
      found.toSorted((a, b) => a.first - b.first),
      entries,
    );
  }

  /** The block, or the blocks in a row, that hold a title and nothing else but its number. */
  #findWords({ title }: Pick<OutlineEntry, 'title'>, page: number): Match | undefined {
    const wanted = fold(title);
    if (wanted === '') return undefined;
    const places = this.#places(page);
    for (const first of places) {
      if (this.#texts[first]?.folded === wanted && this.#texts[first].isWhole) {
        return this.#settle(first, first + 1, this.#withFewerSpaces(title, first, first + 1));
      }
    }
    for (const first of places) {
      for (const { end, folded } of this.#joined(first)) {
        if (folded === wanted) {
          return this.#settle(first, end, this.#withFewerSpaces(title, first, end));
        }
        if (folded.length > wanted.length) break;
      }
    }
    for (const first of places) {
      const { folded = '', isWhole } = this.#texts[first] ?? {};
      if (!isWhole || !folded.endsWith(wanted)) continue;
      if (isNumbering(folded.slice(0, -wanted.length))) return this.#settle(first, first + 1);
    }
    return undefined;
  }

  /** The outline's title when the page has spaces inside its words: large capitals stand far apart in "A ctivation and Notification Phase". */
  #withFewerSpaces(title: string, first: number, end: number): string | undefined {
    const words = (text: string) => readHeading(text).heading.trim().split(/\s+/).length;
    const onPage = this.#texts.slice(first, end).flatMap((text) => (text ? [printed(text)] : []));
    return words(title) < words(onPage.join(' ')) ? title : undefined;
  }

  #settle(first: number, end: number, title?: string): Match {
    this.#take(first, end);
    return { first, end, ...(title !== undefined && { title }) };
  }

  /** The heading or the paragraph that begins with a title. The paragraph keeps its text. */
  #findBeginning({ title }: Pick<OutlineEntry, 'title'>, page: number): Match | undefined {
    const wanted = fold(title);
    if (wanted === '' || this.#isInTable(page, wanted)) return undefined;
    for (const first of this.#places(page)) {
      const { folded = '', kind } = this.#texts[first] ?? {};
      if (!folded.startsWith(wanted) && !folded.replace(/^\d+/, '').startsWith(wanted)) continue;
      return kind === 'heading' ? this.#settle(first, first + 1) : { first, end: first, title };
    }
    return undefined;
  }

  #isInTable(page: number, wanted: string): boolean {
    const { first, end } = this.#onPage.get(page) ?? { first: 0, end: 0 };
    return this.#blocks
      .slice(first, end)
      .some(
        (block) =>
          block.kind === 'table' &&
          block.rows.some(({ cells }) =>
            cells.some((lines) => fold(lines.map(({ text }) => text).join(' ')).includes(wanted)),
          ),
      );
  }

  /** The heading that stands where an entry leads. When the two have different words, the section begins there and the text of the page stays in it. */
  #findNear({ height, page, title }: OutlineEntry): Match | undefined {
    if (height === undefined) return undefined;
    const wanted = fold(title);
    const first = this.#places(page).find((place) => {
      const text = this.#texts[place];
      const at = text?.lines[0]?.baseline;
      return text?.kind === 'heading' && at !== undefined && at <= height && at >= height - NEAR;
    });
    const text = first === undefined ? undefined : this.#texts[first];
    if (first === undefined || text === undefined || this.#isInTable(page, wanted))
      return undefined;
    const { heading, number } = readHeading(title);
    const isLonger = text.folded.length >= wanted.length;
    const [short, long] = isLonger ? [wanted, text.folded] : [text.folded, wanted];
    const isSame =
      // The file can number its headings without having the number in their text.
      fold(heading) === text.folded ||
      (number !== undefined && number === readHeading(printed(text)).number) ||
      (short.length > long.length / 2 && isWithin(short, long));
    if (!isSame) return { first, end: first, title };
    return this.#settle(first, first + 1, isLonger ? undefined : title);
  }

  /** The block that has a numbered title behind other words: a page that is one block begins with its header. The section begins there, and the block keeps its text. */
  #findInside({ page, title }: OutlineEntry): Match | undefined {
    if (readHeading(title).number === undefined || this.#isInTable(page, fold(title))) return;
    const wanted = fold(title);
    const first = this.#places(page).find((place) => this.#texts[place]?.folded.includes(wanted));
    return first === undefined ? undefined : { first, end: first, title };
  }

  /**
   * Adds the numbered headings that an outline leaves out: those the contents list names, and those deeper than the outline goes, by their tag. FIPS 201-3 tags § 4.1.4.1 and has only § 4.1.4 in its outline.
   */
  #withMissing(found: readonly FoundHeading[], entries: readonly OutlineEntry[]): FoundHeading[] {
    const { after, titles } = this.#readContents();
    const numberAt = ({ first, title }: Match) => {
      const text = this.#texts[first];
      return readHeading(title ?? (text ? printed(text) : '')).number;
    };
    // What the outline has isn't missing, also when its heading wasn't found: a list in the text can name it.
    const listed = entries.map(({ title }) => readHeading(title).number);
    const numbers = new Set([...found.map(numberAt), ...listed]);
    const all = this.#usualPartsBefore(Math.min(after, found[0]?.first ?? after));
    const lookFor = (from: number, to: number, above: FoundHeading | undefined) => {
      const number = above && numberAt(above);
      for (let first = Math.max(from, after); first < to; first++) {
        const text = this.#texts[first];
        if (text === undefined || this.#used.has(first)) continue;
        if (this.#takesUsualParts && isUsualPart(text)) {
          all.push({ ...this.#settle(first, first + 1), level: 1, page: text.page });
          continue;
        }
        const own = readHeading(printed(text)).number;
        if (own === undefined || numbers.has(own)) continue;
        const isDeeper =
          text.kind === 'heading' && number !== undefined && own.startsWith(`${number}.`);
        if (!isDeeper && !(text.isWhole && titles.has(text.folded))) continue;
        numbers.add(own);
        const level = own.split('.').length;
        all.push({ ...this.#settle(first, first + 1), level, page: text.page });
      }
    };
    lookFor(0, found[0]?.first ?? 0, undefined);
    for (const [i, heading] of found.entries()) {
      all.push(heading);
      lookFor(heading.end, found[i + 1]?.first ?? this.#blocks.length, heading);
    }
    return all;
  }

  /** The headings of usual parts before a place. The copyright notice can stand before the contents list. */
  #usualPartsBefore(end: number): FoundHeading[] {
    if (!this.#takesUsualParts) return [];
    return this.#texts.slice(0, end).flatMap((text, first) => {
      if (text === undefined || this.#used.has(first) || !isUsualPart(text)) return [];
      return [{ ...this.#settle(first, first + 1), level: 1, page: text.page }];
    });
  }

  /** The titles of the contents list, without their page numbers, and the place after its last line. */
  #readContents(): { after: number; titles: ReadonlySet<string> } {
    const titles = new Set<string>();
    for (const block of this.#blocks) {
      if (block.kind !== 'contents') continue;
      titles.add(fold(withoutPage(printed(block))));
    }
    titles.delete('');
    return {
      after: this.#blocks.findLastIndex(({ kind }) => kind === 'contents') + 1,
      titles,
    };
  }

  /** Each text after the contents list that it names, and each heading by its tag. Where there is a list, a tag alone is proof only of a heading with a number: SP 800-22 tags pieces of its formulas. */
  fromContents(): FoundHeading[] {
    const found: FoundHeading[] = [];
    const { after, titles } = this.#readContents();
    const listed = new Set([...titles].map((title) => title.replace(LABEL, '')));
    found.push(...this.#usualPartsBefore(after));
    /** The numbered titles that have their section. A later line with the same words refers to it. */
    const taken = new Set<string>();
    for (let first = after; first < this.#blocks.length; first++) {
      const text = this.#texts[first];
      if (text === undefined || this.#used.has(first) || CAPTION.test(text.folded)) continue;
      let end: number | undefined;
      for (const joined of this.#joined(first)) {
        if (listed.has(joined.folded.replace(LABEL, ''))) end = joined.end;
      }
      const isTagged =
        (text.kind === 'heading' &&
          (listed.size < FEWEST_ENTRIES || readHeading(printed(text)).number !== undefined)) ||
        (this.#takesUsualParts && isUsualPart(text));
      if (end === undefined && !isTagged) continue;
      const { heading, number } = readHeading(printed(text));
      if (number !== undefined) {
        const title = `${number} ${fold(heading)}`;
        if (taken.has(title)) continue;
        taken.add(title);
      }
      const match = this.#settle(first, end ?? first + 1);
      found.push({ ...match, level: text.level ?? 1, page: text.page });
    }
    return found;
  }
}

/**
 * Finds where the sections of a document begin, in document order. The blocks must have their footnotes' marks taken out.
 *
 * With `omitsUsualParts`, a heading such as "Notices" or "A. Acknowledgments" begins a section also when neither the outline nor the contents list has it.
 */
export function findHeadings(
  blocks: readonly PageBlock[],
  outline: readonly OutlineEntry[],
  omitsUsualParts = false,
): FoundHeading[] {
  const finder = new HeadingFinder(blocks, omitsUsualParts);
  return outline.length < FEWEST_ENTRIES ? finder.fromContents() : finder.fromOutline(outline);
}

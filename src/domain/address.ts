/**
 * @fileoverview Finds the place a citation names inside a parsed document, offers close ones when it names none, and gives a block together with the list it introduces.
 * @module src/domain/address
 */

import type { Block, DocumentPage, Locator, ParsedSection } from './model.js';
import { FUNCTION_WORDS, nameKey, normaliseText } from './text.js';

/** Some of a section's blocks, by position. `end` is the first one after them. */
export interface BlockRange {
  end: number;
  first: number;
}

/** A section, or some of the blocks inside one. */
export interface Place {
  /** Absent when the address is the section itself. */
  blocks?: BlockRange;
  section: ParsedSection;
}

const CONTROL =
  /^(ac|at|au|ca|cm|cp|ia|ir|ma|mp|pe|pl|pm|ps|pt|ra|sa|sc|si|sr)-0*(\d{1,2})(?: ?\(0*(\d{1,2})\)|\.0*(\d{1,2}))?(.*)$/i;
/** An item of a control's statement, three levels deep at most: `a.`, `(h)`, `d.1`, `a.1.(b)`. */
const CONTROL_ITEM =
  /^[ .]?\(?([a-z])\)?\.?(?:[ .]?\(?(\d{1,2})\)?\.?(?:[ .]?\(?([a-z])\)?\.?)?)?$/i;

/**
 * The id a SP 800-53 control, enhancement, or item has in NIST's own catalog, from any printed form: `ac-2.3` for `AC-2(3)`, `AC-02 (03)`, and `ac-2.3`; `ia-5.1_smt.h` for `IA-5(1)(h)`. Undefined for other text. Only the 20 control families count.
 */
export function controlId(printed: string): string | undefined {
  const [, family, number, inBrackets, afterDot, rest = ''] = CONTROL.exec(printed) ?? [];
  if (family === undefined || number === undefined) return undefined;
  const enhancement = inBrackets ?? afterDot;
  const id = `${family.toLowerCase()}-${number}${enhancement === undefined ? '' : `.${enhancement}`}`;
  if (rest === '') return id;
  if (/^_[a-z]+(?:\.[a-z\d]+)*$/i.test(rest)) return id + rest.toLowerCase();
  const item = CONTROL_ITEM.exec(rest);
  return item ? `${id}_smt.${item.slice(1).filter(Boolean).join('.').toLowerCase()}` : undefined;
}

const NUMBER_PREFIX = /^(?:rfc\.)?(?:section|sect?|appendix|annex)[-. ]/i;

/** One form for a section number however it is written: `B.3`, `appendix-B.3`, and `Appendix B.3.` are `b.3`, and `03.01.01` is `3.1.1`. Undefined for text that isn't one. */
function numberKey(text: string): string | undefined {
  const bare = text.replace(NUMBER_PREFIX, '').replace(/\.$/, '');
  if (!/^(?:[a-z]|\d+)(?:\.(?:[a-z]|\d+))*$/i.test(bare)) return undefined;
  return bare
    .toLowerCase()
    .split('.')
    .map((part) => part.replace(/^0+(?=\d)/, ''))
    .join('.');
}

const fold = (text: string) => normaliseText(text).toLowerCase();

type Places = Map<string, Place[]>;

function add(places: Places, key: string | undefined, place: Place): void {
  if (key === undefined || key === '') return;
  const held = places.get(key);
  if (!held) places.set(key, [place]);
  else if (held.at(-1)?.section !== place.section || held.at(-1)?.blocks !== place.blocks) {
    held.push(place);
  }
}

const once = <T>(make: () => T): (() => T) => {
  let made: { value: T } | undefined;
  return () => {
    made ??= { value: make() };
    return made.value;
  };
};

/** The position of a block: its section's place in the document, and its own in the section. */
interface Mark {
  block: number;
  number: number;
  section: number;
}

/** The addresses of one document. Build it once with `indexAddresses()` and ask it for every address a call brings. */
export interface AddressIndex {
  readonly blockIds: () => { exact: Places; folded: Places };
  readonly examples: () => Places;
  /** `exact` by the heading as printed, `keys` by its `nameKey()`, alone and after its number. */
  readonly headings: () => { exact: Places; keys: Places };
  readonly headingWords: () => { section: ParsedSection; words: Set<string> }[];
  /** `line-401` marks, in document order. */
  readonly lines: () => Mark[];
  readonly numbers: () => Places;
  /** `page-12` marks, in document order. */
  readonly pageMarks: () => Mark[];
  /** Page ids by path, last segment, and former name, for a document kept as several files. */
  readonly pages: () => ReadonlyMap<string, readonly string[]>;
  /** The parts of each section's number or control id: `['15', '6', '4']`, `['ac', '2', '3']`. */
  readonly parts: () => { parts: string[]; section: ParsedSection }[];
  /** What headings put in quotation marks: `exp` of "exp" (Expiration Time) Claim. */
  readonly quotedNames: () => Places;
  readonly requirements: () => Places;
  readonly sectionIds: () => { exact: Places; folded: Places };
  readonly sections: readonly ParsedSection[];
}

/**
 * Indexes the addresses of a document. Each part is built when a lookup first needs it.
 *
 * `pages` is `CatalogEntry.pages`: it holds the names a page had before.
 */
export function indexAddresses(
  sections: readonly ParsedSection[],
  pages: readonly DocumentPage[] = [],
): AddressIndex {
  const eachBlock = (visit: (block: Block, place: () => Place) => void) => {
    for (const section of sections) {
      for (const [i, block] of section.blocks.entries()) {
        visit(block, () => ({ section, blocks: { first: i, end: i + 1 } }));
      }
    }
  };
  const marks = (prefix: string) => {
    const found: Mark[] = [];
    const take = (ids: readonly string[] | undefined, section: number, block: number) => {
      for (const id of ids ?? []) {
        const number = id.startsWith(prefix) ? Number(id.slice(prefix.length)) : Number.NaN;
        if (Number.isInteger(number)) found.push({ number, section, block });
      }
    };
    for (const [s, section] of sections.entries()) {
      take(section.ids, s, 0);
      for (const [b, block] of section.blocks.entries()) take(block.ids, s, b);
    }
    return found;
  };

  return {
    sections,
    sectionIds: once(() => {
      const exact: Places = new Map();
      const folded: Places = new Map();
      for (const section of sections) {
        const place = { section };
        for (const id of [section.id, section.anchor, ...(section.ids ?? [])]) {
          if (id === undefined) continue;
          add(exact, id, place);
          add(folded, fold(id), place);
        }
      }
      return { exact, folded };
    }),
    blockIds: once(() => {
      const exact: Places = new Map();
      const folded: Places = new Map();
      eachBlock((block, at) => {
        if (block.anchor === undefined && !block.ids && !block.defines) return;
        const place = at();
        const defined = block.defines?.map(({ id }) => id) ?? [];
        for (const id of [block.anchor, ...(block.ids ?? []), ...defined]) {
          if (id === undefined) continue;
          add(exact, id, place);
          add(folded, fold(id), place);
        }
      });
      return { exact, folded };
    }),
    requirements: once(() => {
      const found: Places = new Map();
      eachBlock((block, at) => {
        for (const { id } of block.requirements ?? []) add(found, fold(id), at());
      });
      return found;
    }),
    numbers: once(() => {
      const found: Places = new Map();
      for (const section of sections) {
        add(found, numberKey(section.number ?? section.id), { section });
      }
      return found;
    }),
    parts: once(() =>
      sections.flatMap((section) => {
        const key = numberKey(section.number ?? section.id) ?? controlId(section.id);
        return key === undefined ? [] : [{ section, parts: key.split(/[-.]/) }];
      }),
    ),
    pages: once(() => {
      const found = new Map<string, string[]>();
      const name = (key: string, id: string) => {
        const held = found.get(key);
        if (!held) found.set(key, [id]);
        else if (!held.includes(id)) held.push(id);
      };
      const ids = new Set(pages.map(({ id }) => id));
      for (const { id } of sections) if (id.includes('#')) ids.add(id.slice(0, id.indexOf('#')));
      for (const id of ids) {
        name(fold(id), id);
        name(fold(id.slice(id.lastIndexOf('/') + 1)), id);
      }
      // A name a page has now wins over the same name as another page's former one.
      for (const { id, was } of pages) {
        for (const former of was ?? []) {
          for (const key of [fold(former), fold(former.slice(former.lastIndexOf('/') + 1))]) {
            if (!found.has(key)) name(key, id);
          }
        }
      }
      return found;
    }),
    headings: once(() => {
      const exact: Places = new Map();
      const keys: Places = new Map();
      for (const section of sections) {
        const place = { section };
        add(exact, fold(section.heading), place);
        add(keys, nameKey(section.heading), place);
        if (section.number !== undefined) {
          add(keys, nameKey(`${section.number} ${section.heading}`), place);
        }
      }
      return { exact, keys };
    }),
    quotedNames: once(() => {
      const found: Places = new Map();
      for (const section of sections) {
        for (const [, name] of fold(section.heading).matchAll(/["`]([^"`]+)["`]/g)) {
          add(found, name?.trim(), { section });
        }
      }
      return found;
    }),
    headingWords: once(() =>
      sections.map((section) => ({ section, words: new Set(contentWords(section.heading)) })),
    ),
    examples: once(() => {
      const found: Places = new Map();
      eachBlock((block, at) => {
        const printed = /^(?:counter[- ]?)?example (?:№ ?|# ?|no\. ?)?(\d+)\b/i.exec(
          block.text.slice(0, 40),
        )?.[1];
        const ids = [block.anchor, ...(block.ids ?? [])].flatMap(
          (id) => /^example-(\d+)$/i.exec(id ?? '')?.[1] ?? [],
        );
        const numbers = new Set(printed === undefined ? ids : [printed, ...ids]);
        for (const number of numbers) add(found, number, at());
      });
      return found;
    }),
    pageMarks: once(() => marks('page-')),
    lines: once(() => marks('line-')),
  };
}

/** The words of a heading or an anchor that carry meaning. */
const contentWords = (text: string) =>
  (fold(text).match(/[\p{L}\p{N}\p{M}]+/gu) ?? []).filter((word) => !FUNCTION_WORDS.has(word));

/** The blocks from one position up to, and without, another. Sections that begin in between come along even when they are only a heading. */
function placesBetween(
  sections: readonly ParsedSection[],
  from: Pick<Mark, 'section' | 'block'>,
  to: Pick<Mark, 'section' | 'block'>,
): Place[] {
  const places: Place[] = [];
  for (let s = from.section; s <= to.section; s++) {
    const section = sections[s];
    if (!section) break;
    const first = s === from.section ? from.block : 0;
    const end = s === to.section ? to.block : section.blocks.length;
    const isHeading = section.blocks.length === 0 && (s < to.section || from.section === s);
    if (end > first || isHeading) {
      places.push({ section, blocks: { first, end } });
    }
  }
  return places;
}

function readRange(value: string): [first: number, last: number] | undefined {
  const [, first, last] = /^(\d+)(?:-(\d+))?$/.exec(value) ?? [];
  return first === undefined ? undefined : [Number(first), Number(last ?? first)];
}

/** A page of a PDF is the blocks that name it. A page of a paged RFC runs from its mark to the next one, and is one block when the next begins inside the same. */
function findPages({ sections, pageMarks }: AddressIndex, value: string): Place[] {
  const range = readRange(value);
  if (!range) return [];
  const [first, last] = range;
  const inPdf = sections.flatMap((section) => {
    const on = ({ page }: Block) => page !== undefined && page >= first && page <= last;
    const from = section.blocks.findIndex(on);
    return from === -1
      ? []
      : [{ section, blocks: { first: from, end: section.blocks.findLastIndex(on) + 1 } }];
  });
  if (inPdf.length > 0) return inPdf;

  const marks = pageMarks();
  // Nothing marks the first page of a document that starts on it.
  const start =
    marks.find(({ number }) => number === first) ??
    (first === 1 && marks.length > 0 ? { section: 0, block: 0 } : undefined);
  if (!start || (last !== first && !marks.some(({ number }) => number === last))) return [];
  const next = marks.find(({ number }) => number > last);
  if (next?.section === start.section && next.block === start.block) {
    const size = sections[start.section]?.blocks.length ?? 0;
    const end = { section: start.section, block: Math.min(start.block + 1, size) };
    return placesBetween(sections, start, end);
  }
  // Without a next page it runs through the last section.
  const end = next ?? { section: sections.length, block: 0 };
  return placesBetween(sections, start, end);
}

/** A line is in the last block whose number is at or before it. One past the last number, or before the first, is not in the document. */
function findLines({ sections, lines }: AddressIndex, value: string): Place[] {
  const range = readRange(value);
  const marks = lines();
  const [first, last] = [marks[0]?.number ?? 0, marks.at(-1)?.number ?? -1];
  if (!range || range[0] < first || range[1] > last || range[0] > range[1]) return [];
  const holding = (line: number) => marks.findLast(({ number }) => number <= line);
  const [start, end] = [holding(range[0]), holding(range[1])];
  return start && end
    ? placesBetween(sections, start, { section: end.section, block: end.block + 1 })
    : [];
}

/** An example is its label and the code printed under it. */
function findExample({ examples }: AddressIndex, value: string): Place[] {
  return (examples().get(value) ?? []).map(({ section, blocks = { first: 0, end: 0 } }) => {
    let { end } = blocks;
    while (section.blocks[end]?.kind === 'code') end++;
    return { section, blocks: { first: blocks.first, end } };
  });
}

/** The ids of the pages that an address names, by path or by a short or former name, in a document kept as several files: `server/tools` for `tools#tool-names`. */
export function pagesNamed(index: AddressIndex, value: string): readonly string[] {
  const [path = ''] = value.replace(/^#/, '').split('#', 1);
  return index.pages().get(fold(path.replace(/^\/|\/$/g, ''))) ?? [];
}

/** `tools`, `server/tools`, and `tools#tool-names`, in a document kept as several files. What follows the `#` can be a number too. */
function findOnPage(index: AddressIndex, value: string): Place[] {
  const [, inside] = value.split('#', 2);
  const pages = pagesNamed(index, value);
  if (inside === undefined || inside === '') {
    return pages.flatMap((page) =>
      (index.sectionIds().exact.get(page) ?? []).filter(({ section }) => section.id === page),
    );
  }
  return pages.flatMap((page) => {
    const exact = index.sectionIds().folded.get(fold(`${page}#${inside}`));
    if (exact) return exact;
    return findText(index, inside).filter(
      ({ section: { id } }) => id === page || id.startsWith(`${page}#`),
    );
  });
}

/** An address that can be anything but a page, a line, or an example. The first rule that matches gives every place it matches. */
function findText(index: AddressIndex, value: string): Place[] {
  const folded = fold(value);
  const number = numberKey(value);
  const control = controlId(value);
  const { sectionIds, blockIds, requirements, numbers, headings, quotedNames } = index;
  const quoted = () => {
    const places = quotedNames().get(folded);
    // Of two headings that quote a name, nothing says which one is meant.
    return places?.length === 1 ? places : undefined;
  };
  return (
    sectionIds().exact.get(value) ??
    sectionIds().folded.get(folded) ??
    blockIds().exact.get(value) ??
    blockIds().folded.get(folded) ??
    requirements().get(folded) ??
    (number === undefined ? undefined : numbers().get(number)) ??
    (control === undefined
      ? undefined
      : (sectionIds().folded.get(control) ?? blockIds().folded.get(control))) ??
    headings().exact.get(folded) ??
    headings().keys.get(nameKey(value)) ??
    quoted() ??
    []
  );
}

/** The sections with exactly this heading. `whole` goes first: it is the heading with the word that `value` is without. What stands before the first section has the document's title, which is no heading: `url` in the URL Standard is the class. */
function findHeading(index: AddressIndex, value: string, whole: string | undefined): Place[] {
  const { exact, keys } = index.headings();
  const named = whole && (exact.get(fold(whole)) ?? keys.get(nameKey(whole)));
  const found = named || (exact.get(fold(value)) ?? []);
  return found.filter(({ section }) => section.role !== 'front');
}

/**
 * Every place an address names, in document order: sections, or blocks inside one. Empty when it names none, and then `nearestSections()` has candidates.
 *
 * A repeated heading, and an MCP number, which starts again on each page, give all of their places.
 */
export function findAddress(index: AddressIndex, locator: Locator): Place[] {
  if (locator.alternatives) {
    for (const value of [locator.value, ...locator.alternatives]) {
      const places = findAddress(index, { kind: 'number', value });
      if (places.length > 0) return places;
    }
    return [];
  }
  switch (locator.kind) {
    case 'page':
      return findPages(index, locator.value);
    case 'line':
      return findLines(index, locator.value);
    case 'example':
      return findExample(index, locator.value);
    case 'number':
    case 'anchor':
    case 'control':
    case 'criterion':
    case 'requirement':
    case 'text': {
      const value = locator.value.replace(/^#/, '');
      const byId = index.sectionIds().exact.get(value);
      // The name of a page goes before an anchor or a heading of the same words, which any page can have.
      const onPage = findOnPage(index, value);
      if (onPage.length > 0) return onPage;
      // Words are a heading before they are an anchor, which only one of several sections with that heading has.
      const headed = locator.kind === 'text' ? findHeading(index, value, locator.heading) : [];
      if (headed.length > 0) return headed;
      if (byId) return byId;
      // `#example-42` is the example with its code, as `example 42` is.
      const example = /^example-(\d+)$/i.exec(value)?.[1];
      const printed = example === undefined ? [] : findExample(index, example);
      return printed.length > 0 ? printed : findText(index, value);
    }
    default:
      return locator.kind satisfies never;
  }
}

const NEAREST = 5;

/** How far apart two parts of a number are. A letter and a digit are further apart than any two digits. */
function distance(a: string, b: string): number {
  const [left, right] = [a, b].map((part) =>
    /^\d+$/.test(part) ? Number(part) : 100_000 + (part.codePointAt(0) ?? 0),
  );
  return Math.abs((left ?? 0) - (right ?? 0));
}

/** The sections beside a number that doesn't exist: those one level under its longest beginning that does, closest first, then that beginning itself. */
function besideNumber(index: AddressIndex, wanted: readonly string[]): ParsedSection[] {
  const all = index.parts();
  const startsWith = (parts: readonly string[], length: number) =>
    parts.length >= length && wanted.slice(0, length).every((part, i) => parts[i] === part);
  for (let length = wanted.length; length >= 0; length--) {
    const itself = all.filter(({ parts }) => parts.length === length && startsWith(parts, length));
    // `15.6` can be there when nothing is numbered `15`.
    const isEmpty = !all.some(
      ({ parts }) => parts.length === length + 1 && startsWith(parts, length),
    );
    if (itself.length === 0 && (length === wanted.length || isEmpty)) continue;
    if (length === wanted.length) return itself.map(({ section }) => section);
    const target = wanted[length] ?? '';
    const beside = all
      .filter(({ parts }) => parts.length === length + 1 && startsWith(parts, length))
      .toSorted(
        (a, b) => distance(a.parts[length] ?? '', target) - distance(b.parts[length] ?? '', target),
      );
    if (length === 0 && beside.length === 0) return [];
    return [...beside.slice(0, NEAREST - 1), ...itself, ...beside.slice(NEAREST - 1)].map(
      ({ section }) => section,
    );
  }
  return [];
}

/**
 * Up to five sections close to an address that names none: beside the numbers in it, then by the most whole words shared with the heading. They are candidates to list and never text to read in its place.
 */
export function nearestSections(index: AddressIndex, locator: Locator): ParsedSection[] {
  const { value } = locator;
  if (locator.kind === 'page' || locator.kind === 'line' || locator.kind === 'example') return [];
  const control = controlId(value)?.replace(/_.*$/, '');
  const whole = control ?? numberKey(value);
  // `15.6.4 and §9.2` holds two numbers that exist.
  const numbers =
    whole === undefined
      ? (value.match(/(?<![\w.])(?:[A-Z]|\d+)(?:\.\d+)+(?![\w])/g) ?? []).map(numberKey)
      : [whole];
  const near = new Set<ParsedSection>();
  const lists = numbers.flatMap((number) =>
    number === undefined ? [] : [besideNumber(index, number.split(/[-.]/))],
  );
  // One from each list in turn, so that every number of the text is shown.
  for (let i = 0; i < NEAREST; i++) {
    for (const list of lists) {
      const section = list[i];
      if (section) near.add(section);
    }
  }

  const words = new Set(contentWords(value));
  if (near.size < NEAREST && whole === undefined && words.size > 0) {
    const ranked = index
      .headingWords()
      .map(({ section, words: held }) => ({
        section,
        size: held.size,
        shared: words.intersection(held).size,
      }))
      .filter(({ shared }) => shared > 0)
      .toSorted((a, b) => b.shared - a.shared || a.size - b.size);
    for (const { section } of ranked) {
      if (near.size === NEAREST) break;
      near.add(section);
    }
  }
  return [...near].slice(0, NEAREST);
}

/**
 * The block at `first` with the list it introduces: the items after it, past any note, when it ends in a colon or the items are steps of an algorithm. Terms with their descriptions after a colon are such a list too. A block that introduces nothing comes back alone.
 */
export function blockRun({ blocks }: ParsedSection, first: number): BlockRange {
  const alone = { first, end: first + 1 };
  const block = blocks[first];
  if (!block) return alone;
  const depthAt = (at: number) => blocks[at]?.depth ?? (blocks[at]?.kind === 'list_item' ? 1 : 0);
  const isNote = (at: number) => blocks[at]?.kind === 'note' || blocks[at]?.informative === true;
  const isTerm = (at: number) => block.kind !== 'definition' && blocks[at]?.kind === 'definition';
  const isInside = (at: number) => depthAt(at) > depthAt(first) || isTerm(at);

  let at = first + 1;
  while (isNote(at) && !isInside(at)) at++;
  const item = blocks[at];
  if (!isTerm(at) && (item?.kind !== 'list_item' || !isInside(at))) return alone;
  if (!block.text.trimEnd().endsWith(':') && item?.algorithm !== true) return alone;

  let end = at;
  while (at < blocks.length) {
    if (isInside(at)) end = at + 1;
    // Code and notes between two items belong to the list. Anything else ends it.
    else if (!isNote(at) && blocks[at]?.kind !== 'code') break;
    at++;
  }
  return { first, end };
}

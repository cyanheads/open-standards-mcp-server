/**
 * @fileoverview Lists what a parsed document requires, counts what that list leaves out, and collects the terms the document defines.
 * @module src/domain/statements
 */

import { findKeywords, type KeywordMatch, keywordRule, strictest } from './keywords.js';
import type {
  Block,
  Definition,
  ParsedDocument,
  ParsedSection,
  RequirementStrength,
  SectionRole,
  Statement,
} from './model.js';
import { splitSentences } from './sentences.js';
import { termKey } from './text.js';

/** Why some requirement text isn't in the list. Each has its own unit of count. */
export type NotListedReason =
  /** Steps of an algorithm that hold no keyword. */
  | 'algorithm_steps'
  /** Keyword sentences in sections, notes, and examples marked informative. */
  | 'informative_text'
  /** Code blocks that hold a keyword. */
  | 'code_blocks'
  /** Lowercase keywords that the document's convention doesn't count. */
  | 'lowercase_keywords'
  /** Conformance requirements and keyword sentences outside WCAG's success criteria. */
  | 'conformance_rules'
  /** Withdrawn sections, and keyword sentences the publisher struck out. */
  | 'withdrawn'
  /** Keyword sentences in an appendix that repeats the text. */
  | 'repeated_in_appendix'
  /** Keyword sentences about the keywords themselves, and in contents, references, acknowledgements, and legal notices. */
  | 'surrounding_text'
  /** Pages. `extractStatements()` never gives this one: whoever read the document knows which pages are missing. */
  | 'unread_pages';

export interface NotListed {
  count: number;
  reason: NotListedReason;
  /** `ParsedSection.id` of each section concerned, in document order. */
  sections: string[];
}

export interface DocumentStatements {
  /** Every counted keyword of the sections that were read is in a statement or in one of these. */
  notListed: NotListed[];
  /** Document order. */
  statements: Statement[];
}

/** One keyword, and whether the author tagged it. */
interface Keyword extends Pick<KeywordMatch, 'text' | 'strength'> {
  tagged: boolean;
}

/** A part of a block that is read by itself: a sentence, a term, or a sentence in a table cell. */
interface Unit {
  /** The term or the cells it depends on. */
  context: string[];
  end: number;
  /** Set on a row that a column headed by a keyword marks: the unit is then the row's first cell. */
  given?: KeywordMatch;
  start: number;
}

/** A statement before its section has been read to the end. */
interface Draft {
  block: Block;
  context: string[];
  end: number;
  keywords: Keyword[];
  /** Start of the block's last sentence, when the draft ends with it. */
  lastSentence?: number;
  /** The items after the last sentence state it in full, so that it isn't listed by itself. */
  passedOn: boolean;
  requirement?: { id: string; control: boolean };
  start: number;
  strength: RequirementStrength;
}

/** A sentence that runs into what follows it. */
interface Opening {
  /** Where the keyword it passes on is listed until an item takes it. */
  draft: Draft | undefined;
  /** What the items after it are asked for. */
  passes: Keyword | undefined;
  text: string;
}

/** One level of a nested list, while its section is read. */
interface Level {
  /** The list item that the blocks of this level belong to. */
  item?: Opening | undefined;
  last?: Opening | undefined;
  rank: number;
}

/** Sections whose text is about the document. A rule can stand in `changes`, and in `front` when that isn't a title page. */
const SURROUNDING: ReadonlySet<SectionRole> = new Set([
  'toc',
  'references',
  'boilerplate',
  'acknowledgements',
]);

/** Ends with a colon, or runs straight into the list. */
const isOpen = (sentence: string) => !/[.!?]["')\]’”]*$/.test(sentence);

/** "Given an OPTIONAL separator:" describes a word of the sentence and says nothing of the items. "The following OPTIONAL features:" does. */
const describesANoun = (sentence: string, keyword: KeywordMatch) =>
  /^(?:NOT )?(?:REQUIRED|RECOMMENDED|OPTIONAL)$/i.test(keyword.text) &&
  /(?:^|\s)(?:an?|the|its|any|each|some|all|this|that|these|other)\s$/i.test(
    sentence.slice(Math.max(0, keyword.start - 8), keyword.start),
  );

const sentencesOf = (text: string, offset: number, context: string[]): Unit[] =>
  splitSentences(text).map(([start, end]) => ({
    start: offset + start,
    end: offset + end,
    context,
  }));

/** A definition's terms are read one by one, and its description depends on them. */
function definitionUnits(block: Block): Unit[] {
  const units: Unit[] = [];
  let at = 0;
  for (const term of block.terms ?? []) {
    const end = at + term.length;
    if (!block.text.startsWith(term, at) || block.text[end] !== '\n') break;
    units.push({ start: at, end, context: [] });
    at = end + 1;
  }
  const terms = at > 0 ? [block.text.slice(0, at - 1)] : [];
  return [...units, ...sentencesOf(block.text.slice(at), at, terms)];
}

/** Finds the keywords of a text that count in its document. */
type KeywordFinder = (text: string) => KeywordMatch[];

/**
 * The sentences of each cell. A cell depends on its row's first cell and on its column's header. An empty first cell is covered by the one above it.
 *
 * Under a header that is nothing but a keyword, each mark says what the row's first cell asks for, as in RFC 9293's table of requirements.
 */
function tableUnits(block: Block, find: KeywordFinder): Unit[] {
  const units: Unit[] = [];
  const headers: string[] = [];
  const headerUnits = new Map<number, Unit>();
  const givenBy = new Map<number, KeywordMatch>();
  const marked = new Set<Unit>();
  let first = { text: '', start: 0, end: 0 };
  let at = 0;
  for (const [r, row] of block.text.split('\n').entries()) {
    const isHeader = r < (block.headerRows ?? 0);
    for (const [c, cell] of row.split('\t').entries()) {
      const start = at;
      at += cell.length + 1;
      if (cell.trim() === '') continue;
      const header = headers[c];
      if (isHeader) {
        headers[c] = cell;
        givenBy.delete(c);
        const own = sentencesOf(cell, start, []);
        const [keyword] = find(cell);
        if (keyword?.text === cell && own[0] !== undefined) {
          givenBy.set(c, keyword);
          headerUnits.set(c, own[0]);
        }
        units.push(...own);
        continue;
      }
      if (c === 0) first = { text: cell, start, end: start + cell.length };
      const above = header === undefined ? [] : [header];
      const given = givenBy.get(c);
      if (given !== undefined && c > 0 && find(cell).length === 0) {
        units.push({ start: first.start, end: first.end, context: above, given });
        const unit = headerUnits.get(c);
        if (unit !== undefined) marked.add(unit);
      } else {
        const context = c === 0 || first.text === '' ? above : [first.text, ...above];
        units.push(...sentencesOf(cell, start, context));
      }
    }
  }
  return units.filter((unit) => !marked.has(unit));
}

function unitsOf(block: Block, find: KeywordFinder): Unit[] {
  if (block.kind === 'table') return tableUnits(block, find);
  if (block.kind === 'definition') return definitionUnits(block);
  return sentencesOf(block.text, 0, []);
}

/** Offsets of the text between two `~~`, which is how struck text is written. */
function struckRanges(text: string): [start: number, end: number][] {
  const ranges: [number, number][] = [];
  let open: number | undefined;
  for (const { index } of text.matchAll(/(?<!~)~~(?!~)/g)) {
    if (open !== undefined && /\S/.test(text[index - 1] ?? ' ')) {
      ranges.push([open, index]);
      open = undefined;
    } else if (/\S/.test(text[index + 2] ?? ' ')) open = index;
  }
  return ranges;
}

/** Where a block says how the keywords are to be read. */
function conventionRange(
  block: Block,
  quote: string | undefined,
): [start: number, end: number] | undefined {
  const whole: [number, number] = [0, block.text.length];
  // `MUST` as a term of a definition list is the word being defined.
  if (block.kind === 'definition') {
    const term = block.terms?.[0] ?? '';
    const [keyword] = findKeywords(term);
    const isWord = keyword !== undefined && keyword.end - keyword.start === term.length;
    // `required` is a value of an enumeration in WebAuthn, beside `preferred`.
    if (isWord && (keyword.upper || !/^(?:optional|recommended|required)$/i.test(term)))
      return whole;
  }
  if (quote === undefined || quote === '') return;
  const at = block.text.indexOf(quote);
  if (at !== -1) return block.kind === 'definition' ? whole : [at, at + quote.length];
  // A quote of several blocks. A cell or an item of a word or two can be in it by chance, unless it is a keyword in quotation marks with its meaning in the next block (RFC 1122 § 1.3.2).
  const isTelling =
    /\S\s+\S+\s+\S+\s+\S/.test(block.text) || /^["“][A-Z]+(?: NOT)?["”]$/.test(block.text);
  return isTelling && quote.includes(block.text) ? whole : undefined;
}

type Range = readonly [start: number, end: number];

const isIn = (offset: number, [start, end]: Range) => offset >= start && offset < end;

/** Whether an offset is in one of some ranges, which are in order and apart. The answer is found by halving, since a block can have as many ranges as sentences. */
function coverOf(ranges: readonly Range[]): (offset: number) => boolean {
  return (offset) => {
    let low = 0;
    let high = ranges.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((ranges[middle]?.[1] ?? 0) <= offset) low = middle + 1;
      else high = middle;
    }
    return offset >= (ranges[low]?.[0] ?? Number.POSITIVE_INFINITY);
  };
}

/** Reads the sections of one document, and keeps the counts. */
class Extraction {
  readonly #counts = new Map<NotListedReason, { count: number; sections: Set<string> }>();
  readonly #document: ParsedDocument;
  readonly #sections: ReadonlyMap<string, ParsedSection>;
  readonly #isCounted: (keyword: KeywordMatch) => boolean;
  readonly #hasCriteria: boolean;
  /** A document with a table of contents opens with a title page. RFC 680 has neither, and rules above its first heading. */
  readonly #hasTitlePage: boolean;

  constructor(document: ParsedDocument) {
    this.#document = document;
    this.#sections = new Map(document.sections.map((section) => [section.id, section]));
    this.#isCounted = keywordRule(document.convention);
    this.#hasCriteria = document.sections.some((s) => s.conformanceLevel !== undefined);
    this.#hasTitlePage = document.sections.some(({ role }) => role === 'toc');
  }

  readonly #find: KeywordFinder = (text) => findKeywords(text).filter(this.#isCounted);

  notListed(): NotListed[] {
    return [...this.#counts].map(([reason, { count, sections }]) => ({
      reason,
      count,
      sections: [...sections],
    }));
  }

  read(section: ParsedSection): Statement[] {
    if (section.withdrawn) {
      this.#count('withdrawn', section, 1);
      return [];
    }
    if (section.conformanceLevel !== undefined) return this.#criterion(section);
    if (this.#hasCriteria) {
      this.#conformanceRules(section);
      return [];
    }
    return this.#statements(section);
  }

  #count(reason: NotListedReason, section: ParsedSection, count: number): void {
    if (count === 0) return;
    const kept = this.#counts.get(reason) ?? { count: 0, sections: new Set<string>() };
    kept.count += count;
    kept.sections.add(section.id);
    this.#counts.set(reason, kept);
  }

  /** Why a block gives no statement. */
  #unlisted(section: ParsedSection, block: Block): NotListedReason | undefined {
    if (section.role === 'back-index') return 'repeated_in_appendix';
    const isExample = block.label === 'example' || block.label === 'counter-example';
    if (section.informative || block.informative || isExample) return 'informative_text';
    if (SURROUNDING.has(section.role)) return 'surrounding_text';
    if (section.role === 'front' && this.#hasTitlePage) return 'surrounding_text';
    return block.kind === 'code' ? 'code_blocks' : undefined;
  }

  /** Counts the keyword sentences of a block that gives none. */
  #countBlock(reason: NotListedReason, section: ParsedSection, block: Block): void {
    if (block.kind === 'code') {
      this.#count(reason, section, this.#find(block.text).length > 0 ? 1 : 0);
      return;
    }
    const hasKeyword = ({ start, end, given }: Unit) =>
      given !== undefined || this.#find(block.text.slice(start, end)).length > 0;
    const units = unitsOf(block, this.#find).filter(hasKeyword);
    const range = units.length > 0 && conventionRange(block, this.#document.convention?.quote);
    const about = range ? units.filter(({ start }) => isIn(start, range)).length : 0;
    this.#count('surrounding_text', section, about);
    this.#count(reason, section, units.length - about);
  }

  /** WCAG: the whole normative text of a success criterion. */
  #criterion(section: ParsedSection): Statement[] {
    const text: string[] = [];
    for (const block of section.blocks) {
      const reason = this.#unlisted(section, block);
      if (reason === undefined) text.push(block.text);
      else this.#countBlock(reason, section, block);
    }
    return [
      {
        text: text.join('\n'),
        context: [],
        keywords: [],
        strength: 'must',
        basis: 'success_criterion',
        sectionId: section.id,
        ...(section.number !== undefined && { requirementId: section.number }),
      },
    ];
  }

  /** WCAG 2.1 and later give each conformance requirement a section. WCAG 2.0 numbers its five in one. */
  #conformanceRules(section: ParsedSection): void {
    const isRules = (s: ParsedSection | undefined) =>
      s !== undefined && /^conformance requirements$/i.test(s.heading) && !s.informative;
    const listed: Block[] = [];
    for (const block of section.blocks) {
      const reason = this.#unlisted(section, block);
      if (reason === undefined) listed.push(block);
      else this.#countBlock(reason, section, block);
    }
    if (isRules(this.#sections.get(section.parent ?? ''))) {
      this.#count('conformance_rules', section, 1);
    } else if (isRules(section)) {
      const numbered = listed.filter(({ text, depth }) => !depth && /^\d+\.\s/.test(text));
      this.#count('conformance_rules', section, numbered.length);
    } else for (const block of listed) this.#countBlock('conformance_rules', section, block);
  }

  #statements(section: ParsedSection): Statement[] {
    const drafts: Draft[] = [];
    const levels: Level[] = [];
    for (const block of section.blocks) {
      const reason = this.#unlisted(section, block);
      if (reason !== undefined) this.#countBlock(reason, section, block);
      // What stands beside the text doesn't come between an introduction and its list.
      if (block.kind === 'note' && reason !== undefined) continue;

      // A definition list is half a level: its descriptions can hold lists.
      const rank = 2 * (block.depth ?? 0) + (block.kind === 'definition' ? 1 : 0);
      while ((levels.at(-1)?.rank ?? -1) > rank) levels.pop();
      const beside = levels.at(-1)?.rank === rank ? levels.pop() : undefined;
      const above = levels.at(-1)?.last;
      const isItem = block.kind === 'list_item';
      const context = levels.flatMap(({ item, last }) =>
        [item === last ? undefined : item, last].flatMap((opening) => opening?.text ?? []),
      );
      // Runs into a definition list only with a colon: a term is no end of a sentence.
      if (block.kind === 'definition' && above !== undefined && !/:$/.test(above.text)) {
        context.pop();
      }
      const owner = isItem || block.kind === 'definition' ? undefined : beside?.item;
      if (owner !== undefined) context.push(owner.text);

      let last: Opening | undefined;
      if (reason === undefined) {
        const read = this.#readBlock(section, block, context, isItem ? above : undefined);
        drafts.push(...read.drafts);
        last = read.opening;
      }
      levels.push({ rank, last, item: isItem ? last : owner });
    }
    return drafts.flatMap((draft) => this.#finish(section, draft));
  }

  /** The drafts of one block, and its last sentence when that runs into a list. */
  #readBlock(
    section: ParsedSection,
    block: Block,
    context: string[],
    introduction: Opening | undefined,
  ): { drafts: Draft[]; opening: Opening | undefined } {
    const { text } = block;
    const units = unitsOf(block, this.#find);
    const lastUnit = units.at(-1);
    const drafts = this.#numbered(block, context, introduction);
    const isNumbered = coverOf(drafts.map(({ start, end }) => [start, end]));
    const isStruck = coverOf(text.includes('~~') ? struckRanges(text) : []);
    const tags = new Map<string, number>();
    for (const tag of block.keywords ?? []) tags.set(tag, (tags.get(tag) ?? 0) + 1);

    /** The sentences before the first one with a keyword of its own. */
    let leading = 0;
    let lastKeywords: (KeywordMatch & Keyword)[] = [];
    let lastDraft: Draft | undefined;
    let ownDrafts = 0;
    let lowercase = 0;
    let convention: ReturnType<typeof conventionRange> | null = null;
    for (const [i, unit] of units.entries()) {
      const sentence = text.slice(unit.start, unit.end);
      const found = unit.given === undefined ? findKeywords(sentence) : [unit.given];
      const keywords: (KeywordMatch & Keyword)[] = [];
      for (const match of found) {
        const tag = [match.text, match.text.replace(/ .*/, '')].find((t) => tags.get(t));
        if (tag !== undefined) tags.set(tag, (tags.get(tag) ?? 0) - 1);
        if (tag !== undefined || this.#isCounted(match))
          keywords.push({ ...match, tagged: tag !== undefined });
        else lowercase++;
      }
      if (keywords.length > 0 && convention === null) {
        convention = conventionRange(block, this.#document.convention?.quote);
      }
      if (keywords.length > 0 && convention && isIn(unit.start, convention)) {
        this.#count('surrounding_text', section, 1);
        continue;
      }
      const standing = keywords.filter(({ start }) => !isStruck(unit.start + start));
      if (standing.length < keywords.length) this.#count('withdrawn', section, 1);
      const own = standing.filter(({ start }) => !isNumbered(unit.start + start));
      if (keywords.length === 0 && leading === i) leading++;
      const strength = strictest(own.map((keyword) => keyword.strength));
      if (strength === undefined) continue;
      ownDrafts++;
      const draft: Draft = {
        block,
        start: unit.start,
        end: unit.end,
        context: [...context, ...unit.context],
        keywords: own,
        strength,
        passedOn: false,
      };
      drafts.push(draft);
      if (unit === lastUnit) {
        lastKeywords = own;
        lastDraft = draft;
      }
    }
    this.#count('lowercase_keywords', section, lowercase);
    if (block.algorithm && ownDrafts === 0) this.#count('algorithm_steps', section, 1);

    const inherited =
      block.algorithm || block.requirements !== undefined || leading === 0
        ? undefined
        : introduction?.passes;
    const [firstUnit] = units;
    const lastLeading = units[leading - 1];
    if (inherited && introduction?.draft && firstUnit && lastLeading) {
      introduction.draft.passedOn = true;
      const draft: Draft = {
        block,
        start: firstUnit.start,
        end: lastLeading.end,
        context,
        keywords: [inherited],
        strength: inherited.strength,
        passedOn: false,
        ...(lastLeading === lastUnit && { lastSentence: lastLeading.start }),
      };
      drafts.push(draft);
      if (lastLeading === lastUnit) lastDraft = draft;
    }
    drafts.sort((a, b) => a.start - b.start);

    const sentence = lastUnit && text.slice(lastUnit.start, lastUnit.end);
    if (sentence === undefined || block.kind === 'table' || !isOpen(sentence)) {
      return { drafts, opening: undefined };
    }
    const governing = lastKeywords.at(-1);
    let passes: Keyword | undefined;
    if (governing === undefined) passes = lastLeading === lastUnit ? inherited : undefined;
    else if (!describesANoun(sentence, governing)) passes = governing;
    const root = drafts.find(({ requirement }) => requirement?.control && !block.depth);
    return { drafts, opening: { text: sentence, passes, draft: lastDraft ?? root } };
  }

  /** The requirements the publisher numbered in a block. One whose id is an address of the block is a part of a control. */
  #numbered(block: Block, context: string[], introduction: Opening | undefined): Draft[] {
    let from = 0;
    return (block.requirements ?? []).map(({ id, text }) => {
      const start = Math.max(0, block.text.indexOf(text, from));
      const end = start + text.length;
      from = end;
      const control = block.ids?.includes(id) ?? false;
      // "The organization:" is a statement part of its own, and every item of it says the rest.
      if (control && introduction?.draft?.requirement?.control && !introduction.draft.block.depth) {
        introduction.draft.passedOn = true;
      }
      const keywords = control
        ? []
        : this.#find(text).map((match) => ({ ...match, tagged: false }));
      return {
        block,
        start,
        end,
        context,
        keywords,
        strength: strictest(keywords.map(({ strength }) => strength)) ?? 'must',
        passedOn: false,
        requirement: { id, control },
      };
    });
  }

  #finish(section: ParsedSection, draft: Draft): Statement[] {
    const { block, start, requirement } = draft;
    let { end, keywords, strength } = draft;
    if (draft.passedOn) {
      if (draft.lastSentence !== undefined && draft.lastSentence > start) {
        // The sentences before an item's own introduction are still the item's.
        end = draft.lastSentence;
      } else {
        // "MUST NOT be aliased, and MAY be used in the following": the items took only the last keyword.
        keywords = keywords.slice(0, -1);
        const rest = strictest(keywords.map((keyword) => keyword.strength));
        if (rest === undefined) return [];
        strength = rest;
      }
    }
    const basis = requirement
      ? requirement.control
        ? 'control'
        : 'numbered'
      : keywords.some(({ tagged }) => tagged)
        ? 'marked'
        : this.#document.convention
          ? 'keyword'
          : 'undeclared';
    return [
      {
        text: block.text.slice(start, end).trimEnd(),
        context: draft.context,
        keywords: keywords.map(({ text }) => text),
        strength,
        basis,
        sectionId: section.id,
        ...(requirement && { requirementId: requirement.id }),
        ...(block.anchor !== undefined && { anchor: block.anchor }),
        ...(block.page !== undefined && { page: block.page }),
      },
    ];
  }
}

/**
 * Every requirement the given sections state, and counts of what this method can't list. The sections default to the whole document. An introduction and its list are always in one section, so a selection gives the same statements as the whole.
 *
 * Headings are not read for keywords.
 */
export function extractStatements(
  document: ParsedDocument,
  sections: readonly ParsedSection[] = document.sections,
): DocumentStatements {
  const extraction = new Extraction(document);
  const statements = sections.flatMap((section) => extraction.read(section));
  return { statements, notListed: extraction.notListed() };
}

/** A heading over the terms a document defines. "Header Field Definitions" and "RR Definitions" stand over something else, and their definition lists hold fields and parameters. */
export const TERMINOLOGY =
  /\b(?:terminology|glossary|terms|term definitions)\b|^(?:(?:[\w-]+,? and|basic|common|general|key) )?definitions(?:$|[,:(]| and | for )/i;

/**
 * What a document defines, for the `definitions` table: each term its author marked, in any section, and each term described in a definition list under a terminology heading. Terms that share a description each get a row.
 *
 * A term that is both marked and listed in one block is one row, `marked`. Contents, references, legal notices, and indexes define nothing.
 */
export function documentDefinitions(document: ParsedDocument): Definition[] {
  const definitions: Definition[] = [];
  const terminology = new Set<string>();
  for (const section of document.sections) {
    const isTerminology =
      TERMINOLOGY.test(section.heading) ||
      (section.parent !== undefined && terminology.has(section.parent));
    if (isTerminology) terminology.add(section.id);
    if (SURROUNDING.has(section.role) || section.role === 'back-index') continue;
    const [page = ''] = section.url.split('#', 1);
    for (const block of section.blocks) {
      const add = (term: string, id: string | undefined, basis: Definition['basis']) => {
        const anchor = id ?? block.anchor;
        definitions.push({
          term,
          basis,
          text: block.text,
          entryId: document.entryId,
          sectionId: section.id,
          heading: section.heading,
          url: anchor === undefined ? section.url : `${page}#${anchor}`,
          ...(anchor !== undefined && { anchor }),
        });
      };
      const marked = new Set<string>();
      for (const { term, id } of block.defines ?? []) {
        marked.add(termKey(term));
        add(term, id, 'marked');
      }
      if (!isTerminology) continue;
      for (const term of block.terms ?? []) {
        if (!marked.has(termKey(term))) add(term, undefined, 'terminology_section');
      }
    }
  }
  return definitions;
}

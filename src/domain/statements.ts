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

/** One thing that a count of `NotListed` stands for. */
export interface LeftOut {
  reason: NotListedReason;
  sectionId: string;
  /** Its words, with what introduces it. A sentence with two lowercase keywords is there for each. */
  text: string;
}

export interface DocumentStatements {
  /** Every counted keyword of the sections that were read is in a statement or in one of these. `countLeftOut()` counts them. */
  leftOut: LeftOut[];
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

/** What a section says, under its heading: in some of its blocks, or in all of them. */
const textOf = ({ blocks, heading }: ParsedSection, some: readonly Block[] = blocks) =>
  [heading, ...some.map(({ text }) => text)].join('\n');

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

/** Reads the sections of one document, and keeps what it can't list. */
class Extraction {
  /** What gives no statement, in the order it is read. */
  readonly leftOut: LeftOut[] = [];
  readonly #document: ParsedDocument;
  readonly #declarations: ReadonlySet<string> | undefined;
  readonly #sections: ReadonlyMap<string, ParsedSection>;
  readonly #isCounted: (keyword: KeywordMatch) => boolean;
  readonly #hasCriteria: boolean;
  /** A document with a table of contents opens with a title page. RFC 680 has neither, and rules above its first heading. */
  readonly #hasTitlePage: boolean;

  constructor(document: ParsedDocument) {
    this.#document = document;
    if (document.convention?.words)
      this.#declarations = new Set(document.convention.quote.split('\n'));
    this.#sections = new Map(document.sections.map((section) => [section.id, section]));
    this.#isCounted = keywordRule(document.convention);
    this.#hasCriteria = document.sections.some((s) => s.conformanceLevel !== undefined);
    this.#hasTitlePage = document.sections.some(({ role }) => role === 'toc');
  }

  readonly #find: KeywordFinder = (text) => findKeywords(text).filter(this.#isCounted);

  read(section: ParsedSection): Statement[] {
    if (section.withdrawn) {
      this.#leaveOut('withdrawn', section, [textOf(section)]);
      return [];
    }
    if (section.conformanceLevel !== undefined) return this.#criterion(section);
    if (this.#hasCriteria) {
      this.#conformanceRules(section);
      return [];
    }
    return this.#statements(section);
  }

  #leaveOut(reason: NotListedReason, { id }: ParsedSection, texts: readonly string[]): void {
    for (const text of texts) this.leftOut.push({ reason, sectionId: id, text });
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

  /** Leaves out the keyword sentences of a block that gives no statement. */
  #leaveOutBlock(reason: NotListedReason, section: ParsedSection, block: Block): void {
    if (block.kind === 'code') {
      if (this.#find(block.text).length > 0) this.#leaveOut(reason, section, [block.text]);
      return;
    }
    const hasKeyword = ({ start, end, given }: Unit) =>
      given !== undefined || this.#find(block.text.slice(start, end)).length > 0;
    const units = unitsOf(block, this.#find).filter(hasKeyword);
    const range = units.length > 0 && conventionRange(block, this.#document.convention?.quote);
    for (const { context, end, start } of units) {
      const isAbout = range && isIn(start, range);
      const text = [...context, block.text.slice(start, end)].join('\n');
      this.#leaveOut(isAbout ? 'surrounding_text' : reason, section, [text]);
    }
  }

  /** WCAG: the whole normative text of a success criterion. */
  #criterion(section: ParsedSection): Statement[] {
    const text: string[] = [];
    for (const block of section.blocks) {
      const reason = this.#unlisted(section, block);
      if (reason === undefined) text.push(block.text);
      else this.#leaveOutBlock(reason, section, block);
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
      else this.#leaveOutBlock(reason, section, block);
    }
    if (isRules(this.#sections.get(section.parent ?? ''))) {
      this.#leaveOut('conformance_rules', section, [textOf(section, listed)]);
    } else if (isRules(section)) {
      const starts = listed.flatMap(({ text, depth }, i) =>
        !depth && /^\d+\.\s/.test(text) ? i : [],
      );
      const rules = starts.map((start, k) => textOf(section, listed.slice(start, starts[k + 1])));
      this.#leaveOut('conformance_rules', section, rules);
    } else for (const block of listed) this.#leaveOutBlock('conformance_rules', section, block);
  }

  #statements(section: ParsedSection): Statement[] {
    const drafts: Draft[] = [];
    const levels: Level[] = [];
    for (const block of section.blocks) {
      const reason = this.#unlisted(section, block);
      if (reason !== undefined) this.#leaveOutBlock(reason, section, block);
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
    let convention: ReturnType<typeof conventionRange> | null = null;
    const declared = this.#declarations;
    const rows: Range[] = [];
    if (declared && block.kind === 'table') {
      let offset = 0;
      for (const row of block.text.split('\n')) {
        if (declared.has(row)) rows.push([offset, offset + row.length]);
        offset += row.length + 1;
      }
    }
    const isDeclaration = coverOf(rows);
    for (const [i, unit] of units.entries()) {
      const sentence = text.slice(unit.start, unit.end);
      const whole = () => [...context, ...unit.context, sentence].join('\n');
      const found = unit.given === undefined ? findKeywords(sentence) : [unit.given];
      const keywords: (KeywordMatch & Keyword)[] = [];
      for (const match of found) {
        const tag = [match.text, match.text.replace(/ .*/, '')].find((t) => tags.get(t));
        if (tag !== undefined) tags.set(tag, (tags.get(tag) ?? 0) - 1);
        if (tag !== undefined || this.#isCounted(match))
          keywords.push({ ...match, tagged: tag !== undefined });
        else this.#leaveOut('lowercase_keywords', section, [whole()]);
      }
      if (keywords.length > 0 && convention === null) {
        convention = conventionRange(block, this.#document.convention?.quote);
      }
      if (
        keywords.length > 0 &&
        ((convention && isIn(unit.start, convention)) ||
          isDeclaration(unit.start) ||
          (declared &&
            (declared.has(sentence) ||
              /^note: (?:shall|should|must) may be coupled with not\b|\brequirements will be (?:clearly )?noted with [“"](?:shall|should|must)\b/i.test(
                sentence,
              ))))
      ) {
        this.#leaveOut('surrounding_text', section, [whole()]);
        continue;
      }
      const standing = keywords.filter(({ start }) => !isStruck(unit.start + start));
      if (standing.length < keywords.length) this.#leaveOut('withdrawn', section, [whole()]);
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
    if (block.algorithm && ownDrafts === 0) {
      this.#leaveOut('algorithm_steps', section, [[...context, text].join('\n')]);
    }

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
 * Every requirement a document states, and what this method can't list. An introduction and its list are always in one section, so what is said of a section doesn't depend on the others that are read.
 *
 * Headings are not read for keywords.
 */
export function extractStatements(document: ParsedDocument): DocumentStatements {
  const extraction = new Extraction(document);
  const statements = document.sections.flatMap((section) => extraction.read(section));
  return { statements, leftOut: extraction.leftOut };
}

/** Counts what isn't listed, by reason, in the order each first occurs. */
export function countLeftOut(leftOut: readonly LeftOut[]): NotListed[] {
  return [...Map.groupBy(leftOut, ({ reason }) => reason)].map(([reason, own]) => ({
    reason,
    count: own.length,
    sections: [...new Set(own.map(({ sectionId }) => sectionId))],
  }));
}

/** A heading over the terms a document defines. "Header Field Definitions" and "RR Definitions" stand over something else, and their definition lists hold fields and parameters. */
export const TERMINOLOGY =
  /\b(?:terminology|glossary|terms|term definitions)\b|^(?:(?:[\w-]+,? and|basic|common|general|key) )?definitions(?:$|[,:(]| and | for )/i;

const RFC2119_KEYWORD =
  /^(?:MUST|MUST NOT|REQUIRED|SHALL|SHALL NOT|SHOULD|SHOULD NOT|RECOMMENDED|NOT RECOMMENDED|MAY|OPTIONAL)$/;
const NON_TERM_PREFIX =
  /\b(?:notation|syntax|string|value|flag|header|parameter|field|status code|option|key ?word|character|expression|symbol|token|literal|phrase|message|error)\s+(?:of\s+)?$/i;
const SKIPPED_SENTENCE =
  /^(?:for example|e\.g\.|for instance|as an example)\b|\b(?:for example|e\.g\.|as defined in|in accordance with|defined in rfc|defined by \[|per \[|from \[)\b/i;
const BAD_TERM_CHAR = /[={}<>;:\\\n\t]|^[^a-zA-Z0-9]|[^a-zA-Z0-9)]$/;
const DEFINED_AFTER =
  /(?:"([^"\n]{2,60})"|“([^”\n]{2,60})”)(?:\s+\([A-Z][A-Za-z0-9-]{1,15}\))?\s+(?:(?:is|are)\s+(?:hereby\s+|also\s+)?defined\s+(?:as|to\s+be|here\s+as)|(?:specifically\s+)?means\b|refers\s+to\b)/gi;
const CONSIDERED_TERM =
  /\b(?:is|are)\s+considered\s+(?:to\s+be\s+)?(?:"([^"\n]{2,60})"|“([^”\n]{2,60})”)\s+(?:if|when)\b/gi;

/** Terms an RFC defines in running prose: `"term" is defined as / means / refers to`, or `is/are considered "term" if/when`. Excludes examples, quotations, formulas, and RFC 2119 keywords. */
export function extractInTextDefinitions(text: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const [start, end] of splitSentences(text)) {
    const sentence = text.slice(start, end).trim();
    if (sentence.length === 0) continue;
    if (
      (sentence.startsWith('"') && sentence.endsWith('"')) ||
      (sentence.startsWith('“') && sentence.endsWith('”'))
    ) {
      continue;
    }
    if (SKIPPED_SENTENCE.test(sentence)) continue;
    for (const pattern of [DEFINED_AFTER, CONSIDERED_TERM]) {
      for (const match of sentence.matchAll(pattern)) {
        const term = (match[1] ?? match[2] ?? '').trim();
        if (term.length < 2) continue;
        if (term.split(/\s+/).length > 6) continue;
        if (RFC2119_KEYWORD.test(term) || BAD_TERM_CHAR.test(term) || !/\p{L}/u.test(term)) {
          continue;
        }
        const before = sentence.slice(0, match.index);
        if (pattern === DEFINED_AFTER) {
          if (NON_TERM_PREFIX.test(before)) continue;
          const after = sentence.slice(match.index + match[0].length).trimStart();
          if (/^["“]/.test(after) && !/\bterm\s+$/i.test(before)) continue;
        }
        const key = termKey(term);
        if (seen.has(key)) continue;
        seen.add(key);
        found.push(term);
      }
    }
  }
  return found;
}

const NIST_ID = /^(?:FIPS\d|SP\d+-|CSF\d|AIRMF\d)/;

/** NIST PDF entries can continue in separately tagged lists, notes and citations, including numbered paragraphs within a list. Index the same words that the reader returns. */
export function nistDefinitionText(
  entryId: string,
  blocks: readonly Block[],
  index: number,
): string | undefined {
  const first = blocks[index];
  if (first?.page === undefined || first.kind !== 'definition' || !NIST_ID.test(entryId)) return;
  const lines = [first.text];
  for (let i = index + 1; i < blocks.length; i++) {
    const next = blocks[i];
    if (next?.algorithm) return;
    if (
      !next ||
      !(
        next.kind === 'list_item' ||
        next.kind === 'note' ||
        (next.kind === 'paragraph' &&
          /^(?:note\s*\d*[:.]|\([ivxlcdm]+\) |(?:source: )?\[.+\]$)/i.test(next.text))
      )
    )
      break;
    lines.push(next.text);
  }
  return lines.length > 1 ? lines.join('\n') : undefined;
}

/**
 * What a document defines, for the `definitions` table: each term its author marked, in any section, each term described in a definition list under a terminology heading, and terms an RFC defines in running text. Terms that share a description each get a row.
 *
 * A term that is both marked and listed in one block is one row, `marked`. Contents, references, legal notices, and indexes define nothing.
 */
export function documentDefinitions(document: ParsedDocument): Definition[] {
  const definitions: Definition[] = [];
  const terminology = new Set<string>();
  const isRfc = /^(?:RFC\d+|draft-)/i.test(document.entryId);
  for (const section of document.sections) {
    const isTerminology =
      section.terminology ||
      TERMINOLOGY.test(section.heading) ||
      (section.parent !== undefined && terminology.has(section.parent));
    if (isTerminology) terminology.add(section.id);
    if (SURROUNDING.has(section.role) || section.role === 'back-index') continue;
    const [page = ''] = section.url.split('#', 1);
    for (const [index, block] of section.blocks.entries()) {
      const add = (term: string, id: string | undefined, basis: Definition['basis']) => {
        const anchor = id ?? block.anchor;
        const fragment =
          anchor ??
          (block.page !== undefined && NIST_ID.test(document.entryId)
            ? `page=${block.page}`
            : undefined);
        definitions.push({
          term,
          basis,
          text: nistDefinitionText(document.entryId, section.blocks, index) ?? block.text,
          entryId: document.entryId,
          sectionId: section.id,
          heading: section.heading,
          url: fragment === undefined ? section.url : `${page}#${fragment}`,
          ...(anchor !== undefined && { anchor }),
        });
      };
      const seen = new Set<string>();
      for (const { term, id } of block.defines ?? []) {
        seen.add(termKey(term));
        add(term, id, 'marked');
      }
      if (isTerminology) {
        for (const term of block.terms ?? []) {
          const key = termKey(term);
          if (!seen.has(key)) {
            seen.add(key);
            add(term, undefined, 'terminology_section');
          }
        }
      }
      if (
        isRfc &&
        section.role === 'body' &&
        (block.kind === 'paragraph' || block.kind === 'list_item') &&
        !block.informative &&
        block.label === undefined
      ) {
        for (const term of extractInTextDefinitions(block.text)) {
          const key = termKey(term);
          if (!seen.has(key)) {
            seen.add(key);
            add(term, undefined, 'in_text');
          }
        }
      }
    }
  }
  return definitions;
}

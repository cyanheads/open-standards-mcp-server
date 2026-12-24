/**
 * @fileoverview Reads a page of an OASIS specification: its sections, the passages of MQTT that aren't rules, and the numbers MQTT gives its requirements.
 * @module src/services/sources/oasis/html
 */

import { findKeywords } from '../../../domain/keywords.js';
import type { Block, ParsedSection } from '../../../domain/model.js';
import { splitSentences } from '../../../domain/sentences.js';
import { TERMINOLOGY } from '../../../domain/statements.js';
import { nameKey } from '../../../domain/text.js';
import {
  type HtmlDocument,
  type HtmlPage,
  type Meaning,
  type Profile,
  readHtml,
} from '../shared/html-reader.js';
import { generatorOf } from '../shared/html-walk.js';
import { docbook } from '../shared/profiles/docbook.js';
import { respec } from '../shared/profiles/respec.js';
import { numberedSection, wordExport } from '../shared/profiles/word-export.js';
import { isOfficeExport, LEAD_ID, rewriteWordHtml } from '../shared/word-html.js';

/** MQTT sets these in bold above an indented passage. */
const ASIDE = /^non-?\s?normative (?:comment|example)s?[.:]?$/i;
const opensAside = (text: string) => ASIDE.test(text);

/** The specifications of OASIS's open projects, such as OSLC. They are cited by section number, and W3C's by anchor. */
const openProject: Profile = {
  ...respec,
  heading(printed) {
    const meaning = respec.heading(printed);
    if (meaning.as !== 'section' && !/^notices$/i.test(printed.text)) return meaning;
    const anchor = meaning.as === 'section' ? meaning.anchor : printed.element.id;
    return { ...numberedSection(printed), anchor };
  },
};

const HIGHLIGHT: Meaning = { as: 'keyword' };

/** MQTT's Appendix B repeats its requirements, and not always in the same words. */
const REPEATED_REQUIREMENTS = /^mandatory normative statements?\b/i;

/** A block's `keywords` are its highlighted pieces until `withRequirements()` has read them. */
const mqtt: Profile = {
  ...wordExport,
  element: (element, open) =>
    element.tag === 'mark' ? HIGHLIGHT : wordExport.element(element, open),
  heading(heading) {
    const meaning = wordExport.heading(heading);
    return meaning.as === 'section' && REPEATED_REQUIREMENTS.test(heading.heading)
      ? { ...meaning, role: 'back-index' }
      : meaning;
  },
};

/** `[MQTT-3.1.0-2]`. MQTT 5.0 prints `[MQTT-4.2-1]` for what its appendix calls `[MQTT-4.2.0-1]`, and MQTT 3.1.1 misprints three: `[MQTT-3.1.2.7]`, `[MQTT-3.3.1.-1]`, `[MQTT-3-8.3-4]`. */
const PRINTED_ID = /\[MQTT-(\d+)[.-](\d+)(?:[.-](\d+))?[.-]{1,2}(\d+)\]/g;

type Requirement = NonNullable<Block['requirements']>[number];

interface PrintedId {
  end: number;
  id: string;
  start: number;
}

const printedIds = (text: string): PrintedId[] =>
  Array.from(text.matchAll(PRINTED_ID), ({ 0: printed, 1: a, 2: b, 3: c, 4: number, index }) => ({
    id: `MQTT-${[a, b, c].filter((part) => part !== undefined).join('.')}-${number}`,
    start: index,
    end: index + printed.length,
  }));

interface Span {
  end: number;
  start: number;
}

/** Where the highlighted pieces of a block are in its text, in order. */
function highlightsOf({ keywords = [], text }: Block): Span[] {
  const spans: Span[] = [];
  let from = 0;
  for (const piece of keywords) {
    const start = text.indexOf(piece, from);
    if (start === -1) continue;
    from = start + piece.length;
    spans.push({ start, end: from });
  }
  return spans;
}

const ENDS_SENTENCE = /[.!?:]["”)]?(?:\s|$)/;
const hasKeyword = (text: string) => findKeywords(text).some(({ upper }) => upper);

/** The last sentence of a text, without the punctuation left over from what stands before it. */
function lastSentence(text: string): string {
  const own = text.replace(/^[\s.,;:)]+/, '');
  const [start, end] = splitSentences(own).at(-1) ?? [0, 0];
  return own.slice(start, end);
}

/** What an id at `at` numbers, in the text that follows the id before it: the highlighted statement, or the sentence. */
function statementBefore(
  text: string,
  from: number,
  at: number,
  highlights: readonly Span[],
): string {
  const own = highlights.filter(({ start, end }) => start >= from && end <= at);
  const last = own.at(-1);
  if (last) {
    let { start } = last;
    // One statement can be highlighted in pieces.
    for (const piece of own.toReversed()) {
      if (ENDS_SENTENCE.test(text.slice(piece.end, start))) break;
      start = piece.start;
    }
    const statement = text.slice(start, last.end).trim();
    if (hasKeyword(statement)) return statement;
  }
  return lastSentence(text.slice(from, at));
}

/** Before an id that is cited: "any other transport protocol that meets the requirements of [MQTT-7.1.1-1]". */
const CITES = /\b(?:by|in|of|see|with) ?$/i;

/** Gives each block of a section the numbered requirements it states. */
function numbered(blocks: readonly Block[]): Block[] {
  const requirements = blocks.map((): Requirement[] => []);
  for (const [i, block] of blocks.entries()) {
    const highlights = highlightsOf(block);
    let from = 0;
    for (const { end, id, start } of printedIds(block.text)) {
      if (CITES.test(block.text.slice(from, start))) continue;
      const text = statementBefore(block.text, from, start, highlights);
      const isFirst = from === 0;
      from = end;
      if (text !== '') requirements[i]?.push({ id, text });
      if (!isFirst || hasKeyword(text)) continue;
      if (text === '') {
        // An id on a line of its own numbers every item of the list above it.
        for (let k = i - 1; blocks[k]?.kind === 'list_item'; k--) {
          requirements[k]?.push({ id, text: blocks[k]?.text ?? '' });
        }
        continue;
      }
      // The statement began in the paragraph above, which stops in the middle of a sentence.
      const above = blocks[i - 1];
      if (above?.kind === 'paragraph' && /[\p{L}\p{N},]$/u.test(above.text)) {
        requirements[i - 1]?.push({ id, text: lastSentence(above.text) });
      }
    }
  }
  return blocks.map((block, i) => {
    const own = requirements[i] ?? [];
    return own.length > 0 ? { ...block, requirements: own } : block;
  });
}

/** The rows of an appendix's table whose id `isMissing` in the body. */
function numberedRows(block: Block, isMissing: (id: string) => boolean): Block {
  if (block.kind !== 'table') return block;
  const requirements = block.text.split('\n').flatMap((row): Requirement[] => {
    const tab = row.indexOf('\t');
    const id = printedIds(row.slice(0, tab))[0]?.id;
    return id !== undefined && isMissing(id) ? [{ id, text: row.slice(tab + 1) }] : [];
  });
  return requirements.length > 0 ? { ...block, requirements } : block;
}

const withoutHighlights = ({ keywords: _, ...block }: Block): Block => block;

/** Numbers MQTT's requirements where the body states them, and those that only its appendix has there. */
function withRequirements(sections: readonly ParsedSection[]): ParsedSection[] {
  const stated = new Set<string>();
  const body = sections.map((section) => {
    if (section.role === 'back-index') return section;
    const blocks = numbered(section.blocks);
    for (const { requirements = [] } of blocks) for (const { id } of requirements) stated.add(id);
    return { ...section, blocks };
  });
  return body.map((section) => ({
    ...section,
    blocks: section.blocks.map((block) =>
      withoutHighlights(
        section.role === 'back-index' ? numberedRows(block, (id) => !stated.has(id)) : block,
      ),
    ),
  }));
}

/** The sections before the first numbered one are the title page. One without an anchor is linked at the section around it. */
function placed(sections: readonly ParsedSection[]): ParsedSection[] {
  const first = sections.findIndex(({ number }) => number !== undefined);
  const urls = new Map<string, string>();
  return sections.map((section, i) => {
    const { anchor, id, parent, role } = section;
    const url = anchor === undefined && parent ? (urls.get(parent) ?? section.url) : section.url;
    urls.set(id, url);
    return { ...section, url, role: i < first && role === 'body' ? 'front' : role };
  });
}

/** The first row of a table of terms. */
const TERMS_HEADER = /^terms?\t(?:definitions?|descriptions?)$/i;
/** "Table 1: Terminology" */
const CAPTION = /^(?:figure|table)\s*\d/i;
/** What stands between a term and its definition. An en dash can touch the term: "Trust Engine– The trust engine of a Web service is…" */
const BEFORE_DEFINITION = /^\s*(?:[:–—]|-(?=\s))\s*|^\s+/;
const AFTER_TERM = /\s*[:–—-]$/;

/** A term that a paragraph or a list item prints in bold, and what follows it there. */
interface PrintedTerm {
  definition: string;
  /** A mark or a line break stands between the two. */
  isSetApart: boolean;
  term: string;
}

/** Reads the bold text that opens a block as a term. */
function printedTerm({ defines = [], kind, text }: Block): PrintedTerm | undefined {
  const lead = defines.find(({ id }) => id === LEAD_ID)?.term;
  if (lead === undefined || (kind !== 'paragraph' && kind !== 'list_item')) return undefined;
  if (!text.startsWith(lead) || CAPTION.test(lead)) return undefined;
  const term = lead.replace(AFTER_TERM, '');
  const rest = text.slice(lead.length);
  const between = BEFORE_DEFINITION.exec(rest)?.[0] ?? '';
  const definition = rest.slice(between.length);
  // A whole sentence in bold, such as MQTT's definition of a Network Connection.
  if (term === '' || (definition === '' && /[.!?]$/.test(term))) return undefined;
  return { term, definition, isSetApart: term !== lead || /[^ ]/.test(between) };
}

export const definitionOf = (term: string, definition: string) => ({
  kind: 'definition' as const,
  text: `${term}\n${definition}`,
  terms: [term],
});

/** Gives the terms that a section prints in bold a block each, with the paragraph that defines them. Further paragraphs and lists stay blocks of their own, as below a `dd`. */
function printedDefinitions(blocks: readonly Block[]): readonly Block[] {
  const terms = blocks.map(printedTerm);
  const openings = terms.filter((term) => term?.definition);
  // PKCS #11 sets a term apart by bold alone: "API Application programming interface." One bold word at the start of a paragraph says less.
  const isList = openings.length * 2 > blocks.length;
  const made: Block[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block === undefined) break;
    const { definition, isSetApart, term } = terms[i] ?? {};
    const next = blocks[i + 1];
    if (term === undefined) made.push(block);
    else if (definition) {
      // A list of terms is no longer a list, so what stands in it is one level further out.
      const { depth = 0, ...own } = block;
      const outer = depth > 1 && { depth: depth - 1 };
      const isTerm = isSetApart || isList;
      made.push(isTerm ? { ...own, ...outer, ...definitionOf(term, definition) } : block);
    } else if (block.kind === 'paragraph' && next?.kind === 'paragraph' && !terms[i + 1]) {
      const ids = [...(block.ids ?? []), ...(next.ids ?? [])];
      const defines = [...(block.defines ?? []), ...(next.defines ?? [])];
      const anchor = block.anchor ?? next.anchor;
      made.push({
        ...block,
        ...next,
        ...definitionOf(term, next.text),
        defines,
        ...(anchor !== undefined && { anchor }),
        ...(ids.length > 0 && { ids }),
      });
      i++;
    } else made.push(block);
  }
  return made.filter(({ kind }) => kind === 'definition').length > 1 ? made : blocks;
}

/** The terms of a table and their definitions, or nothing for another table. `isGlossary`: the section is one, so that a table without a header is its terms. */
function termRows({ headerRows = 0, kind, text }: Block, isGlossary: boolean): string[][] {
  if (kind !== 'table') return [];
  const rows = text.split('\n');
  const hasHeader = TERMS_HEADER.test(rows[0] ?? '');
  if (!hasHeader && (!isGlossary || headerRows > 0)) return [];
  const pairs = rows.slice(hasHeader ? 1 : 0).map((row) => row.split('\t'));
  // A list of namespaces has an address in the second column.
  const isTerm = ([term, definition, more]: string[]) =>
    term && definition && more === undefined && !/^\w+:\S+$/.test(definition);
  return pairs.length > 1 && pairs.every(isTerm) ? pairs : [];
}

/** Gives each row of a table of terms a block. The header, "Term" and "Definition", says no more than that. */
export function tabledDefinitions(table: Block, isGlossary: boolean): Block[] {
  const pairs = termRows(table, isGlossary);
  if (pairs.length === 0) return [table];
  const { anchor: _, headerRows: __, ids: all = [], ...own } = table;
  const made = pairs.map(([term = '', definition = '']) => ({
    key: nameKey(term),
    block: { ...own, ...definitionOf(term, definition) },
    ids: [] as string[],
  }));
  // The reader doesn't say which row an address is in. TOSCA's say it: `TERM_SERVICE_TEMPLATE`.
  const byTerm = new Map(made.map((row) => [row.key, row]));
  for (const id of all) {
    const key = nameKey(id);
    const row = byTerm.get(key) ?? byTerm.get(key.slice(key.indexOf(' ') + 1)) ?? made[0];
    row?.ids.push(id);
  }
  return made.map(({ block, ids }) =>
    ids[0] === undefined ? block : { ...block, anchor: ids[0], ids },
  );
}

/** The block without the mark on its opening bold text. */
function withoutLead(block: Block): Block {
  const { defines = [], ...rest } = block;
  const own = defines.filter(({ id }) => id !== LEAD_ID);
  if (own.length === defines.length) return own.length > 0 ? block : rest;
  return own.length > 0 ? { ...rest, defines: own } : rest;
}

/** Makes `definition` blocks of what stands under a terminology heading: terms in bold, and tables of terms. */
function withDefinitions(sections: readonly ParsedSection[]): ParsedSection[] {
  const terminology = new Set<string>();
  return sections.map((section) => {
    const { heading, id, parent, role } = section;
    const isGlossary = TERMINOLOGY.test(heading);
    const isBelowOne = parent !== undefined && terminology.has(parent);
    if (isGlossary || isBelowOne) terminology.add(id);
    const canDefine = (isGlossary || isBelowOne) && (role === 'body' || role === 'front');
    const blocks = canDefine
      ? printedDefinitions(section.blocks).flatMap((block) => tabledDefinitions(block, isGlossary))
      : section.blocks;
    return { ...section, blocks: blocks.map(withoutLead) };
  });
}

/** The letters that TeX joins, as in CMIS's "speciﬁed". */
const LIGATURE = /[\ufb00-\ufb06]/g;

/** The bold text that opens a paragraph or a list item of a generated page, such as CSAF's. */
const LEADING_BOLD = /(<(?:p|li)>\s*)<strong>/g;

/** What stands between two terms of XLIFF's that share a definition: "Enrich, Enriching". */
const NEXT_TERM = /, ?<\/span><span class="term">/g;

/** The family of markup a page is in, by the tool that made it. */
function profileOf(html: string): Profile {
  // DocBook 4.5 went through HTML Tidy, which names itself instead.
  if (/^docbook\b/i.test(generatorOf(html) ?? '') || html.includes(' class="titlepage"')) {
    return docbook;
  }
  return /<body\b[^<>]*\bid="respecDocument"/.test(html) ? openProject : wordExport;
}

/**
 * Reads the page of one stage of an OASIS specification.
 *
 * @throws McpError with `data.reason: 'source_unavailable'` when no heading opens a section.
 */
export function readOasisHtml({ html, url }: HtmlPage): HtmlDocument {
  const plain = isOfficeExport(html)
    ? rewriteWordHtml(html, { opensAside })
    : html
        .replace(LIGATURE, (character) => character.normalize('NFKC'))
        .replace(LEADING_BOLD, `$1<strong id="${LEAD_ID}">`)
        .replace(NEXT_TERM, '</span></dt><dt><span class="term">');
  const isMqtt = html.includes('[MQTT-');
  const document = readHtml([{ html: plain, url }], isMqtt ? mqtt : profileOf(html));
  const sections = placed(document.sections);
  return {
    ...document,
    sections: withDefinitions(isMqtt ? withRequirements(sections) : sections),
  };
}

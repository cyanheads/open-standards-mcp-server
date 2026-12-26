/**
 * @fileoverview Tells paragraphs, list items, definitions, and figures apart by how their lines are laid out on a printed page.
 * @module src/services/sources/shared/printed-blocks
 */

import type { Block } from '../../../domain/model.js';
import { oneLine } from './one-line.js';
import { indentOf } from './printed-lines.js';

const BULLET = /^(\s*)(o|\*|-|\+|•|\d{1,3}[.)]|\(?[a-z0-9]{1,3}\)|\[[\w.-]+\])(\s+)(?=\S)/i;

/** Items of one list have the same kind of mark. */
function kindOfMark(mark: string): string {
  if (/^\d/.test(mark)) return 'number';
  if (mark.startsWith('(')) return 'in brackets';
  if (mark.startsWith('[')) return 'reference';
  return mark.length > 1 ? 'letter' : mark;
}

/** Marks that are only a sign for "item". `O` isn't one: some old RFCs have it for a bullet, but in RFC 4861 § 4.2 it is the name of a flag. */
const isSign = (mark: string) => /^[o*+•-]$/.test(mark);

/** The column in which the text of a line begins, after the mark of an item. */
export const textColumn = (line: string) => BULLET.exec(line)?.[0].length ?? indentOf(line);

/**
 * Joins the lines of a paragraph. A word that was split at a hyphen is made whole: "application-" and "level" are "application-level".
 *
 * The space stays in "security- or privacy-sensitive".
 */
function joinLines(lines: readonly string[]): string {
  let text = '';
  let last = '';
  for (const line of lines) {
    const next = oneLine(line);
    if (next === '') continue;
    const isSplit =
      /[\p{L}\p{N}]-$/u.test(last.slice(-4)) &&
      /^[\p{L}\p{N}]/u.test(next) &&
      !/^(?:and|or|nor|to)\s/.test(next);
    text += text === '' || isSplit ? next : ` ${next}`;
    last = next;
  }
  return text;
}

/** Where a typist would have broken a line. The page is 72 columns wide, and the last 9 were often left empty. */
const FILL_COLUMN = 63;

/** Whether a line was set to an even right edge, by widening the gaps between its words. */
const isSpacedOut = (line: string) =>
  line.length >= 50 &&
  !/\S\s{6}/.test(line) &&
  (line.match(/[\p{L}\d,;)"']\s{2,5}(?=[\p{L}\d("'])/gu)?.length ?? 0) >= 2;

/** Whether the lines were broken because they were full: the next word would not have fitted, on all lines or on three for every one that fails. */
function isFilled(lines: readonly string[], column = FILL_COLUMN): boolean {
  let full = 0;
  let short = 0;
  for (const [i, line] of lines.entries()) {
    const next = lines[i + 1];
    if (next === undefined) break;
    const word = /\S+/.exec(next)?.[0] ?? '';
    const isFull =
      line.length + 1 + word.length > column ||
      (line.length > 52 && /[.:?!]$/.test(line)) ||
      isSpacedOut(line);
    if (isFull) full++;
    else short++;
  }
  return short === 0 || full >= 3 * short;
}

/** How far from its widest line a typist ends another. */
const RAGGED = 3;

/** Whether lines are sentences, on however narrow a page: they begin with a capital, end as a sentence does, are nearly all plain words, and break only where the widest of them had no room for the next word. A poem breaks elsewhere, and so does a list of short lines. */
function readsAsText(lines: readonly string[]): boolean {
  const text = lines.map((line) => line.trim()).join(' ');
  if (!/^["'(]?[A-Z]/.test(text) || !/[.:?!]["')]?$/.test(text)) return false;
  const words = text.split(/\s+/);
  const plain = words.filter((word) => /^["'(]?[A-Za-z][A-Za-z'-]*["'),.:;?!]*$/.test(word));
  if (words.length < 8 || plain.length < 0.8 * words.length) return false;
  const widest = lines.reduce((most, { length }) => Math.max(most, length), 0);
  return isFilled(lines, widest - RAGGED);
}

const DRAWN = /[+|]\s*[-=]{2,}|[-=]{5,}|^\s*\|.*\|\s*$|\+-|<-{2,}|-{2,}>|::=/;
/** Two words with a gap of `width` or more spaces between them. Text has gaps of three only after a sentence. Set to an even right edge it has them anywhere, and hardly ever one of four. */
const hasGap = (line: string, width: 3 | 4) =>
  (width === 3 ? /\S\s{3,}\S/ : /\S\s{4,}\S/).test(
    line
      .trim()
      .replace(/([.?!:])\s{2,}/g, '$1 ')
      .replace(BULLET, ''),
  );
/** Whether more than a third of the lines have such a gap, as the rows of a table have. */
const hasColumns = (lines: readonly string[], width: 3 | 4 = 3) =>
  3 * lines.filter((line) => hasGap(line, width)).length > lines.length;

/** A block without its addresses. */
export type LayoutBlock = Pick<Block, 'kind' | 'text'> &
  Pick<Partial<Block>, 'depth' | 'marker' | 'terms'>;

/**
 * Whether a paragraph begins with a citation, and not with the mark of an item: "[RFC6066] and [RFC6961] provide extensions…".
 *
 * An item's mark has a wide gap after it, or stands to the left of the lines below. A short one, as in "[2] Not usable", has a capital after it.
 */
function beginsWithCitation([first = '', second]: readonly string[]): boolean {
  const [whole = '', , mark = '', gap = ''] = BULLET.exec(first) ?? [];
  if (!mark.startsWith('[') || gap.length > 1) return false;
  if (second !== undefined && indentOf(second) > indentOf(first)) return false;
  return mark.length > 5 || /^\[[a-z]{2}/i.test(mark) || /^[a-z]/.test(first.slice(whole.length));
}

/** The number of lists around a line with this indentation. */
const depthOf = (indent: number, body: number) => 1 + Math.max(0, Math.round((indent - body) / 3));

/** Items that follow each other without blank lines, or one item. */
function readItems(lines: readonly string[], body: number): LayoutBlock[] | undefined {
  const [, indent, mark] = BULLET.exec(lines[0] ?? '') ?? [];
  if (indent === undefined || mark === undefined) return undefined;
  const items: string[][] = [];
  for (const line of lines) {
    const [, otherIndent, other] = BULLET.exec(line) ?? [];
    const isNext =
      other !== undefined && otherIndent === indent && kindOfMark(other) === kindOfMark(mark);
    if (isNext) items.push([line]);
    else items.at(-1)?.push(line);
  }
  const isText = items.every(
    (item) => new Set(item.slice(1).map(indentOf)).size <= 2 && isFilled(item),
  );
  if (!isText || hasColumns(lines)) return undefined;
  return items.map((item) => readItem(item, body));
}

function readItem([first = '', ...rest]: readonly string[], body: number): LayoutBlock {
  const [whole = '', indent = '', mark = ''] = BULLET.exec(first) ?? [];
  return {
    kind: 'list_item',
    text: joinLines([first.slice(whole.length), ...rest]),
    depth: depthOf(indent.length, body),
    ...(!isSign(mark) && { marker: mark }),
  };
}

/** A term, with its description beside it or below it at a deeper indentation. The term can be the first line of a list item. */
function readDefinition(lines: readonly string[], body: number): LayoutBlock | undefined {
  const [first = '', ...rest] = lines;
  const [second = ''] = rest;
  const indent = indentOf(second);
  // A statement of code ends with a semicolon too, but not after five words in a row.
  const isStatement =
    /[{}=]|::|;(?=\S)|^\s*;|\);/.test(second) ||
    (/;/.test(second) && !/(?:[a-z,'-]+ ){5}/i.test(second));
  const isProse = isFilled(rest) && !isStatement && /[a-z]{2}/.test(second);
  if (!isProse) return undefined;
  const definition = (printed: string, description: readonly string[]): LayoutBlock => {
    const [whole = '', , mark] = BULLET.exec(first) ?? [];
    if (mark !== undefined && (mark === printed || mark.startsWith('['))) {
      return readItem(lines, body);
    }
    const term = mark === undefined ? printed : first.slice(whole.length).trim();
    return {
      kind: 'definition',
      terms: [term],
      text: `${term}\n${joinLines(description)}`,
      ...(mark !== undefined && { depth: depthOf(indentOf(first), body) }),
      ...(mark !== undefined && !isSign(mark) && { marker: mark }),
    };
  };
  const beside = /^\s*(\S.{0,38}?)\s{2,}(?=\S)/.exec(first);
  const [head, term = ''] = beside ?? [];
  if (head?.length === indent && !/[.?!]$/.test(term) && isFilled(lines)) {
    return definition(term, [first.slice(head.length), ...rest]);
  }
  const alone = first.trim();
  const word = /\S+/.exec(second)?.[0] ?? '';
  const isTerm =
    indent >= indentOf(first) + 2 &&
    alone.length <= 60 &&
    /[\p{L}\p{N}]/u.test(alone) &&
    first.length + word.length < 62 &&
    !/[.,;=]$/.test(first) &&
    !isSpacedOut(first);
  return isTerm ? definition(alone, rest) : undefined;
}

/** The indentation that all lines share. */
const marginOf = (lines: readonly string[]) =>
  lines.reduce((least, line) => Math.min(least, indentOf(line)), Number.POSITIVE_INFINITY);

/** Lines as they are, without the indentation they share. */
export function keepLayout(lines: readonly string[]): LayoutBlock {
  const margin = marginOf(lines);
  return { kind: 'code', text: lines.map((line) => line.slice(margin)).join('\n') };
}

/**
 * What a run of lines between blank ones is. Lines that aren't clearly text keep their layout.
 *
 * `body` is the indentation of most of the document's lines. In a list of references, `[RFC6066]` is always the mark of an item.
 */
export function readLayout(
  lines: readonly string[],
  body: number,
  areReferences: boolean,
): LayoutBlock[] {
  const margin = marginOf(lines);
  const asCode = [keepLayout(lines)];
  const drawn = lines.findIndex((line) => DRAWN.test(line));
  if (drawn !== -1) {
    // A sentence right above a figure, where a new page has taken the blank line between them.
    const above = lines.slice(0, drawn);
    return readsAsText(above) && above.every((line) => indentOf(line) === margin)
      ? [...readLayout(above, body, areReferences), keepLayout(lines.slice(drawn))]
      : asCode;
  }
  const isCitation = !areReferences && beginsWithCitation(lines);
  const items = isCitation ? undefined : readItems(lines, body);
  if (items) return items;
  // The first line of a term's description can stand a little deeper than the others.
  const isIndented = lines.length > 3 && indentOf(lines[1] ?? '') - indentOf(lines[2] ?? '') === 1;
  const isUniform = new Set(lines.slice(isIndented ? 2 : 1).map(indentOf)).size <= 1;
  if (!isUniform) return asCode;
  const definition = lines.length > 1 ? readDefinition(lines, body) : undefined;
  if (definition) return [definition];
  const isText = readsAsText(lines);
  if (!isText && !isFilled(lines)) return asCode;
  const [first = ''] = lines;
  const asParagraph: LayoutBlock[] = [{ kind: 'paragraph', text: joinLines(lines) }];
  const isJustified = lines.length >= 3 && lines.slice(0, -1).every((line) => line.length >= 66);
  if (isJustified && !hasColumns(lines, 4)) return asParagraph;
  if (lines.length > 2 ? hasColumns(lines) : lines.some((line) => hasGap(line, 3))) return asCode;
  const isSnippet =
    lines.length === 1 &&
    margin >= body + 3 &&
    !/[.:?!]$/.test(first) &&
    /[=<>{}/;"]|^\s*\S+$/.test(first);
  return isSnippet || (!isText && /[{};]$/.test(first)) ? asCode : asParagraph;
}

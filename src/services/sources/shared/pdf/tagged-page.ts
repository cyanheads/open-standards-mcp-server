/**
 * @fileoverview Reads one page of a tagged PDF into blocks. The file itself says which text is a heading, a list item, a table cell, a footnote, or page furniture, so none of that is told from the layout.
 * @module src/services/sources/shared/pdf/tagged-page
 */

import { numberOf, readMark } from './list-marks.js';
import { splitItems } from './lists.js';
import type { PageBlock, TableSpan, TextBlock } from './page-block.js';
import { linesOf, mainSize, placeOnLines, type TextLine, type TextRun } from './text-lines.js';

/** A piece of a page's text, or the beginning or end of a marked-content run around some. */
export type PageItem =
  { type: 'begin'; tag?: string; id?: string } | { type: 'end' } | { type: 'text'; run: TextRun };

/** A node of the tag tree that `getStructTree()` gives. */
export interface TagNode {
  alt?: string;
  children: readonly (TagNode | TagContent)[];
  colSpan?: number | undefined;
  role: string;
  rowSpan?: number | undefined;
}

/** The place of a marked-content run in the tree, by its id. */
export interface TagContent {
  id: string;
  type: string;
}

const isNode = (child: TagNode | TagContent): child is TagNode => 'role' in child;

const HEADING = /^H(\d*)$/;
/** Tags that make a block of the text in them. `Artifact` as a tag of the tree is a drawing: the labels of FIPS 198-1's figure are in one. */
const BLOCKS: ReadonlySet<string> = new Set([
  'Artifact',
  'BibEntry',
  'BlockQuote',
  'Caption',
  'Figure',
  'L',
  'LI',
  'Note',
  'P',
  'Table',
  'TOC',
  'TOCI',
]);
const isBlockTag = ({ role }: TagNode) => BLOCKS.has(role) || HEADING.test(role);

/** The label and the body of a list item. The body's tag has two spellings. */
const isLabel = (child: TagNode | TagContent) => isNode(child) && child.role === 'Lbl';
const isItemPart = (child: TagNode | TagContent) =>
  isNode(child) && (child.role === 'Lbl' || /^LBody$/i.test(child.role));

const SOFT_HYPHEN = String.fromCodePoint(0xad);

/** Pieces of text in no tag that are looked up on the lines of a page. A page of FIPS 180-4's formulas has up to 124. */
const MOST_LOOSE = 500;
/** Pieces of text on a page whose lines they are looked up on. A page of FIPS 205 has up to 1,355. */
const MOST_PLACED = 20_000;

/** A cell spans at most this many columns, whatever the file says. */
const MOST_COLUMNS = 256;

/** The list item that the blocks read now belong to. */
interface OpenItem {
  /** Its first block has been read, and has its label. */
  isBegun: boolean;
  label: TextRun[];
  /** The label's place on this page. Absent when the item began on an earlier one. */
  start?: number;
}

interface Context {
  item?: OpenItem;
  /** The kind of the block that loose text makes. */
  kind: 'contents' | 'figure' | 'paragraph';
}

/** Reads the blocks of one page. */
class TaggedPage {
  readonly artifacts: TextRun[][] = [];
  readonly blocks: PageBlock[] = [];
  readonly #page: number;
  /** The runs of each marked-content id of the tree. An id is taken out when its text has been used. */
  readonly #runs = new Map<string, TextRun[]>();
  readonly #hasBlock = new Map<TagNode, boolean>();

  constructor(page: number, items: readonly PageItem[], root: TagNode) {
    this.#page = page;
    this.#collect(items, root);
    this.#visit(root, { kind: 'paragraph' });
  }

  /** Gives every piece of text to the tag it belongs to. Text that is in no tag and is no artifact goes into the line it stands on, or else with the text drawn before it. */
  #collect(items: readonly PageItem[], root: TagNode): void {
    const known = new Map<string, { isSoftHyphen: boolean }>();
    const note = (node: TagNode, isInSoftHyphen: boolean) => {
      const isSoftHyphen = isInSoftHyphen || node.alt === SOFT_HYPHEN;
      for (const child of node.children) {
        if (isNode(child)) note(child, isSoftHyphen);
        else known.set(child.id, { isSoftHyphen });
      }
    };
    note(root, false);

    const open: { id?: string; tag?: string }[] = [];
    const before: TextRun[] = [];
    let last = before;
    /** The text in no tag, by the text drawn before it. */
    const loose = new Map<TextRun[], TextRun[]>();
    /** The artifact that the text read now is in. */
    let artifact: { runs: TextRun[]; owner: object } | undefined;
    for (const item of items) {
      if (item.type === 'begin') open.push(item);
      else if (item.type === 'end') open.pop();
      else {
        const owner = open.findLast(
          ({ id, tag }) => (id !== undefined && known.has(id)) || tag === 'Artifact',
        );
        if (owner?.tag === 'Artifact' && !known.has(owner.id ?? '')) {
          if (artifact?.owner !== owner) {
            artifact = { owner, runs: [] };
            this.artifacts.push(artifact.runs);
          }
          artifact.runs.push(item.run);
          continue;
        }
        const id = owner?.id;
        if (id !== undefined) {
          last = this.#runs.get(id) ?? [];
          this.#runs.set(id, last);
        }
        const isSoft = id !== undefined && known.get(id)?.isSoftHyphen && item.run.text === '-';
        const run = isSoft ? { ...item.run, text: SOFT_HYPHEN } : item.run;
        if (id !== undefined) last.push(run);
        else loose.set(last, [...(loose.get(last) ?? []), run]);
      }
    }
    this.#placeLoose(loose);
    this.#emit(before, { kind: 'paragraph' });
  }

  #placeLoose(loose: ReadonlyMap<TextRun[], TextRun[]>): void {
    const texts = [...this.#runs.values()];
    const count = (each: Iterable<TextRun[]>) =>
      [...each].reduce((sum, runs) => sum + runs.length, 0);
    const isKnown = count(loose.values()) <= MOST_LOOSE && count(texts) <= MOST_PLACED;
    const size = isKnown ? mainSize(texts.flat()) : 0;
    for (const [before, runs] of loose) {
      for (const run of isKnown ? placeOnLines(runs, texts, size) : runs) before.push(run);
    }
  }

  /** The text of a node, whatever is in it. */
  #take(child: TagNode | TagContent, into: TextRun[] = []): TextRun[] {
    if (isNode(child)) {
      if (child.role === 'Link') into.push(...markAddress(this.#takeAll(child.children)));
      else for (const each of child.children) this.#take(each, into);
    } else {
      into.push(...(this.#runs.get(child.id) ?? []));
      this.#runs.delete(child.id);
    }
    return into;
  }

  #takeAll(children: TagNode['children']): TextRun[] {
    const runs: TextRun[] = [];
    for (const child of children) this.#take(child, runs);
    return runs;
  }

  #holdsBlock(node: TagNode): boolean {
    const known = this.#hasBlock.get(node);
    if (known !== undefined) return known;
    const holds = node.children.some(
      (child) => isNode(child) && (isBlockTag(child) || this.#holdsBlock(child)),
    );
    this.#hasBlock.set(node, holds);
    return holds;
  }

  #visit(node: TagNode, context: Context): void {
    const { role } = node;
    const level = HEADING.exec(role)?.[1];
    if (level !== undefined) this.#heading(node, Number(level) || 1, context);
    else if (role === 'Table') this.#table(node, context);
    else if (role === 'Note') this.#note(node);
    else if (role === 'Figure' || role === 'Artifact') {
      this.#emit(this.#take(node), { ...context, kind: 'figure' });
    } else if (role === 'TOCI') this.#emit(this.#take(node), { kind: 'contents' });
    else if (role === 'LI' && node.children.some(isItemPart)) this.#item(node);
    else if (role === 'TOC') this.#children(node, { kind: 'contents' });
    // A list inside an item is a list of its own.
    else if (role === 'L') this.#children(node, { kind: 'paragraph' });
    else this.#children(node, context);
  }

  /** Text that stands between blocks makes blocks of its own. A footnote inside a paragraph comes after it. */
  #children(node: TagNode, context: Context): void {
    const notes: TagNode[] = [];
    let loose: TextRun[] = [];
    const settle = () => {
      this.#emit(loose, context);
      loose = [];
    };
    const isParagraph = node.role === 'P';
    for (const child of node.children) {
      if (!isNode(child)) this.#take(child, loose);
      else if (child.role === 'Note' && isParagraph) notes.push(child);
      else if (isBlockTag(child) || this.#holdsBlock(child)) {
        settle();
        this.#visit(child, context);
      } else this.#take(child, loose);
    }
    settle();
    for (const note of notes) this.#note(note);
  }

  #heading(node: TagNode, level: number, { item }: Context): void {
    const label = item && !item.isBegun ? item.label : [];
    if (item) item.isBegun = true;
    this.#push({ kind: 'heading', level }, [...label, ...this.#take(node)]);
  }

  #item(node: TagNode): void {
    const label = this.#takeAll(node.children.filter(isLabel));
    const start = label.find(({ text }) => /\S/.test(text))?.start;
    const item: OpenItem = { label, isBegun: false, ...(start !== undefined && { start }) };
    for (const child of node.children) {
      if (!isNode(child)) this.#emit(this.#take(child), { kind: 'paragraph', item });
      else if (!isLabel(child)) this.#visit(child, { kind: 'paragraph', item });
    }
    // An item can be a label and nothing else.
    if (!item.isBegun) this.#emit(item.label, { kind: 'paragraph' });
  }

  /** One tag often holds every footnote of the page. */
  #note(node: TagNode): void {
    const parts = this.#holdsBlock(node) ? node.children : [node];
    for (const part of parts) {
      const runs = this.#take(part);
      const first = runs.findIndex(({ text }) => /\S/.test(text));
      const main = runs.slice(first + 1).find(({ text }) => /\p{L}/u.test(text));
      const mark = runs[first];
      const isMark =
        mark !== undefined &&
        main !== undefined &&
        /^\s*\d{1,3}\s*$/.test(mark.text) &&
        (mark.size < main.size * 0.9 || mark.baseline > main.baseline + main.size * 0.1);
      if (isMark) {
        this.#push({ kind: 'note', marker: mark.text.trim() }, runs.slice(first + 1));
      } else this.#push({ kind: 'note' }, runs);
    }
  }

  /** Makes a block of text that has no block tag of its own. */
  #emit(runs: readonly TextRun[], { item, kind }: Context): void {
    if (!runs.some(({ text }) => /\S/.test(text))) return;
    if (item === undefined) {
      this.#push({ kind }, runs);
      return;
    }
    if (item.isBegun || kind === 'figure') {
      this.#push({ kind, inItem: true }, runs);
      return;
    }
    item.isBegun = true;
    const lines = linesOf(runs);
    const label = linesOf(item.label)
      .map(({ text }) => text.trim())
      .join(' ');
    const [first] = lines;
    if (first === undefined) return;
    const start = item.start ?? first.start;
    if (label !== '') {
      const marker = numberOf(label);
      this.#pushLines({ kind: 'list_item', ...(marker !== '' && { marker }), start }, lines);
      return;
    }
    // Without a label of its own the mark is the beginning of the text, or the item began on the page before.
    const marked = readMark(first);
    if (marked === undefined) {
      this.#pushLines({ kind: 'list_item', isUnmarked: true, start }, lines);
      return;
    }
    const { number: marker, rest } = marked;
    this.#pushLines(
      { kind: 'list_item', ...(marker !== undefined && { marker }), start },
      /\S/.test(rest.text) ? [rest, ...lines.slice(1)] : lines.slice(1),
    );
  }

  #push(block: Omit<TextBlock, 'lines' | 'page' | 'lastPage'>, runs: readonly TextRun[]): void {
    this.#pushLines(block, linesOf(runs));
  }

  #pushLines(block: Omit<TextBlock, 'lines' | 'page' | 'lastPage'>, lines: TextLine[]): void {
    if (lines.length === 0) return;
    this.blocks.push(...splitItems({ ...block, lines, page: this.#page, lastPage: this.#page }));
  }

  /**
   * The rows of a table that have text on this page. The tree holds the whole table on every page it touches, with empty cells for the other pages.
   *
   * A cell that a span covers is empty.
   */
  #table(node: TagNode, context: Context): void {
    const rows: { cells: { node: TagNode; runs: TextRun[] }[]; isHeader: boolean }[] = [];
    const others: TagNode[] = [];
    const findRows = (parent: TagNode) => {
      for (const child of parent.children) {
        if (!isNode(child)) continue;
        if (child.role === 'TR') {
          const cells = child.children.filter(isNode);
          rows.push({
            cells: cells.map((cell) => ({ node: cell, runs: this.#take(cell) })),
            isHeader: cells.length > 0 && cells.every(({ role }) => role === 'TH'),
          });
        } else if (/^T(?:Head|Body|Foot)$/.test(child.role)) findRows(child);
        else others.push(child);
      }
    };
    findRows(node);
    for (const other of others) this.#visit(other, context);

    // "2^128" alone in a cell has more characters in the exponent than in the base.
    const size = mainSize(rows.flatMap(({ cells }) => cells.flatMap(({ runs }) => runs)));
    const hasSize = (run: TextRun) => /\S/.test(run.text) && Math.abs(run.size - size) < 0.1;
    /** For each column, how many more rows a cell above covers. */
    const covered: number[] = [];
    const kept: { index: number; cells: TextLine[][] }[] = [];
    const spans: TableSpan[] = [];
    for (const [index, { cells }] of rows.entries()) {
      const texts: TextLine[][] = [];
      const skipCovered = () => {
        while ((covered[texts.length] ?? 0) > 0) {
          covered[texts.length] = (covered[texts.length] ?? 0) - 1;
          texts.push([]);
        }
      };
      for (const { node: cell, runs } of cells) {
        skipCovered();
        const firstColumn = texts.length;
        const width = Math.max(1, Math.min(cell.colSpan ?? 1, MOST_COLUMNS));
        const height = Math.max(1, Math.min(cell.rowSpan ?? 1, rows.length - index));
        if (width > 1 || height > 1) {
          spans.push({
            startIndex: index,
            endIndex: index + height,
            column: firstColumn + 1,
            columns: width,
          });
        }
        const lines = linesOf(runs, runs.some(hasSize) ? size : undefined);
        for (let i = 0; i < width; i++) {
          covered[texts.length] = height - 1;
          texts.push(i === 0 ? lines : []);
        }
      }
      skipCovered();
      if (texts.some((lines) => lines.length > 0)) kept.push({ index, cells: texts });
    }
    // Text of a table that is in no cell.
    this.#emit(this.#take(node), context);
    if (kept.length === 0) return;
    const firstBody = rows.findIndex(({ isHeader }) => !isHeader);
    this.blocks.push({
      kind: 'table',
      headerRows: firstBody === -1 ? rows.length : firstBody,
      page: this.#page,
      lastPage: this.#page,
      rows: kept,
      rowsInTree: rows.length,
      ...(spans.length > 0 && { spans }),
    });
  }
}

/** Marks the pieces of a link whose text is a web address, so that a line break inside it adds no space. */
function markAddress(runs: TextRun[]): TextRun[] {
  const text = runs.map((run) => run.text).join('');
  if (!/^\s*(?:https?:\/\/|www\.)\S+\s*$/i.test(text)) return runs;
  return runs.map((run) => ({ ...run, isAddress: true }));
}

/** The text of one page. */
export interface TaggedText {
  /** The text of each run that the file marks as an artifact outside its tree: headers, footers, and also labels of drawings and whole forms. */
  artifacts: TextRun[][];
  blocks: PageBlock[];
}

/** Reads the text of one page as its tags divide it, in the order of the tag tree. */
export function readTaggedPage(
  page: number,
  items: readonly PageItem[],
  root: TagNode,
): TaggedText {
  const { artifacts, blocks } = new TaggedPage(page, items, root);
  return { artifacts, blocks };
}

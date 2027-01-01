/**
 * @fileoverview Reads specifications kept as Markdown or MDX files: sections with the ids the publisher's site gives them, and blocks of plain text. Nothing in a file is evaluated.
 * @module src/services/sources/shared/markdown-reader
 */

import type { Token } from 'markdown-it';
import type { Block, ParsedSection, SectionRole } from '../../../domain/model.js';
import { broken } from './broken.js';
import { type AnchorStyle, anchorsOf, githubSlug } from './markdown/anchors.js';
import {
  decodeReferences,
  htmlText,
  type InlineText,
  inlineText,
  leadingTerm,
  type MarkdownLink,
  type TextOptions,
} from './markdown/inline-text.js';
import { DIRECTIVE, tokensOf } from './markdown/parser.js';
import { markedInformative, saysInformative, sectionRole } from './section-roles.js';
import { uniqueIds } from './unique-ids.js';

/** One file of a document. */
export interface MarkdownFile {
  /** The site that `url` is on, when it isn't the one whose anchors the ids are made from. */
  anchors?: AnchorStyle;
  /** The page's id, `server/tools`. Absent for a document's main file, whose sections have their bare slugs as ids and whose text before the first heading is the section `front`. */
  id?: string;
  /** The file is named `.mdx`. */
  isMdx: boolean;
  /** The role of the page and everything on it, when its headings don't tell. */
  role?: SectionRole;
  text: string;
  /** The page a person opens, without a fragment. */
  url: string;
}

/** `markdown-it` leaves out what is nested deeper than its limit of 100. */
const DEEPEST_LEVEL = 99;

/** The boxes a component draws. A box can hold requirements, so its blocks are not marked informative. */
interface Box {
  label?: 'warning';
}

const COMPONENT_BOXES: ReadonlyMap<string, Box> = new Map<string, Box>([
  ['Note', {}],
  ['Info', {}],
  ['Tip', {}],
  ['Check', {}],
  ['Warning', { label: 'warning' }],
  ['Danger', { label: 'warning' }],
]);

/** By the word after `:::` or in `[!NOTE]`, in lower case. */
const NAMED_BOXES: ReadonlyMap<string, Box> = new Map<string, Box>([
  ['note', {}],
  ['info', {}],
  ['tip', {}],
  ['important', {}],
  ['warning', { label: 'warning' }],
  ['danger', { label: 'warning' }],
  ['caution', { label: 'warning' }],
]);

const ALERT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\n|$)/;

const QUOTE = '>';
/** Repeats the status and type that the table under it has. */
const BADGE = 'Badge';

/** What is open around the blocks: components, directives, and block quotes. */
class Surroundings {
  readonly #open: { box: Box | undefined; name: string }[] = [];
  /** How many of each name are open, so that an end without a start costs nothing. */
  readonly #counts = new Map<string, number>();

  /** The innermost box. */
  get box(): Box | undefined {
    return this.#open.at(-1)?.box;
  }

  get innermost(): string | undefined {
    return this.#open.at(-1)?.name;
  }

  open(name: string, box?: Box): void {
    this.#open.push({ name, box: box ?? this.box });
    this.#counts.set(name, (this.#counts.get(name) ?? 0) + 1);
  }

  /** Closes the innermost one of that name and everything left open in it. */
  close(name: string): void {
    if (!this.#counts.get(name)) return;
    let closed: string | undefined;
    while (closed !== name) {
      closed = this.#open.pop()?.name ?? name;
      this.#counts.set(closed, (this.#counts.get(closed) ?? 1) - 1);
    }
  }
}

interface OpenList {
  item?: { isFresh: boolean; marker?: string };
  /** Absent for a list with bullets. */
  next?: number;
}

/** A row of a table, by cell. */
export type LinkedCell = Pick<InlineText, 'links' | 'text'>;

type FileEvent =
  | { type: 'heading'; ids: string[]; tag: number; text: string }
  | {
      type: 'block';
      block: Block;
      links: MarkdownLink[];
      rows?: LinkedCell[][];
      /** The bold words before a colon that an item starts with. */
      term?: string;
    };

interface FileContent {
  events: FileEvent[];
  /** The site numbers the page's headings. */
  isCounted: boolean;
  /** From the front matter. */
  title?: string;
}

/** Splits off the front matter, of which only the title counts. Every value in these files is on one line. */
function frontMatter(text: string, url: string): { body: string; title?: string } {
  const [whole, fields] = /^---[ \t]*\n(?:([\s\S]*?)\n)??---[ \t]*(?:\n|$)/.exec(text) ?? [];
  if (whole === undefined) return { body: text };
  const body = text.slice(whole.length);
  const written = /^title:[ \t]*(\S.*)$/m.exec(fields ?? '')?.[1]?.trim();
  if (written === undefined) return { body };
  if (!written.startsWith('"')) {
    const single = /^'(.*)'$/.exec(written)?.[1]?.replaceAll("''", "'");
    return { body, title: single ?? written };
  }
  try {
    return { body, title: String(JSON.parse(written)) };
  } catch (cause) {
    throw broken(url, 'The title of the page is not written as expected.', cause);
  }
}

/** Walks the tokens of one file and gives its headings and blocks in order. */
class FileReader {
  readonly #events: FileEvent[] = [];
  readonly #around = new Surroundings();
  readonly #lists: OpenList[] = [];
  readonly #options: TextOptions;
  /** Fragments that stood alone, for the block or heading that comes next. */
  #ids: string[] = [];
  #isCounted = false;

  constructor(isMdx: boolean) {
    this.#options = { isMdx };
  }

  read(tokens: readonly Token[]): Omit<FileContent, 'title'> {
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (!token) break;
      switch (token.type) {
        case 'heading_open':
          this.#heading(token, tokens[i + 1]);
          i += 2;
          break;
        case 'bullet_list_open':
          this.#lists.push({});
          break;
        case 'ordered_list_open':
          this.#lists.push({ next: Number(token.attrGet('start') ?? 1) });
          break;
        case 'bullet_list_close':
        case 'ordered_list_close':
          this.#lists.pop();
          break;
        case 'list_item_open':
          this.#item(token);
          break;
        case 'blockquote_open':
          this.#quote(tokens[i + 1]?.type === 'paragraph_open' ? tokens[i + 2] : undefined);
          break;
        case 'blockquote_close':
          this.#around.close(QUOTE);
          break;
        case 'component_open':
          this.#component(token);
          break;
        case 'component_close':
          this.#around.close(token.tag);
          break;
        case 'inline':
          this.#paragraph(token);
          break;
        case 'fence':
        case 'code_block':
          this.#code(token);
          break;
        case 'html_block': {
          const { ids, text } = htmlText(token.content, this.#options);
          this.#text(text, { ids, links: [] });
          break;
        }
        case 'table_open':
          i = this.#table(tokens, i);
          break;
        default:
          // Tokens that only open or close a paragraph or an item, and `hr`.
          break;
      }
    }
    return { events: this.#events, isCounted: this.#isCounted };
  }

  #heading({ tag }: Token, inline: Token | undefined): void {
    const { ids, text } = inlineText(inline, this.#options);
    this.#ids.push(...ids);
    if (text === '') return;
    this.#events.push({ type: 'heading', tag: Number(tag.slice(1)), text, ids: this.#takeIds() });
  }

  #item({ markup }: Token): void {
    const list = this.#lists.at(-1);
    if (!list) return;
    list.item = { isFresh: true };
    if (list.next !== undefined) list.item.marker = `${list.next++}${markup}`;
  }

  #component(token: Token): void {
    const { content, info, markup, tag: name } = token;
    const isDirective = name === DIRECTIVE;
    const box = isDirective ? (NAMED_BOXES.get(info) ?? {}) : COMPONENT_BOXES.get(name);
    this.#around.open(name, box);
    if (isDirective) {
      const isOnlyName = content.toLowerCase() === info || NAMED_BOXES.has(content.toLowerCase());
      if (!isOnlyName) this.#text(content, { ids: [], links: [] });
    } else {
      const title = token.attrGet('title');
      const id = token.attrGet('id');
      if (id === 'enable-section-numbers') this.#isCounted = true;
      else if (id) this.#ids.push(String(id));
      if (title) {
        const text = decodeReferences(String(title))
          .replace(/\p{White_Space}+/gu, ' ')
          .trim();
        this.#text(text, { ids: [], links: [] });
      }
    }
    if (markup === '/') this.#around.close(name);
  }

  /** `first` is the text of the paragraph it opens with. `[!NOTE]` on a line of its own there makes the quote a box. */
  #quote(first: Token | undefined): void {
    const kind = ALERT.exec(first?.content ?? '')?.[1];
    this.#around.open(QUOTE, kind === undefined ? undefined : NAMED_BOXES.get(kind.toLowerCase()));
    if (!first || kind === undefined) return;
    const children = first.children ?? [];
    const lineEnd = children.findIndex(({ type }) => type === 'softbreak' || type === 'hardbreak');
    first.children = lineEnd === -1 ? [] : children.slice(lineEnd + 1);
  }

  #paragraph(token: Token): void {
    const { closes, ids, links, text } = inlineText(token, this.#options);
    const term = this.#lists.at(-1)?.item?.isFresh ? leadingTerm(token, this.#options) : undefined;
    this.#text(text, { ids, links, ...(term !== undefined && { term }) });
    for (const name of closes) this.#around.close(name);
  }

  #code({ content, info }: Token): void {
    const text = content.replace(/\n$/, '');
    if (text.trim() === '') return;
    const language = info.trim().split(/[\s,{]/, 1)[0];
    this.#emit({ kind: 'code', text, ...(language && { language }) }, { ids: [], links: [] });
  }

  /** @returns The position of the token that closes the table. */
  #table(tokens: readonly Token[], start: number): number {
    const options = { ...this.#options, isCell: true };
    const rows: LinkedCell[][] = [];
    const ids: string[] = [];
    let at = start;
    for (; at < tokens.length && tokens[at]?.type !== 'table_close'; at++) {
      const token = tokens[at];
      if (token?.type === 'tr_open') rows.push([]);
      if (token?.type !== 'inline') continue;
      const cell = inlineText(token, options);
      rows.at(-1)?.push(cell);
      ids.push(...cell.ids);
    }
    // The syntax needs a header row, so a table without one has empty cells there.
    const hasHeader = rows[0]?.some(({ text }) => text !== '') ?? false;
    const shown = hasHeader ? rows : rows.slice(1);
    const text = shown.map((row) => row.map((cell) => cell.text).join('\t')).join('\n');
    const links = shown.flatMap((row) => row.flatMap((cell) => cell.links));
    if (text.trim() !== '') {
      const block: Block = { kind: 'table', text, headerRows: hasHeader ? 1 : 0 };
      this.#emit(block, { ids, links, rows: shown });
    }
    return at;
  }

  #text(text: string, found: { ids: string[]; links: MarkdownLink[]; term?: string }): void {
    if (text !== '') this.#emit({ kind: 'paragraph', text }, found);
    else this.#ids.push(...found.ids);
  }

  #emit(
    block: Block,
    found: { ids: string[]; links: MarkdownLink[]; rows?: LinkedCell[][]; term?: string },
  ): void {
    if (this.#around.innermost === BADGE) {
      // A badge is one line of text, even when its end is missing.
      this.#around.close(BADGE);
      return;
    }
    const { ids, ...rest } = found;
    this.#ids.push(...ids);
    const own = this.#takeIds();
    if (own.length > 0) block.ids = own;
    const item = this.#lists.at(-1)?.item;
    if (item) {
      block.depth = this.#lists.length;
      if (item.isFresh) {
        if (block.kind === 'paragraph') block.kind = 'list_item';
        if (item.marker !== undefined) block.marker = item.marker;
        item.isFresh = false;
      }
    }
    const { box } = this.#around;
    if (box) {
      if (block.kind === 'paragraph') block.kind = 'note';
      if (box.label && block.kind !== 'code') block.label = box.label;
    }
    this.#events.push({ type: 'block', block, ...rest });
  }

  #takeIds(): string[] {
    const ids = [...new Set(this.#ids)];
    this.#ids = [];
    return ids;
  }
}

function readFile(text: string, isMdx: boolean, url: string): FileContent {
  const plain = text
    .replace(/^\uFEFF/, '')
    .replaceAll('\0', '')
    .replace(/\r\n?/g, '\n');
  const { body, title } = frontMatter(plain, url);
  const tokens = tokensOf(body, isMdx);
  if (tokens.some(({ level }) => level >= DEEPEST_LEVEL)) {
    throw broken(url, 'The page is nested too deeply to be read whole.');
  }
  return { ...new FileReader(isMdx).read(tokens), ...(title !== undefined && { title }) };
}

/** Terminology sections. Each of their subsections, or each item that starts with a bold term, defines one. */
const TERMINOLOGY = /^(?:terminology|definitions|glossary)$/i;
const PRINTED_NUMBER = /^(\d+(?:\.\d+)*)\.?\s+(?=\S)/;
const NON_NORMATIVE_DOCUMENT = /^this non-normative document\b/i;

/** Headings that name a subject here, though they are lists of names, legal text, and records of changes elsewhere: a message of MCP, and roles, rules, and new behaviour in its proposals. */
const SUBJECTS = /^(?:acknowledge?ment|contributors?|licensing|summary of changes)$/i;

const roleOf = (heading: string): SectionRole | undefined =>
  SUBJECTS.test(heading) ? undefined : sectionRole(heading);

/** A section with what its subsections take from it. */
interface OpenSection {
  section: ParsedSection;
  /** Level of the heading in the file. */
  tag: number;
  terms?: 'items' | 'heading';
}

/** Whether a file prints numbers in its headings: at least two at its second level, from 1 on. */
function isNumbered(events: readonly FileEvent[]): boolean {
  const numbers = events.flatMap((event) =>
    event.type === 'heading' && event.tag === 2 ? (PRINTED_NUMBER.exec(event.text)?.[1] ?? []) : [],
  );
  return numbers.length > 1 && numbers.every((number, i) => number === String(i + 1));
}

/** Ids for the sections of a document in Markdown. Case makes no difference between two of them. */
export const markdownIds = (): ((id: string) => string) => uniqueIds((id) => id.toLowerCase());

/** Gives the headings of a page their anchors on a site. The one of MCP makes none below its fourth level. */
function headingAnchors(style: AnchorStyle) {
  const anchorOf = anchorsOf(style);
  const last = style === 'mcp-site' ? 4 : 6;
  return (text: string, tag: number) => (tag <= last ? anchorOf(text) : undefined);
}

function readPage(
  file: MarkdownFile,
  style: AnchorStyle,
  uniqueId: (id: string) => string,
): ParsedSection[] {
  const { id: pageId, role: pageRole, url } = file;
  const content = readFile(file.text, file.isMdx, url);
  const { events } = content;
  // On GitHub the switch does nothing.
  const isCounted = content.isCounted && style === 'mcp-site';
  const first = events.find((event) => event.type === 'heading');
  const isTitle = first?.tag === 1 && (content.title === undefined || content.title === first.text);
  // OCI has a page without a title. A page without any heading is another site's message.
  const title = content.title ?? (isTitle ? first.text : first && pageId);
  if (title === undefined || events.length === 0) {
    throw broken(url, 'The page came back without its title or its text.');
  }

  const nameOf = headingAnchors(style);
  const anchorOf = file.anchors && headingAnchors(file.anchors);
  const hasPrintedNumbers = isNumbered(events);
  const counters = [0, 0, 0, 0, 0];

  const numberOf = (tag: number, text: string): { heading: string; number?: string } => {
    if (isCounted && tag > 1) {
      counters[tag - 2] = (counters[tag - 2] ?? 0) + 1;
      counters.fill(0, tag - 1);
      return { heading: text, number: counters.slice(0, tag - 1).join('.') };
    }
    const [printed, number] = (hasPrintedNumbers && PRINTED_NUMBER.exec(text)) || [];
    if (printed === undefined || number === undefined) return { heading: text };
    return { heading: text.slice(printed.length), number };
  };

  const top: ParsedSection = {
    id: uniqueId(pageId ?? 'front'),
    heading: title,
    level: 1,
    role: pageId === undefined ? 'front' : (pageRole ?? roleOf(title) ?? 'body'),
    informative: markedInformative(title) ?? false,
    url,
    blocks: [],
  };
  const sections = [top];
  let current: OpenSection = {
    tag: 0,
    section: top,
    ...(TERMINOLOGY.test(title) && pageId !== undefined && { terms: 'items' }),
  };
  const open: OpenSection[] = pageId === undefined ? [] : [current];

  for (const event of events) {
    if (event.type === 'block') {
      const { block, term } = event;
      const { section, terms } = current;
      if (terms === 'heading' && section.blocks.length === 0 && isProse(block)) {
        block.kind = 'definition';
        block.terms = [section.heading];
      } else if (terms === 'items' && term !== undefined && block.depth === 1 && isProse(block)) {
        block.kind = 'definition';
        block.terms = [term];
      }
      section.blocks.push(block);
      continue;
    }
    const { ids, tag, text } = event;
    const name = nameOf(text, tag);
    const anchor = anchorOf ? anchorOf(text, tag) : name;
    const link = anchor === undefined ? undefined : `${url}#${encodeURI(anchor)}`;
    if (event === first && isTitle) {
      if (anchor !== undefined && link !== undefined) Object.assign(top, { anchor, url: link });
      if (ids.length > 0) top.ids = ids;
      continue;
    }
    while (open.length > 0 && (open.at(-1)?.tag ?? 0) >= tag) open.pop();
    const above = open.at(-1);
    const { heading, number } = numberOf(tag, text);
    const fragment = name ?? githubSlug(text);
    const isTerminology = TERMINOLOGY.test(heading.replace(/[.:]$/, ''));
    const section: ParsedSection = {
      id: uniqueId(pageId === undefined ? fragment : `${pageId}#${fragment}`),
      heading,
      level: (above?.section.level ?? 0) + 1,
      role: roleOf(heading) ?? above?.section.role ?? 'body',
      informative: markedInformative(heading) ?? false,
      url: link ?? above?.section.url ?? url,
      blocks: [],
      ...(above && { parent: above.section.id }),
      ...(anchor !== undefined && { anchor }),
      ...(ids.length > 0 && { ids }),
      ...(number !== undefined && { number }),
    };
    current = {
      tag,
      section,
      ...(isTerminology
        ? { terms: 'items' }
        : above?.terms === 'items' && { terms: 'heading' as const }),
    };
    sections.push(section);
    open.push(current);
  }
  if (pageId === undefined && TERMINOLOGY.test(title.replace(/[.:]$/, ''))) {
    markGlossary(sections);
  }
  markInformative(sections);
  return sections;
}

const isProse = ({ kind }: Block) => kind !== 'code' && kind !== 'table';

/** The main title has no place in the outline. A heading with term children is a category, even when it introduces them with prose. */
function markGlossary(sections: readonly ParsedSection[]): void {
  const auxiliary =
    /^(?:examples?|counterexamples?|notes?|contents|table of contents|navigation|introduction|overview|see also|references)\b/i;
  const categories = new Set<string>();
  const terms = sections.filter(({ heading, level, parent, role }) => {
    if (role !== 'body' || level > 2 || auxiliary.test(heading)) return false;
    if (parent !== undefined) categories.add(parent);
    return true;
  });
  const roots = new Set(terms.filter(({ level }) => level === 1).map(({ id }) => id));
  for (const section of terms) {
    if (categories.has(section.id) || (section.parent && !roots.has(section.parent))) continue;
    const first = section.blocks[0];
    if (first?.kind !== 'paragraph' || first.label !== undefined) continue;
    section.terminology = true;
    first.kind = 'definition';
    first.terms = [section.heading];
  }
}

/** Marks the sections that say they are information only, and what is under them. */
function markInformative(sections: readonly ParsedSection[]): void {
  const opening = sections.flatMap(({ blocks }) => blocks.slice(0, 3)).slice(0, 3);
  const isWhole = opening.some(({ text }) => NON_NORMATIVE_DOCUMENT.test(text));
  const marked = new Set<string>();
  for (const section of sections) {
    const { blocks, id, parent } = section;
    const isUnderOne = parent !== undefined && marked.has(parent);
    section.informative ||= saysInformative(blocks) ?? (isWhole || isUnderOne);
    if (section.informative) marked.add(id);
  }
}

/**
 * The sections of a document's files, in the order given.
 *
 * Throws `source_unavailable` for a page without a title or text.
 */
export function readMarkdown(
  files: readonly MarkdownFile[],
  style: AnchorStyle,
  uniqueId: (id: string) => string = markdownIds(),
): ParsedSection[] {
  return files.flatMap((file) => readPage(file, style, uniqueId));
}

/** The blocks of a piece of Markdown that belongs to something else, such as a comment in a program. A heading in it is a paragraph. */
export function markdownBlocks(text: string, url: string): Block[] {
  return readFile(text, false, url).events.map((event) =>
    event.type === 'block' ? event.block : { kind: 'paragraph', text: event.text },
  );
}

/** A block with its links, for a publisher that keeps its list of documents in a file. */
export interface LinkedBlock {
  /** The nearest heading before it, without regard to levels. */
  heading?: string;
  kind: Block['kind'];
  links: MarkdownLink[];
  /** For kind `table`: its cells, the header row first when it has one. */
  rows?: LinkedCell[][];
  text: string;
}

/** The blocks of a file in order, with the links in them. A component's `title` is a block too. */
export function linkedBlocks({
  isMdx,
  text,
  url,
}: Pick<MarkdownFile, 'isMdx' | 'text' | 'url'>): LinkedBlock[] {
  let heading: string | undefined;
  return readFile(text, isMdx, url).events.flatMap((event) => {
    if (event.type === 'heading') {
      heading = event.text;
      return [];
    }
    const { block, links, rows } = event;
    return {
      kind: block.kind,
      text: block.text,
      links,
      ...(heading !== undefined && { heading }),
      ...(rows && { rows }),
    };
  });
}

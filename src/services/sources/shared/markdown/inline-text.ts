/**
 * @fileoverview The visible text of a line of Markdown: emphasis, targets of links, and tags are dropped, and nothing else is.
 * @module src/services/sources/shared/markdown/inline-text
 */

import type { Token } from 'markdown-it';
import { walkHtml } from '../html-walk.js';
import { superscript } from '../superscript.js';
import { readTag, type Tag } from './parser.js';

/** Elements that stand inside a line of text, so that a word can go on across their tags. */
const IN_LINE: ReadonlySet<string> = new Set(
  'a abbr b bdi bdo big cite code data del dfn em font i img ins kbd label mark nobr picture q rp rt ruby s samp small source span strike strong sub sup svg time tt u var wbr'.split(
    ' ',
  ),
);
const BLOCKS: ReadonlySet<string> = new Set(
  'address article aside audio blockquote body br button caption center col colgroup dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hr html iframe input legend li link main menu meta nav noscript object ol optgroup option p param pre script section select style summary table tbody td template textarea tfoot th thead title tr track ul video'.split(
    ' ',
  ),
);

const isElement = (name: string) => IN_LINE.has(name) || BLOCKS.has(name);

/** Text with its character references decoded. */
export function decodeReferences(text: string): string {
  if (!text.includes('&')) return text;
  const parts: string[] = [];
  walkHtml(text.replaceAll('<', '&lt;'), {
    open: () => undefined,
    close: () => undefined,
    text: (part) => parts.push(part),
  });
  return parts.join('');
}

export interface MarkdownLink {
  /** As written, percent-encoded where the parser had to. */
  href: string;
  text: string;
}

/** Text that is put together piece by piece. Runs of white space become one space, except in code. */
class PlainText {
  readonly ids: string[] = [];
  readonly #isCell: boolean;
  readonly #isMdx: boolean;
  /** What stands before the raised text that is being read. */
  #before: { isSpaced: boolean; last: string; parts: string[] } | undefined;
  /** White space came last. It is written when something follows. */
  #isSpaced = false;
  #last = '';
  #parts: string[] = [];

  constructor({ isCell = false, isMdx = false }) {
    this.#isCell = isCell;
    this.#isMdx = isMdx;
  }

  text(text: string): void {
    const collapsed = text.replace(/\p{White_Space}+/gu, ' ');
    const words = collapsed.trim();
    if (collapsed.startsWith(' ')) this.#isSpaced = true;
    if (words === '') return;
    this.#write(words);
    this.#isSpaced = collapsed.endsWith(' ');
  }

  code(text: string): void {
    // A cell ends at a tab and a row at a line feed.
    if (text !== '') this.#write(this.#isCell ? text.replace(/[\t\n]/g, ' ') : text);
  }

  break(): void {
    if (this.#isCell) this.#isSpaced = true;
    else if (this.#last !== '') {
      this.#isSpaced = false;
      this.#parts.push('\n');
      this.#last = '\n';
    }
  }

  /** Reads tags and text as HTML has them. A tag that is no element is text, and in MDX a capital letter makes it a component. */
  html(source: string): void {
    let at = 0;
    while (at < source.length) {
      const next = source.indexOf('<', at);
      this.text(decodeReferences(source.slice(at, next === -1 ? undefined : next)));
      if (next === -1) return;
      if (source.startsWith('<!--', next)) {
        const end = source.indexOf('-->', next + 4);
        if (end === -1) return;
        at = end + 3;
        continue;
      }
      const tag = readTag(source, next);
      const isKnown =
        tag && (isElement(tag.name.toLowerCase()) || (this.#isMdx && /^[A-Z]/.test(tag.name)));
      if (isKnown) this.#tag(tag);
      at = tag?.end ?? next + 1;
      if (!isKnown) this.text(source.slice(next, at));
    }
  }

  #tag({ attributes, isClosing, isEmpty, name }: Tag): void {
    const element = name.toLowerCase();
    const id = attributes.get('id') || (element === 'a' && attributes.get('name'));
    if (id) this.ids.push(id);
    if (element === 'br') this.break();
    else if (element === 'sup' && !isEmpty) {
      if (isClosing) this.#lower();
      else this.#raise();
    } else if (BLOCKS.has(element)) this.#isSpaced = true;
  }

  /** A `<sup>` inside another one makes no difference. */
  #raise(): void {
    if (this.#before) return;
    this.#before = { parts: this.#parts, last: this.#last, isSpaced: this.#isSpaced };
    this.#parts = [];
    this.#last = '';
    this.#isSpaced = false;
  }

  /** @param isClosed False when the text ends without `</sup>`: what follows the tag is then no power. */
  #lower(isClosed = true): void {
    const before = this.#before;
    if (!before) return;
    this.#before = undefined;
    const raised = this.#parts.join('');
    const isSpacedAfter = this.#isSpaced;
    this.#parts = before.parts;
    this.#last = before.last;
    this.#isSpaced = before.isSpaced;
    const base = before.isSpaced ? ' ' : before.last;
    if (raised !== '') this.#write(isClosed ? superscript(base, raised) : raised);
    this.#isSpaced ||= isSpacedAfter;
  }

  #write(text: string): void {
    if (this.#isSpaced && this.#last !== '' && this.#last !== '\n') this.#parts.push(' ');
    this.#parts.push(text);
    this.#last = text.slice(-9);
    this.#isSpaced = false;
  }

  /** The text so far. Nothing can be added after it. */
  finish(): string {
    this.#lower(false);
    return this.#parts.join('').trim();
  }
}

/** How a text is to be read. */
export interface TextOptions {
  /** It is one cell of a table, so that it can hold neither tabs nor line feeds. */
  isCell?: boolean;
  isMdx: boolean;
}

export interface InlineText {
  /** Names of components that end in it: `text</Note>`. */
  closes: string[];
  /** Fragments that lead to it: `<a name="…">` and any `id`. */
  ids: string[];
  links: MarkdownLink[];
  text: string;
}

function readTokens(tokens: readonly Token[], options: TextOptions): InlineText {
  const plain = new PlainText(options);
  const closes: string[] = [];
  const links: MarkdownLink[] = [];
  let link: { from: number; href: string } | undefined;
  for (const [i, { attrs, content, type }] of tokens.entries()) {
    switch (type) {
      case 'text':
      case 'text_special':
        plain.text(content);
        break;
      case 'code_inline':
        plain.code(content);
        break;
      case 'image': {
        // Shields badges carry the actual value of status fields and stability cells.
        const src = attrs?.find(([name]) => name === 'src')?.[1];
        const badge = typeof src === 'string' && URL.parse(src);
        if (
          badge &&
          badge.origin === 'https://img.shields.io' &&
          badge.pathname.startsWith('/badge/')
        )
          plain.text(content);
        break;
      }
      case 'softbreak':
        plain.text(' ');
        break;
      case 'hardbreak':
        plain.break();
        break;
      case 's_open':
      case 's_close':
        plain.text('~~');
        break;
      case 'link_open': {
        const href = attrs?.find(([name]) => name === 'href')?.[1];
        link = { from: i + 1, href: String(href ?? '') };
        break;
      }
      case 'link_close':
        if (link) {
          const { text } = readTokens(tokens.slice(link.from, i), options);
          links.push({ text, href: link.href });
        }
        link = undefined;
        break;
      case 'html_inline': {
        const tag = content.startsWith('</') ? readTag(content, 0) : undefined;
        if (tag) closes.push(tag.name);
        plain.html(content);
        break;
      }
      default:
        // `strong_open` and the like.
        break;
    }
  }
  return { closes, ids: plain.ids, links, text: plain.finish() };
}

/** The visible text of an `inline` token. */
export const inlineText = (token: Token | undefined, options: TextOptions): InlineText =>
  readTokens(token?.children ?? [], options);

/** The visible text of a block of HTML. */
export function htmlText(html: string, options: TextOptions): Pick<InlineText, 'ids' | 'text'> {
  const plain = new PlainText(options);
  plain.html(html);
  return { text: plain.finish(), ids: plain.ids };
}

/** The bold words that an `inline` token starts with, when a colon ends or follows them: `**Term**: …` and `**Term:** …`. */
export function leadingTerm(token: Token, options: TextOptions): string | undefined {
  const children = (token.children ?? []).filter(({ content, type }) => type !== 'text' || content);
  if (children[0]?.type !== 'strong_open') return undefined;
  const end = children.findIndex(({ type }) => type === 'strong_close');
  const { text: term } = readTokens(children.slice(1, end), options);
  if (term.endsWith(':')) return term.slice(0, -1).trimEnd() || undefined;
  const { text: rest } = readTokens(children.slice(end + 1), options);
  return rest.startsWith(':') && term !== '' ? term : undefined;
}

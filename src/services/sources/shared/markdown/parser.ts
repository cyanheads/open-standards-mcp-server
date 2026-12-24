/**
 * @fileoverview Markdown and MDX to `markdown-it` tokens, with two block rules of the server's own: one for components, whose inside is Markdown like any other, and one for footnotes.
 * @module src/services/sources/shared/markdown/parser
 */

import MarkdownIt, { type StateBlock, type Token } from 'markdown-it';

/** One tag, as it is written. */
export interface Tag {
  /** The first of two attributes with one name counts. */
  attributes: ReadonlyMap<string, string>;
  /** The position after its `>`. */
  end: number;
  isClosing: boolean;
  /** `<Card … />`. */
  isEmpty: boolean;
  name: string;
  start: number;
}

const MAX_TAG_LENGTH = 4096;
const TAG_START = /<(\/?)([A-Za-z][\w.-]*)(?=[\s/>])/y;
const ATTRIBUTE =
  /([A-Za-z][\w:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^{}]*)\}|([^\s"'=<>`{}]+)))?/g;

/**
 * The tag that starts at `start`. It ends at the first `>` outside quotes and braces, on any later line.
 *
 * Undefined when there is none, when another `<` comes first, or when it is longer than 4,096 characters.
 */
export function readTag(source: string, start: number, limit = source.length): Tag | undefined {
  TAG_START.lastIndex = start;
  const [opening, slash, name] = TAG_START.exec(source) ?? [];
  if (opening === undefined || name === undefined) return undefined;
  const from = start + opening.length;
  const last = Math.min(limit, start + MAX_TAG_LENGTH);
  let at = from;
  let quote = '';
  let braces = 0;
  for (; at < last; at++) {
    const char = source[at];
    if (quote !== '') {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '{') braces++;
    else if (char === '}') braces--;
    else if (braces > 0) continue;
    else if (char === '>') break;
    else if (char === '<') return undefined;
  }
  if (at >= last) return undefined;
  const inside = source.slice(from, at);
  const attributes = new Map<string, string>();
  for (const [, key = '', ...values] of inside.matchAll(ATTRIBUTE)) {
    if (!attributes.has(key))
      attributes.set(key, values.find((value) => value !== undefined) ?? '');
  }
  return {
    attributes,
    end: at + 1,
    isClosing: slash === '/',
    isEmpty: inside.endsWith('/'),
    name,
    start,
  };
}

/** Elements that hold Markdown, as a component does. */
const MARKDOWN_ELEMENTS: ReadonlySet<string> = new Set(['div', 'details', 'summary']);

const isComponent = ({ name }: Tag) => /^[A-Z]/.test(name) || MARKDOWN_ELEMENTS.has(name);

function componentAt(source: string, start: number, limit: number): Tag | undefined {
  const tag = source[start] === '<' ? readTag(source, start, limit) : undefined;
  return tag && isComponent(tag) ? tag : undefined;
}

/** The first component's tag that starts on a line, outside code spans. It can end on a later one. */
function nextComponent(
  source: string,
  from: number,
  lineEnd: number,
  limit: number,
): Tag | undefined {
  const codeOrTag = /`[^`\n]+`|<(?=[/A-Za-z])|\n/g;
  codeOrTag.lastIndex = from;
  let found = codeOrTag.exec(source);
  while (found && found.index < lineEnd) {
    const tag = found[0] === '<' ? componentAt(source, found.index, limit) : undefined;
    if (tag) return tag;
    found = codeOrTag.exec(source);
  }
  return undefined;
}

function pushParagraph(state: StateBlock, content: string, from: number, to: number): void {
  state.push('paragraph_open', 'p', 1).map = [from, to];
  const inline = state.push('inline', '', 0);
  inline.content = content.trim();
  inline.map = [from, to];
  inline.children = [];
  state.push('paragraph_close', 'p', -1);
}

/** The line after a paragraph that begins on `line`: the next empty one, or the next one that starts another block. */
function paragraphEnd(state: StateBlock, line: number, endLine: number): number {
  const starts = state.md.block.ruler.getRules('paragraph');
  const parent = state.parentType;
  state.parentType = 'paragraph';
  let next = line + 1;
  for (; next < endLine && !state.isEmpty(next); next++) {
    const indent = state.sCount[next] ?? 0;
    // Too far in to start a block, or a line that a quote around it goes on with.
    if (indent - state.blkIndent > 3 || indent < 0) continue;
    if (starts.some((rule) => rule(state, next, endLine, true))) break;
  }
  state.parentType = parent;
  return next;
}

/** The `tag` of a token that stands for a line with `:::`. */
export const DIRECTIVE = ':::';

/** `::: tip Note` and the `:::` that closes it. */
function pushDirective(state: StateBlock, written: string, line: number): void {
  const [, kind = '', title = ''] = /^([A-Za-z]*)(.*)$/.exec(written.replace(/^:+\s*/, '')) ?? [];
  const token = state.push(kind === '' ? 'component_close' : 'component_open', DIRECTIVE, 0);
  token.info = kind.toLowerCase();
  token.content = title.trim();
  token.map = [line, line + 1];
}

/**
 * Gives each tag of a component a token of its own, `component_open` or `component_close`, and leaves the lines between them to the parser. Text on a tag's own line is a paragraph.
 *
 * The token has the name in `tag`, the attributes in `attrs`, and `/` in `markup` for a component without content.
 */
function component(
  state: StateBlock,
  startLine: number,
  endLine: number,
  silent: boolean,
): boolean {
  const { src } = state;
  const start = (state.bMarks[startLine] ?? 0) + (state.tShift[startLine] ?? 0);
  const limit = state.eMarks[endLine - 1] ?? src.length;
  const endOf = (line: number) => state.eMarks[line] ?? limit;
  if (src.startsWith(DIRECTIVE, start)) {
    if (silent) return true;
    pushDirective(state, src.slice(start, endOf(startLine)), startLine);
    state.line = startLine + 1;
    return true;
  }
  let tag = componentAt(src, start, limit);
  if (!tag) return false;
  if (silent) return true;

  let line = startLine;
  while (tag) {
    while (endOf(line) < tag.end) line++;
    const type = tag.isClosing ? 'component_close' : 'component_open';
    const token: Token = state.push(type, tag.name, 0);
    token.attrs = [...tag.attributes];
    token.markup = tag.isEmpty ? '/' : '';
    token.map = [startLine, line + 1];
    const lineEnd = endOf(line);
    const next: Tag | undefined = nextComponent(src, tag.end, lineEnd, limit);
    const text = src.slice(tag.end, next?.start ?? lineEnd);
    if (text.trim() !== '') {
      const end = next ? line + 1 : paragraphEnd(state, line, endLine);
      const rest =
        end > line + 1 ? `\n${state.getLines(line + 1, end, state.blkIndent, false)}` : '';
      pushParagraph(state, text + rest, line, end);
      if (!next) line = end - 1;
    }
    tag = next;
  }
  state.line = line + 1;
  return true;
}

/** Makes `[^1]: …` a paragraph of its own. Without it, a footnote that is only an address would be the definition of a link. */
function footnote(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  const start = (state.bMarks[startLine] ?? 0) + (state.tShift[startLine] ?? 0);
  if (!state.src.startsWith('[^', start)) return false;
  const line = state.src.slice(start, state.eMarks[startLine]);
  if (!/^\[\^[^\]\s]+\]:/.test(line)) return false;
  if (silent) return true;
  const end = paragraphEnd(state, startLine, endLine);
  pushParagraph(state, state.getLines(startLine, end, state.blkIndent, false), startLine, end);
  state.line = end;
  return true;
}

function parser(isMdx: boolean) {
  const md = new MarkdownIt({ html: true });
  md.block.ruler.before('html_block', 'component', component, {
    alt: ['paragraph', 'reference', 'blockquote', 'list', 'table'],
  });
  md.block.ruler.before('reference', 'footnote', footnote, { alt: ['paragraph', 'reference'] });
  // MDX has no indented code: components are indented instead.
  if (isMdx) md.disable('code');
  return md;
}

const MARKDOWN = parser(false);
const MDX = parser(true);

/** The tokens of a file without its front matter. */
export const tokensOf = (text: string, isMdx: boolean): Token[] =>
  (isMdx ? MDX : MARKDOWN).parse(text, {});

/**
 * @fileoverview Reads a file of TypeScript types as a page of a specification: one section for each exported declaration, with its comments as text and its code without them. The file is scanned as text and never compiled or run.
 * @module src/services/sources/shared/typescript-types
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type { Block, ParsedSection } from '../../../domain/model.js';
import { anchorsOf } from './markdown/anchors.js';
import { markdownBlocks, uniqueIds } from './markdown-reader.js';

export interface TypesFile {
  /** Whether the publisher has a page of these types at `url`, on which each one that isn't internal has its name in lower case as its anchor. */
  hasAnchors: boolean;
  /** The page's id, `schema`. Each type is `schema#` and its name in lower case. */
  id: string;
  text: string;
  title: string;
  /** The page a person opens, without a fragment. */
  url: string;
}

const cannotRead = (url: string, message: string) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url });

/** White space, comments, strings, words, `=>`, and any other character by itself. A string without its end quote goes to the end of its line, so that no quote is tried twice. */
const TOKEN =
  /\s+|\/\*[\s\S]*?\*\/|\/\/[^\n]*|"[^"\\\n]*(?:\\[\s\S][^"\\\n]*)*"?|'[^'\\\n]*(?:\\[\s\S][^'\\\n]*)*'?|`[^`\\]*(?:\\[\s\S][^`\\]*)*`|[\p{ID_Start}$_][\p{ID_Continue}$]*|=>|[\s\S]/gu;
const HEAD =
  /^export\s+(?:(?:default|declare|abstract|async|const(?=\s+enum\b))\s+)*(interface|type|const|let|var|enum|class|function|namespace)\s+([\p{ID_Start}$_][\p{ID_Continue}$]*)/u;
const MAX_HEAD_LENGTH = 400;
/** Declarations that end at a brace, not at a semicolon. */
const BRACED: ReadonlySet<string> = new Set([
  'interface',
  'enum',
  'class',
  'function',
  'namespace',
]);
const CLOSES: ReadonlyMap<string, string> = new Map([
  ['}', '{'],
  [')', '('],
  [']', '['],
  ['>', '<'],
]);
const DEEPEST = 100;

const isDocComment = (token: string) => token.startsWith('/**') && token !== '/**/';

/** A property with a comment. */
interface Member {
  comment: string;
  /** Its name after those of the properties around it: `sampling`, `context`. */
  path: string[];
}

interface Declaration {
  /** Exact, but for the comments of its members. */
  code: string;
  comment?: string;
  members: Member[];
  name: string;
  /** From the `//` lines right above it. */
  remark?: string;
}

/** An open bracket, or the statement itself. */
interface Scope {
  bracket: string;
  /** The number of brackets around it, its own among them. */
  depth: number;
  /** The property that is being declared in it. */
  key?: string;
  outer?: Scope;
  start: number;
}

/** One statement of the file, from its first word on. */
class Statement {
  readonly #source: string;
  readonly #start: number;
  readonly #comment: string | undefined;
  readonly #kind: string | undefined;
  readonly #name: string | undefined;
  readonly #members: Member[] = [];
  /** Ranges of `source` that are left out of the code. */
  readonly #cuts: [start: number, end: number][] = [];
  #scope: Scope;
  /** A member whose name hasn't been read yet. */
  #unnamed: Member | undefined;

  constructor(source: string, start: number, comment: string | undefined) {
    this.#source = source;
    this.#start = start;
    this.#comment = comment;
    this.#scope = { bracket: '', depth: 0, start };
    [, this.#kind, this.#name] = HEAD.exec(source.slice(start, start + MAX_HEAD_LENGTH)) ?? [];
  }

  /** How many brackets are open. */
  get depth(): number {
    return this.#scope.depth;
  }

  /** @returns Whether the statement ends with this token. */
  add(token: string, start: number): boolean {
    if (/^(?:\s|\/[/*])/.test(token)) {
      if (isDocComment(token) && this.depth > 0) this.#member(token, start);
      return false;
    }
    if (token === '{' || token === '(' || token === '[' || token === '<') {
      this.#scope = { bracket: token, depth: this.depth + 1, outer: this.#scope, start };
      return false;
    }
    const opening = CLOSES.get(token);
    if (opening !== undefined) return this.#close(opening, start);
    if (token === ';' || token === ',') {
      if (token === ';') this.#leaveComparisons();
      delete this.#scope.key;
      return token === ';' && this.depth === 0;
    }
    if (/^[\p{ID_Start}$_"'`]/u.test(token)) this.#word(token, start + token.length);
    return false;
  }

  #word(token: string, end: number): void {
    const { bracket, key } = this.#scope;
    if (bracket !== '{' || key !== undefined) return;
    const isModifier =
      token === 'readonly' && !/^\s*[?:;(]/.test(this.#source.slice(end, end + 20));
    if (!isModifier) this.#named(/^["'`]/.test(token) ? token.slice(1, -1) : token);
  }

  #named(key: string): void {
    this.#scope.key = key;
    this.#unnamed?.path.push(key);
    this.#unnamed = undefined;
  }

  /** A `<` that compares two values is never closed. */
  #leaveComparisons(): void {
    while (this.#scope.bracket === '<' && this.#scope.outer) this.#scope = this.#scope.outer;
  }

  #close(opening: string, at: number): boolean {
    if (opening !== '<') this.#leaveComparisons();
    const { bracket, outer, start } = this.#scope;
    if (bracket !== opening || !outer) return false;
    this.#scope = outer;
    // `[key: string]: …` is the name of a member.
    if (opening === '[' && outer.bracket === '{' && outer.key === undefined) {
      this.#named(this.#source.slice(start, at + 1));
    }
    this.#unnamed = undefined;
    return opening === '{' && this.depth === 0 && BRACED.has(this.#kind ?? '');
  }

  #member(comment: string, start: number): void {
    const path: string[] = [];
    for (let scope: Scope | undefined = this.#scope; scope; scope = scope.outer) {
      if (scope.key !== undefined) path.unshift(scope.key);
    }
    const member = { comment, path };
    this.#members.push(member);
    if (this.#scope.bracket === '{' && this.#scope.key === undefined) this.#unnamed = member;
    this.#cut(start, start + comment.length);
  }

  /** Leaves out a comment, with the lines it has to itself. */
  #cut(start: number, end: number): void {
    const source = this.#source;
    let from = start;
    while (source[from - 1] === ' ' || source[from - 1] === '\t') from--;
    let to = end;
    while (source[to] === ' ' || source[to] === '\t') to++;
    if (source[from - 1] !== '\n' || source[to] !== '\n') {
      this.#cuts.push([start, end]);
      return;
    }
    to++;
    const isAfterGap = source[from - 2] === '\n' || source[from - 2] === '{';
    this.#cuts.push([from, isAfterGap && source[to] === '\n' ? to + 1 : to]);
  }

  /** The declaration, once its last token has been added. Undefined for a statement that exports nothing by name. */
  finish(end: number): Declaration | undefined {
    if (this.#name === undefined) return undefined;
    const kept: string[] = [];
    let at = this.#start;
    for (const [from, to] of this.#cuts) {
      kept.push(this.#source.slice(at, from));
      at = to;
    }
    kept.push(this.#source.slice(at, end));
    return {
      name: this.#name,
      code: kept.join('').trimEnd(),
      members: this.#members,
      ...(this.#comment !== undefined && { comment: this.#comment }),
    };
  }
}

/** A line written for a tool. */
const DIRECTIVE = /^\/\/\s*(?:eslint|tslint|biome|prettier|@ts-)/;

interface FileOfTypes {
  /** The comment at the top, when it isn't that of a declaration. */
  comment?: string;
  /** In order. */
  declarations: Declaration[];
}

/** Throws `source_unavailable` for a file that stops before its last statement does. */
function readDeclarations(source: string, url: string): FileOfTypes {
  const found: Declaration[] = [];
  let header: string | undefined;
  let isTop = true;
  let comment: string | undefined;
  let remarks: string[] = [];
  let statement: Statement | undefined;
  /** The statement that has ended on this line. A comment behind it is about it. */
  let ended: { at: number; declaration?: Declaration } | undefined;
  for (const { 0: token, index } of source.matchAll(TOKEN)) {
    const isOpenEnded = token === '`' || (token === '/' && source[index + 1] === '*');
    if (isOpenEnded) throw cannotRead(url, 'The file of types was cut off.');
    if (!statement) {
      if (/^\s/.test(token)) {
        if (token.includes('\n')) ended = undefined;
        // A plain comment with an empty line after it heads a group of declarations.
        if (!/\n[ \t]*\n/.test(token)) continue;
        remarks = [];
        if (comment !== undefined && !isDocComment(comment)) comment = undefined;
        continue;
      }
      if (ended && /^\/[/*]/.test(token) && !isDocComment(token)) {
        const { at, declaration } = ended;
        ended.at = index + token.length;
        if (declaration) declaration.code += source.slice(at, ended.at);
        continue;
      }
      if (token.startsWith('//')) {
        if (!DIRECTIVE.test(token)) remarks.push(token.slice(2).trim());
        continue;
      }
      if (token.startsWith('/*')) {
        comment = token;
        continue;
      }
      statement = new Statement(source, index, comment);
    }
    const isEnd = statement.add(token, index);
    if (statement.depth > DEEPEST) {
      throw cannotRead(url, 'The file of types is nested too deeply to be read whole.');
    }
    if (!isEnd) continue;
    const at = index + token.length;
    const declaration = statement.finish(at);
    const remark = remarks.join('\n');
    if (declaration) {
      if (remark !== '') declaration.remark = remark;
      found.push(declaration);
    } else if (isTop) header = comment;
    ended = { at, ...(declaration && { declaration }) };
    isTop = false;
    comment = undefined;
    remarks = [];
    statement = undefined;
  }
  if (statement) throw cannotRead(url, 'The file of types was cut off.');
  return { declarations: found, ...(header !== undefined && { comment: header }) };
}

interface Tag {
  name: string;
  /** What follows the name. */
  text: string;
  /** The whole of it. */
  written: string;
}

/** Longer ones are left as they are written. */
const LINK = /\{@link(?:code|plain)?\s([^{}]{0,512})\}/g;

/** `{@link X}` is `X`. `{@link X | words}` and `{@link X words}` are the words. */
const withoutLinks = (text: string) =>
  text.replace(LINK, (_, inside: string) => {
    const [, target = '', words = ''] = /^([^\s|]*)\s*\|?([\s\S]*)$/.exec(inside.trim()) ?? [];
    return words.trim() || target;
  });

/** Splits a comment into its text and its tags. A tag in a code block is part of the code. */
function readComment(comment: string | undefined): { tags: Tag[]; text: string } {
  if (comment === undefined) return { tags: [], text: '' };
  const lines = comment
    .slice(isDocComment(comment) ? 3 : 2, -2)
    .split('\n')
    .map((line) => line.replace(/^\s*\* ?/, ''));
  const text: string[] = [];
  const tags: { lines: string[]; name: string }[] = [];
  let isCode = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) isCode = !isCode;
    const name = isCode ? undefined : /^\s*@([A-Za-z][\w-]*)(?=\s|$)/.exec(line)?.[1];
    if (name !== undefined) tags.push({ name, lines: [line] });
    else (tags.at(-1)?.lines ?? text).push(line);
  }
  return {
    text: withoutLinks(text.join('\n')),
    tags: tags.map(({ lines: own, name }) => {
      const written = withoutLinks(own.join('\n')).trim();
      return { name, written, text: written.slice(name.length + 1).trim() };
    }),
  };
}

/** Tags that file a type under a heading, keep it off the page, or name a file with an example. */
const NOT_TEXT: ReadonlySet<string> = new Set(['category', 'internal', 'example']);

function tagBlocks({ name, text, written }: Tag, url: string): Block[] {
  if (NOT_TEXT.has(name)) return [];
  if (text !== '' && name === 'see') return markdownBlocks(text, url);
  if (text !== '' && name === 'deprecated') {
    return markdownBlocks(text, url).map((block) =>
      block.kind === 'code'
        ? block
        : { ...block, kind: block.kind === 'paragraph' ? 'note' : block.kind, label: 'warning' },
    );
  }
  return [{ kind: 'paragraph', text: written.replace(/\s+/g, ' ') }];
}

/** The property's name and what its comment says of it. Later paragraphs of the comment are blocks of their own. */
function memberBlocks({ comment, path }: Member, url: string): Block[] {
  const { tags, text } = readComment(comment);
  const blocks = [...markdownBlocks(text, url), ...tags.flatMap((tag) => tagBlocks(tag, url))];
  const [first, ...rest] = blocks;
  if (!first || path.length === 0) return blocks;
  const term = path.join('.');
  const named = { kind: 'definition', terms: [term] } satisfies Partial<Block>;
  return first.kind === 'paragraph'
    ? [{ ...first, ...named, text: `${term}\n${first.text}` }, ...rest]
    : [{ ...named, text: term }, ...blocks];
}

/**
 * The page's section, one for each category of its types in order of first use, and one for each type under its category.
 *
 * A type's blocks are its comment, its code, and each property that has a comment. The comments are kept apart from the code because they hold requirements, and code is never searched for those.
 */
export function readTypes(
  { hasAnchors, id: pageId, text, title, url }: TypesFile,
  uniqueId: (id: string) => string = uniqueIds(),
): ParsedSection[] {
  const source = text.replace(/\r\n?/g, '\n').replaceAll('\0', '');
  const { comment: header, declarations } = readDeclarations(source, url);
  if (declarations.length === 0) throw cannotRead(url, 'The file of types has no types in it.');
  const shared = { role: 'body', informative: false } satisfies Partial<ParsedSection>;
  const linked = (anchor: string | undefined) =>
    anchor !== undefined && hasAnchors ? { anchor, url: `${url}#${encodeURI(anchor)}` } : { url };

  const described = (comment: string | undefined): Block[] => {
    const { tags, text: description } = readComment(comment);
    return [...markdownBlocks(description, url), ...tags.flatMap((tag) => tagBlocks(tag, url))];
  };

  const page: ParsedSection = {
    ...shared,
    id: uniqueId(pageId),
    heading: title,
    level: 1,
    url,
    blocks: described(header),
  };
  const anchorOf = anchorsOf('mcp-site');
  /** Each holds a category with its types, or one type that has none. */
  const groups: ParsedSection[][] = [];
  const categories = new Map<string, ParsedSection[]>();
  for (const { code, comment, members, name, remark } of declarations) {
    const { tags } = readComment(comment);
    const category = tags
      .find((tag) => tag.name === 'category')
      ?.text.replaceAll('`', '')
      .trim();
    let group = category ? categories.get(category) : undefined;
    if (category && !group) {
      const anchor = anchorOf(category);
      const section: ParsedSection = {
        ...shared,
        ...linked(anchor),
        id: uniqueId(`${pageId}#${anchor}`),
        heading: category,
        level: 2,
        parent: page.id,
        blocks: [],
      };
      group = [section];
      categories.set(category, group);
      groups.push(group);
    }
    const parent = group?.[0] ?? page;
    const anchor = name.toLowerCase();
    // The publisher's page leaves out internal types and constants without a comment.
    const isOnPage = comment !== undefined && !tags.some((tag) => tag.name === 'internal');
    const section: ParsedSection = {
      ...shared,
      ...linked(isOnPage ? anchor : undefined),
      id: uniqueId(`${pageId}#${anchor}`),
      heading: name,
      level: parent.level + 1,
      parent: parent.id,
      blocks: [
        ...(remark === undefined ? [] : markdownBlocks(remark, url)),
        ...described(comment),
        { kind: 'code', language: 'typescript', text: code },
        ...members.flatMap((member) => memberBlocks(member, url)),
      ],
    };
    if (group) group.push(section);
    else groups.push([section]);
  }
  return [page, ...groups.flat()];
}

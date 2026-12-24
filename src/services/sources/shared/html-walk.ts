/**
 * @fileoverview Walks a publisher's HTML page in one pass: decodes it, supplies the end tags that authors leave out, and reports each element as it opens and closes. No tree is built, and nothing here recurses.
 * @module src/services/sources/shared/html-walk
 */

import { Tokenizer } from 'htmlparser2';

/** Deeper elements are not reported. Their text is. */
const MAX_DEPTH = 256;

const tags = (names: string): ReadonlySet<string> => new Set(names.split(' '));

const VOID = tags(
  'area base basefont bgsound br col embed frame hr img input keygen link meta param source track wbr',
);

/** Elements that stand on lines of their own. The end tag of an inline element never closes one of these. */
const BLOCK = tags(
  'address article aside blockquote body caption center dd details dialog dir div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hgroup html legend li listing main menu nav noscript ol p plaintext pre search section summary table tbody td tfoot th thead tr ul xmp',
);

/** Elements before which a paragraph ends by itself. */
const ENDS_PARAGRAPH = tags(
  'address article aside blockquote center details dialog dir div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr listing main menu nav ol p plaintext pre search section table ul xmp',
);

const HEADINGS = tags('h1 h2 h3 h4 h5 h6');
/** Any other element ends a `head` whose end tag was left out. */
const HEAD_CONTENT = tags(
  'base basefont bgsound link meta noframes noscript script style template title',
);

/** An opening tag that closes the open elements `closes`, looking no further out than an element in `within`. */
interface ImpliedEnd {
  closes: ReadonlySet<string>;
  within: ReadonlySet<string>;
}

const CELLS = tags('td th');
const TABLE = tags('table');
const ROW_GROUPS: ImpliedEnd = { closes: tags('thead tbody tfoot tr caption'), within: TABLE };
const DESCRIPTIONS: ImpliedEnd = { closes: tags('dt dd'), within: tags('dl table td th') };
const PARAGRAPH: ImpliedEnd = {
  closes: tags('p'),
  within: tags('table td th caption button li dd dt section article aside blockquote div'),
};
const LINK: ImpliedEnd = { closes: tags('a'), within: BLOCK };

const IMPLIED_ENDS: ReadonlyMap<string, ImpliedEnd> = new Map([
  ['li', { closes: tags('li'), within: tags('ul ol menu dir table td th') }],
  ['dt', DESCRIPTIONS],
  ['dd', DESCRIPTIONS],
  ['td', { closes: CELLS, within: tags('tr table') }],
  ['th', { closes: CELLS, within: tags('tr table') }],
  ['tr', { closes: tags('tr caption'), within: TABLE }],
  ['thead', ROW_GROUPS],
  ['tbody', ROW_GROUPS],
  ['tfoot', ROW_GROUPS],
]);

/** What an end tag can't reach past. */
const NOTHING: ReadonlySet<string> = new Set();
const LIST_OR_TABLE = tags('ul ol menu dir dl table td th caption');
const TABLE_PART = tags('table td th caption');

function endTagScope(tag: string): ReadonlySet<string> {
  switch (tag) {
    case 'table':
      return NOTHING;
    case 'caption':
    case 'td':
    case 'th':
    case 'tr':
    case 'thead':
    case 'tbody':
    case 'tfoot':
      return TABLE;
    case 'li':
    case 'dt':
    case 'dd':
    case 'p':
      return LIST_OR_TABLE;
    default:
      // A name with a hyphen is an element the page defines for itself, such as `emu-clause`.
      return BLOCK.has(tag) || tag.includes('-') ? TABLE_PART : BLOCK;
  }
}

const FOREIGN = tags('svg math');
/** HTML starts again inside these parts of a drawing or a formula. */
const HTML_INSIDE = tags('foreignobject desc title annotation-xml mi mo mn ms mtext');
/** HTML elements that end a drawing or formula left open. */
const ENDS_FOREIGN = tags(
  'b big blockquote body br center code dd div dl dt em embed h1 h2 h3 h4 h5 h6 head hr i img li listing menu meta nobr ol p pre ruby s small span strong strike sub sup table tt u ul var',
);

const NO_ATTRIBUTES: ReadonlyMap<string, string> = new Map();

/** One element of a page. Its tag and its attributes' names are in lower case. */
export class HtmlElement {
  readonly tag: string;
  /** Values with their character references decoded. The first of two attributes with one name counts. */
  readonly attributes: ReadonlyMap<string, string>;
  readonly parent: HtmlElement | undefined;
  #classes: ReadonlySet<string> | undefined;

  constructor(
    tag: string,
    attributes: ReadonlyMap<string, string>,
    parent: HtmlElement | undefined,
  ) {
    this.tag = tag;
    this.attributes = attributes;
    this.parent = parent;
  }

  /** A URL fragment that lands on the element: its `id`, or the `name` of an `a`. Never empty. */
  get id(): string | undefined {
    const { attributes } = this;
    return attributes.get('id') || (this.tag === 'a' && attributes.get('name')) || undefined;
  }

  /** Whether `class` holds the name. */
  has(name: string): boolean {
    const value = this.attributes.get('class');
    if (value === undefined) return false;
    this.#classes ??= new Set(value.split(/\s+/));
    return this.#classes.has(name);
  }

  /** The nearest element around this one for which `test` holds. */
  closest(test: (element: HtmlElement) => boolean): HtmlElement | undefined {
    let element = this.parent;
    while (element !== undefined && !test(element)) element = element.parent;
    return element;
  }
}

/** Receives a page's elements and text in document order. */
export interface HtmlVisitor {
  /** Called once for each element that was opened and not skipped, in the reverse order. An element that holds nothing, such as `br`, closes at once. */
  close(element: HtmlElement): void;
  /** `skip` leaves out the element with everything in it, and `close` isn't called for it. */
  open(element: HtmlElement): 'skip' | undefined;
  /** A piece of text with its character references decoded. One run of text can come in several pieces. */
  text(text: string): void;
}

interface Frame {
  element: HtmlElement;
  skipped: boolean;
}

/** The open elements of a page, as a browser would nest them. */
class OpenElements {
  readonly #visitor: HtmlVisitor;
  readonly #frames: Frame[] = [];
  /** How many elements of each tag are open, so that a search for one that isn't costs nothing. */
  readonly #open = new Map<string, number>();
  /** Elements past `MAX_DEPTH`, whose end tags must close nothing else. */
  readonly #tooDeep = new Map<string, number>();
  #skipped = 0;
  #foreign = 0;

  constructor(visitor: HtmlVisitor) {
    this.#visitor = visitor;
  }

  get isForeign(): boolean {
    return this.#foreign > 0;
  }

  start(tag: string, attributes: ReadonlyMap<string, string>, isSelfClosing: boolean): void {
    if (this.#foreign > 0 && ENDS_FOREIGN.has(tag)) this.#leaveForeign();
    if (ENDS_PARAGRAPH.has(tag)) this.#impliedEnd(PARAGRAPH);
    const implied = tag === 'a' ? LINK : IMPLIED_ENDS.get(tag);
    if (implied) this.#impliedEnd(implied);
    const inner = this.#frames.at(-1)?.element.tag;
    const endsHead = inner === 'head' && !HEAD_CONTENT.has(tag);
    if (endsHead || (HEADINGS.has(tag) && HEADINGS.has(inner ?? ''))) this.#pop();

    const element = new HtmlElement(tag, attributes, this.#frames.at(-1)?.element);
    if (VOID.has(tag) || (isSelfClosing && this.#foreign > 0)) {
      if (this.#skipped === 0 && this.#visitor.open(element) !== 'skip') {
        this.#visitor.close(element);
      }
      return;
    }
    if (this.#frames.length >= MAX_DEPTH) {
      this.#tooDeep.set(tag, (this.#tooDeep.get(tag) ?? 0) + 1);
      return;
    }
    const skipped = this.#skipped === 0 && this.#visitor.open(element) === 'skip';
    if (skipped) this.#skipped++;
    if (FOREIGN.has(tag)) this.#foreign++;
    this.#frames.push({ element, skipped });
    this.#open.set(tag, (this.#open.get(tag) ?? 0) + 1);
  }

  end(tag: string): void {
    if (tag === 'br') {
      this.start('br', NO_ATTRIBUTES, false);
      return;
    }
    // What follows these end tags still belongs to the page.
    if (tag === 'body' || tag === 'html') return;
    const tooDeep = this.#tooDeep.get(tag);
    if (tooDeep) {
      this.#tooDeep.set(tag, tooDeep - 1);
      return;
    }
    // `</h3>` closes an `h2`, as in a browser.
    const isHeading = HEADINGS.has(tag);
    if (!isHeading && !this.#open.get(tag)) return;
    const scope = endTagScope(tag);
    for (let i = this.#frames.length - 1; i >= 0; i--) {
      const open = this.#frames[i]?.element.tag ?? '';
      if (open === tag || (isHeading && HEADINGS.has(open))) {
        this.#popTo(i);
        return;
      }
      if (scope.has(open)) return;
    }
  }

  text(text: string): void {
    if (this.#skipped === 0) this.#visitor.text(text);
  }

  finish(): void {
    this.#popTo(0);
  }

  #impliedEnd({ closes, within }: ImpliedEnd): void {
    let isOpen = false;
    for (const tag of closes) if (this.#open.get(tag)) isOpen = true;
    if (!isOpen) return;
    let from: number | undefined;
    for (let i = this.#frames.length - 1; i >= 0; i--) {
      const { tag } = this.#frames[i]?.element ?? {};
      if (tag === undefined) break;
      if (closes.has(tag)) from = i;
      else if (within.has(tag)) break;
    }
    if (from !== undefined) this.#popTo(from);
  }

  #leaveForeign(): void {
    for (let i = this.#frames.length - 1; i >= 0; i--) {
      const { tag } = this.#frames[i]?.element ?? {};
      if (tag === undefined || HTML_INSIDE.has(tag)) return;
      if (FOREIGN.has(tag)) {
        this.#popTo(i);
        return;
      }
    }
  }

  #popTo(length: number): void {
    this.#tooDeep.clear();
    while (this.#frames.length > length) this.#pop();
  }

  #pop(): void {
    const frame = this.#frames.pop();
    if (frame === undefined) return;
    const { element, skipped } = frame;
    this.#open.set(element.tag, (this.#open.get(element.tag) ?? 1) - 1);
    if (FOREIGN.has(element.tag)) this.#foreign--;
    if (skipped) this.#skipped--;
    else if (this.#skipped === 0) this.#visitor.close(element);
  }
}

/**
 * Reports a page's elements and text to `visitor`, in one pass whose time is proportional to the page's length.
 *
 * @returns Whether the page's `</html>` was read. False for a page that was cut off, and for one that leaves the tag out.
 */
export function walkHtml(html: string, visitor: HtmlVisitor): boolean {
  const page = (html.startsWith(String.fromCodePoint(0xfeff)) ? html.slice(1) : html).replace(
    /\r\n?/g,
    '\n',
  );
  const elements = new OpenElements(visitor);
  let tag = '';
  let attributes: Map<string, string> | undefined;
  let name = '';
  let value = '';
  let isEnded = false;
  const ignore = () => undefined;
  const tokenizer = new Tokenizer(
    { decodeEntities: true },
    {
      onopentagname(start, end) {
        tag = page.slice(start, end).toLowerCase();
        attributes = undefined;
      },
      onattribname(start, end) {
        name = page.slice(start, end).toLowerCase();
        value = '';
      },
      onattribdata(start, end) {
        value += page.slice(start, end);
      },
      onattribentity(codePoint) {
        value += String.fromCodePoint(codePoint);
      },
      onattribend() {
        attributes ??= new Map();
        if (!attributes.has(name)) attributes.set(name, value);
      },
      onopentagend: () => elements.start(tag, attributes ?? NO_ATTRIBUTES, false),
      onselfclosingtag: () => elements.start(tag, attributes ?? NO_ATTRIBUTES, true),
      onclosetag(start, end) {
        const closed = page.slice(start, end).toLowerCase();
        if (closed === 'html') isEnded = true;
        elements.end(closed);
      },
      ontext: (start, end) => elements.text(page.slice(start, end)),
      ontextentity: (codePoint) => elements.text(String.fromCodePoint(codePoint)),
      oncdata: (start, end, offset) => elements.text(page.slice(start, end - offset)),
      oncomment: ignore,
      ondeclaration: ignore,
      onprocessinginstruction: ignore,
      onend: ignore,
      isInForeignContext: () => elements.isForeign,
    },
  );
  tokenizer.write(page);
  tokenizer.end();
  elements.finish();
  return isEnded;
}

/** A `TextDecoder` for a charset's name, or undefined for a name that isn't one. */
function decoderFor(label: string | undefined): TextDecoder | undefined {
  if (label === undefined) return;
  try {
    return new TextDecoder(label);
  } catch {
    // The encoding standard has no such name.
    return;
  }
}

/** The text of a page read as bytes. Strict UTF-8 comes first, then the charset in `Content-Type`, then the one in a `meta` tag in the first 1,024 bytes, then Windows-1252. */
export function decodeHtml(bytes: Uint8Array, contentType = ''): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    const start = new TextDecoder('windows-1252').decode(bytes.subarray(0, 1024));
    const named = (text: string) => /charset\s*=\s*["']?([\w.:-]+)/i.exec(text)?.[1];
    const decoder =
      decoderFor(named(contentType)) ?? decoderFor(named(start)) ?? new TextDecoder('windows-1252');
    return decoder.decode(bytes);
  }
}

/** The tool that made a page, from its `<meta name="generator">`: `xml2rfc 3.12.10`, `ReSpec 35.4.1`. Undefined when the page names none. */
export function generatorOf(html: string): string | undefined {
  const headEnd = html.search(/<\/head|<body/i);
  let generator: string | undefined;
  walkHtml(headEnd === -1 ? html : html.slice(0, headEnd), {
    open({ tag, attributes }) {
      if (tag === 'meta' && attributes.get('name')?.toLowerCase() === 'generator') {
        generator ??= attributes.get('content')?.trim() || undefined;
      }
      return;
    },
    close: () => undefined,
    text: () => undefined,
  });
  return generator;
}

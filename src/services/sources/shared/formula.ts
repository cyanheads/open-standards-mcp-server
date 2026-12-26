/**
 * @fileoverview Writes a formula in MathML as plain text that still says what is above, below, and beside what: `x^2`, `a/(b+c)`, `√(a+b)`, `∑_(i=0)^(n-1)`, `[a, b; c, d]`. A power is written as `superscript.ts` writes one.
 * @module src/services/sources/shared/formula
 */

import type { HtmlElement } from './html-walk.js';
import { oneLine } from './one-line.js';

/** How firmly a piece holds together, loosest first. A piece that is too loose for its place gets brackets. */
const HOLDS = { sum: 0, fraction: 1, product: 2, power: 3, whole: 4 } as const;

interface Piece {
  holds: (typeof HOLDS)[keyof typeof HOLDS];
  /** Words, which stand apart from the brackets around them, as in `1 if |x|`. */
  isWords?: boolean;
  text: string;
}

const NOTHING: Piece = { holds: HOLDS.whole, text: '' };

const OPENING = /^[([{]$/;
const CLOSING = /^[)\]}]$/;
/** A prime, a degree, an arrow over a vector: signs that belong to what they stand at. `∞` is a value, such as the end of a sum. */
const isMark = (text: string) => /^[^\p{L}\p{N}∞+−-]+$/u.test(text);
/** An operator that takes a part of a product away from the rest, such as `+`, `=`, or a comma. */
const isLoose = (text: string) => /^[^\p{L}\p{N}()[\]{}⋅·×*′'″°.…]+$/u.test(text);

const inBrackets = (piece: Piece, least: Piece['holds']) =>
  piece.holds < least ? `(${piece.text})` : piece.text;

const script = (operator: '^' | '_', text: string) =>
  operator + (/^(?:[\p{L}\p{N}]+|∞|\([^()]*\))$/u.test(text) ? text : `(${text})`);

/** Whether two pieces would run into one: two words, two numbers, or a power and the name after it. */
function runTogether({ isWords, text: left }: Piece, right: Piece): boolean {
  if (!/[\p{L}\p{N}∞)\]}′'°]$/u.test(left.slice(-2))) return false;
  if (isWords) return /^[\p{L}\p{N}([{|‖√]/u.test(right.text);
  if (/^\p{L}{2}/u.test(right.text)) return true;
  const isOpen = /(?:\p{L}{2}|[\^_√](?:[\p{L}\p{N}]+|∞))$/u.test(left);
  return isOpen
    ? /^[\p{L}\p{N}]/u.test(right.text)
    : /\p{N}$/u.test(left) && /^\p{N}/u.test(right.text);
}

/** Pieces side by side. */
function row(pieces: readonly Piece[]): Piece {
  const [first = NOTHING] = pieces;
  if (pieces.length < 2) return first;
  let text = '';
  let before = NOTHING;
  let holds: Piece['holds'] = HOLDS.product;
  let depth = 0;
  /** How many of the pieces stand in the bracket that the first one opens. */
  let inFirst = 0;
  for (const [at, piece] of pieces.entries()) {
    if (CLOSING.test(piece.text)) depth--;
    if (depth === 0 && (piece.holds === HOLDS.sum || isLoose(piece.text))) holds = HOLDS.sum;
    if (OPENING.test(piece.text)) depth++;
    if (depth > 0 && inFirst === at) inFirst++;
    const isFactor =
      piece.holds === HOLDS.fraction &&
      (/[\p{L}\p{N}]$/u.test(before.text.slice(-2)) ||
        /^[\p{L}\p{N}([{√]/u.test(pieces[at + 1]?.text ?? ''));
    const next = isFactor ? { ...piece, text: `(${piece.text})` } : piece;
    text += (runTogether(before, next) ? ' ' : '') + next.text;
    before = next;
  }
  const isBracketed = inFirst === pieces.length - 1 && depth === 0;
  return { holds: isBracketed ? HOLDS.whole : holds, text };
}

function raised(base: Piece, above: Piece): Piece {
  if (above.text === '' || isMark(above.text)) return { ...base, text: base.text + above.text };
  const text = inBrackets(base, HOLDS.whole) + script('^', above.text);
  return { holds: HOLDS.power, text };
}

/** A letter with its index is one name, as `<sub>` leaves it. Anything longer has `_` between its parts. */
function lowered(base: Piece, below: Piece): Piece {
  if (below.text === '' || isMark(below.text)) return { ...base, text: base.text + below.text };
  const isName = /^\p{L}[′']*$/u.test(base.text) && /^[\p{L}\p{N}]+$/u.test(below.text);
  const text = isName
    ? base.text + below.text
    : inBrackets(base, HOLDS.whole) + script('_', below.text);
  return { holds: HOLDS.whole, text };
}

function fenced(parts: readonly Piece[], { attributes }: HtmlElement): Piece {
  const open = attributes.get('open')?.trim() ?? '(';
  const close = attributes.get('close')?.trim() ?? ')';
  const separator = attributes.get('separators')?.trim().slice(0, 1) ?? ',';
  return {
    // Cases have a brace on one side only.
    holds: open && close ? HOLDS.whole : HOLDS.sum,
    text: open + parts.map(({ text }) => text).join(separator) + close,
  };
}

type Layout = (parts: readonly Piece[], element: HtmlElement) => Piece;

/** The elements whose children each have a place of their own. In every other one they stand side by side. */
const LAYOUTS: ReadonlyMap<string, Layout> = new Map<string, Layout>([
  ['msup', ([base = NOTHING, above = NOTHING]) => raised(base, above)],
  ['mover', ([base = NOTHING, above = NOTHING]) => raised(base, above)],
  ['msub', ([base = NOTHING, below = NOTHING]) => lowered(base, below)],
  ['munder', ([base = NOTHING, below = NOTHING]) => lowered(base, below)],
  [
    'msubsup',
    ([base = NOTHING, below = NOTHING, above = NOTHING]) => raised(lowered(base, below), above),
  ],
  [
    'munderover',
    ([base = NOTHING, below = NOTHING, above = NOTHING]) => raised(lowered(base, below), above),
  ],
  [
    'mfrac',
    ([over = NOTHING, under = NOTHING]) => ({
      holds: HOLDS.fraction,
      text: `${inBrackets(over, HOLDS.product)}/${inBrackets(under, HOLDS.power)}`,
    }),
  ],
  [
    'mroot',
    ([base = NOTHING, index = NOTHING]) => raised(base, { ...NOTHING, text: `1/${index.text}` }),
  ],
  ['mfenced', fenced],
  [
    'mtable',
    (rows) => ({
      holds: HOLDS.sum,
      text: rows.flatMap(({ text }) => text || []).join('; '),
    }),
  ],
  [
    'mtr',
    // Some authors give the comma between two cells a cell of its own.
    (cells) => ({
      holds: HOLDS.sum,
      text: cells.flatMap(({ text }) => (text === ',' ? [] : text)).join(', '),
    }),
  ],
]);

const TOKENS: ReadonlySet<string> = new Set(['mi', 'mn', 'mo', 'ms', 'mtext']);

/** Drops the operators that show nothing, such as the invisible times, and the white space around the text. */
const tokenText = (text: string) => oneLine(text.replace(/\p{Cf}+/gu, ''));

/** An open element. */
interface OpenElement {
  end?: () => void;
  parts: Piece[][];
  /** What its children are written into. Absent: each is a part by itself, in `parts`. */
  pieces?: Piece[];
  /** The text of the token that it is or stands in. */
  token?: string[];
}

/** Takes the elements and the text inside a `math` element, in document order. */
export class Formula {
  readonly #pieces: Piece[] = [];
  readonly #open: OpenElement[] = [];

  open(element: HtmlElement): void {
    const token = this.#open.at(-1)?.token;
    if (token) {
      this.#open.push({ parts: [], token });
      return;
    }
    const into = this.#place();
    const layout = LAYOUTS.get(element.tag);
    if (layout) {
      const own: Piece[][] = [];
      this.#open.push({ parts: own, end: () => into.push(layout(own.map(row), element)) });
    } else if (element.tag === 'msqrt') {
      const own: Piece[] = [];
      const end = () => {
        const text = `√${inBrackets(row(own), HOLDS.whole)}`;
        into.push({ holds: HOLDS.power, text });
      };
      this.#open.push({ parts: [], pieces: own, end });
    } else if (TOKENS.has(element.tag)) {
      const own: string[] = [];
      const end = () => {
        const text = tokenText(own.join(''));
        const isWords = element.tag === 'mtext' && /\p{L}/u.test(text);
        if (text !== '') into.push({ holds: HOLDS.whole, isWords, text });
      };
      this.#open.push({ parts: [], token: own, end });
    } else this.#open.push({ parts: [], pieces: into });
  }

  close(): void {
    this.#open.pop()?.end?.();
  }

  /** White space between the elements is only how the source is laid out. */
  text(text: string): void {
    const token = this.#open.at(-1)?.token;
    if (token) token.push(text);
    else if (/\S/.test(text)) this.#place().push({ holds: HOLDS.whole, text: tokenText(text) });
  }

  /** What the next child of the open element is written into. */
  #place(): Piece[] {
    const { parts, pieces } = this.#open.at(-1) ?? { parts: [], pieces: this.#pieces };
    if (pieces) return pieces;
    const part: Piece[] = [];
    parts.push(part);
    return part;
  }

  toString(): string {
    return row(this.#pieces).text;
  }
}

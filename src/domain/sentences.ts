/**
 * @fileoverview Finds where the sentences of a block begin and end.
 * @module src/domain/sentences
 */

/** `[start, end)` offsets into the text that was split. */
export type SentenceSpan = readonly [start: number, end: number];

/** Abbreviations that never end a sentence, without their last period. */
const ABBREVIATIONS: ReadonlySet<string> = new Set([
  'a.k.a',
  'approx',
  'cf',
  'dr',
  'e.g',
  'eg',
  'esp',
  'et',
  'et.al',
  'excl',
  'i.e',
  'ie',
  'incl',
  'mr',
  'mrs',
  'n.b',
  'prof',
  'resp',
  'u.s',
  'viz',
  'vs',
  'w.r.t',
]);

/** Abbreviations that a number follows. Before anything else they are a word that ends its sentence: "the answer is no.", "200 ms." */
const BEFORE_A_NUMBER: ReadonlySet<string> = new Set([
  'app',
  'art',
  'ch',
  'chap',
  'chaps',
  'ed',
  'eds',
  'eq',
  'eqn',
  'eqs',
  'ex',
  'fig',
  'figs',
  'no',
  'nos',
  'p',
  'par',
  'para',
  'paras',
  'pp',
  'pt',
  'ref',
  'refs',
  'rev',
  'sec',
  'secs',
  'sect',
  'sects',
  'ser',
  'tab',
  'ver',
  'vol',
]);

/** Abbreviations that stand at the end of a list or a name, and end the sentence when a capital follows. */
const BEFORE_A_CAPITAL: ReadonlySet<string> = new Set(['al', 'co', 'corp', 'etc', 'inc', 'ltd']);

/** What stands before a single capital that is a variable or names a part: "is a member of R. A relation", "in Appendix B. The client". An initial follows a comma, a name, or one of the three words left out: "and J. Postel". */
const BEFORE_A_LETTER =
  /(?:^|\s)(?!(?:and|by|or)\s)(?:\p{Ll}[\p{Ll}-]*|Annex|Appendix|Area|Case|Class|Clause|Figure|Group|Level|Method|Option|Part|Section|Step|Table|Type)\s$/u;

/** Words that open a sentence and are nobody's surname. */
const OPENS_A_SENTENCE =
  /^(?:A|All|An|Any|As|At|Each|For|From|How|However|If|In|It|Its|No|Note|On|Otherwise|See|Since|Such|That|The|Then|There|Therefore|These|They|This|Those|Thus|To|When|Where|While|With)\s/;

/** The longest abbreviation or label that is looked for, and how far back a word is read. */
const WORD_LENGTH = 24;

const isSpace = (code: number) =>
  code === 0x20 ||
  (code >= 0x09 && code <= 0x0d) ||
  code === 0xa0 ||
  (code > 0xff && /\s/.test(String.fromCharCode(code)));
const isQuote = (code: number) =>
  code === 0x22 || code === 0x27 || code === 0x60 || (code >= 0x2018 && code <= 0x201f);
const isOpening = (code: number) => code === 0x28 || code === 0x5b;
const isClosing = (code: number) => code === 0x29 || code === 0x5d;
const isStop = (code: number) => code === 0x2e || code === 0x21 || code === 0x3f;
const isLowercase = (character: string) => /\p{Ll}/u.test(character);
const isUppercase = (character: string) => /\p{Lu}/u.test(character);

/** Offsets of brackets that nothing closes. Round and square ones match each other, because an interval is written `[0, 1)`. */
function unclosedBrackets(text: string): ReadonlySet<number> {
  const unclosed = new Set<number>();
  let closing = 0;
  for (let i = text.length - 1; i >= 0; i--) {
    const code = text.charCodeAt(i);
    if (isClosing(code)) closing++;
    else if (isOpening(code)) {
      if (closing > 0) closing--;
      else unclosed.add(i);
    }
  }
  return unclosed;
}

/** The word that runs up to `end`, without an opening bracket or quote. Empty when it is longer than any abbreviation. */
function wordBefore(text: string, end: number, floor: number): string {
  let start = end;
  while (start > floor) {
    const code = text.charCodeAt(start - 1);
    if (isSpace(code) || isOpening(code) || isQuote(code)) break;
    if (end - start === WORD_LENGTH) return '';
    start--;
  }
  return text.slice(start, end);
}

/** Whether the stop at `stop`, whose closing quotes and brackets run to `end`, ends the sentence that began at `start`. `next` is the first character after the white space. */
function endsSentence(
  text: string,
  start: number,
  stop: number,
  end: number,
  next: number,
): boolean {
  let first = stop;
  while (first > start && stop - first < WORD_LENGTH && isStop(text.charCodeAt(first - 1))) first--;
  const before = first > start ? text.charCodeAt(first - 1) : 0x20;
  const following = String.fromCodePoint(text.codePointAt(next) ?? 0x20);
  // A mark that stands alone is an operator, or an ellipsis between words: `a ? b : c`, `1, 2, ... n`.
  if (isSpace(before)) return false;
  if (end > stop + 1) {
    // The mark is all that the quotes hold: the "." character.
    if (isQuote(before) && isQuote(text.charCodeAt(stop + 1))) return false;
    // What was quoted or bracketed ended, and the sentence around it goes on.
    if (isLowercase(following)) return false;
  }
  // `Boolean! to avoid`, `=?base64? and`: a type and a prefix. Only a period stands before a lowercase name.
  if (first < stop || text.charCodeAt(stop) !== 0x2e) return !isLowercase(following);

  const word = wordBefore(text, stop, start);
  // A number or letter that opens the sentence is its label: `3.`, `A.1.`
  if (stop - word.length === start && /^(?:[a-z]|(?:[a-z]\.?)?\d+(?:\.\d+)*)$/i.test(word))
    return false;
  // `non-U.S.`, `Sun, S.-T.`
  const part = word.slice(word.lastIndexOf('-') + 1);
  const lower = part.toLowerCase();
  if (ABBREVIATIONS.has(lower)) return false;
  if (BEFORE_A_NUMBER.has(lower)) return !/[\p{N}\p{Ll}(§]/u.test(following);
  if (BEFORE_A_CAPITAL.has(lower)) return isUppercase(following);
  if (/^\p{L}$/u.test(part)) {
    if (isLowercase(following)) return false;
    // An initial stands before a surname.
    if (isUppercase(part) && isUppercase(following)) {
      return (
        OPENS_A_SENTENCE.test(text.slice(next, next + WORD_LENGTH)) ||
        BEFORE_A_LETTER.test(text.slice(Math.max(start, stop - 1 - WORD_LENGTH), stop - 1))
      );
    }
  }
  return true;
}

/**
 * The sentences of one block, in order, without the white space between them. A block with no sentence mark is one sentence, and white space alone is none.
 *
 * A sentence in brackets stays with the one around it. A sentence may start with a lowercase name: `id_token_hint is …`. Time is proportional to the length, since no character is looked at from further than 24 characters away.
 */
export function splitSentences(text: string): SentenceSpan[] {
  const spans: SentenceSpan[] = [];
  const unclosed = unclosedBrackets(text);
  let depth = 0;
  let start = -1;
  /** The last mark that may end the sentence, and the end of the quotes and brackets that close after it. */
  let stop = -1;
  let end = 0;
  let lastText = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (isSpace(code)) continue;
    if (start === -1) start = i;
    if (stop !== -1) {
      const closes = isClosing(code) || isQuote(code);
      if (lastText === i && closes) end = i + 1;
      else {
        if (lastText < i && depth === 0 && endsSentence(text, start, stop, end, i)) {
          spans.push([start, end]);
          start = i;
        }
        stop = -1;
      }
    }
    lastText = i + 1;
    if (isOpening(code)) {
      if (!unclosed.has(i)) depth++;
    } else if (isClosing(code)) depth = Math.max(0, depth - 1);
    else if (isStop(code)) {
      stop = i;
      end = i + 1;
    }
  }
  if (start !== -1) spans.push([start, lastText]);
  return spans;
}

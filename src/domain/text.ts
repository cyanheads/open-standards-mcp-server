/**
 * @fileoverview Decides which spellings are the same name, term, or query. Everything here is for matching: a publisher's text is stored and shown as it was printed.
 * @module src/domain/text
 */

/** Characters by code point, for a character class: a source file shows most of these as look-alikes. */
const range = (from: number, to: number = from) =>
  `${String.fromCodePoint(from)}-${String.fromCodePoint(to)}`;

/** Curly and low quotes, the prime, and the modifier apostrophe. */
const SINGLE_QUOTES = new RegExp(
  `[${range(0x2018, 0x201b)}${range(0x2032)}${range(0x02bc)}]`,
  'gu',
);
const DOUBLE_QUOTES = new RegExp(`[${range(0x201c, 0x201f)}${range(0x2033)}]`, 'gu');
/** Every dash, and the minus sign, which is a symbol to Unicode. */
const DASHES = new RegExp(`[\\p{Pd}${range(0x2212)}]`, 'gu');
/** The accents of Latin, Greek, and Cyrillic. Marks of other scripts tell words apart. */
const ACCENTS = new RegExp(`[${range(0x0300, 0x036f)}]`, 'gu');
/** Compatibility decomposition would spell these out as letters. */
const TRADEMARK_SIGNS = new RegExp(`[${range(0x2120)}${range(0x2122)}]`, 'gu');
/** The sign in letters, right after a name: `STIX(TM)`. After a space the letters are an acronym. */
const SPELLED_TRADEMARK = /(?<=\p{L})\(TM\)/giu;

/**
 * One spelling for text that differs only in how it was typed: NFC, straight quotes, `-` for every dash, one space for any run of white space, and no invisible characters. Case and accents stay.
 *
 * Unicode's stream-safe format allows 30 marks on one letter, and marks past that are dropped.
 */
export function normaliseText(text: string): string {
  return text
    .replace(/\p{Cf}+/gu, '')
    .replace(/(\p{M}{30})\p{M}+/gu, '$1')
    .normalize('NFC')
    .replace(SINGLE_QUOTES, "'")
    .replace(DOUBLE_QUOTES, '"')
    .replace(DASHES, '-')
    .replace(/[\p{Z}\p{Cc}]+/gu, ' ')
    .trim();
}

/** Letters and digits, joined by single dots or by plus signs, with any plus signs that follow: `1.3`, `C++`, `foo+json`. */
const KEY_WORD = /[\p{L}\p{N}\p{M}]+(?:(?:\.|\++)[\p{L}\p{N}\p{M}]+)*\+*/gu;
/** A number, alone after a `v` or joined to the word before it: `v2`, `TLSv1.3`, `IPv6`, `OAuth2`, `SHA256`. */
const JOINED_NUMBER = /^(?:(\p{L}{2,}?)?v|(\p{L}+))(\d+(?:\.\d+)*)$/iu;

/** The words of a key without accents, in the case they were written in, and without the words that only announce a version: `Level 2`, `Version 2`, `v2`, and `2` are one. A number is a word of its own, whether it was joined to the one before it or not. */
function keyWords(text: string): string[] {
  const folded = normaliseText(text)
    .replace(TRADEMARK_SIGNS, ' ')
    .normalize('NFKD')
    .replace(ACCENTS, '')
    .replace(/&/g, ' and ');
  const written = folded.match(KEY_WORD) ?? [];
  const words = written.flatMap(
    (word) =>
      JOINED_NUMBER.exec(word)
        ?.slice(1)
        .filter((part) => part !== undefined) ?? [word],
  );
  return words.filter(
    (word, i) => !(/^(?:level|version|v)$/i.test(word) && /^\d/.test(words[i + 1] ?? '')),
  );
}

/** Drops `words` from `from`, unless nothing else is there. */
function without(from: string[], words: ReadonlySet<string>): string[] {
  const kept = from.filter((word) => !words.has(word.toLowerCase()));
  return kept.length > 0 ? kept : from;
}

const TITLE_FILLER: ReadonlySet<string> = new Set([
  'the',
  'standard',
  'specification',
  'spec',
  'module',
]);

/**
 * The key of a title or short name. Two names are the same document's when their keys are equal.
 *
 * Text with no letter or digit is its own key.
 */
export function nameKey(name: string): string {
  const words = keyWords(name.replace(SPELLED_TRADEMARK, ' '));
  const key = without(words, TITLE_FILLER).join(' ').toLowerCase();
  return key || normaliseText(name).toLowerCase();
}

const ARTICLE: ReadonlySet<string> = new Set(['the']);

/** Words that would lose their S and become another term: each has a neighbour without it in the NIST glossary or the web specifications, as TTLS has TTL. */
const NOT_PLURAL: ReadonlySet<string> = new Set([
  'acts',
  'adcs',
  'adds',
  'apns',
  'asms',
  'bias',
  'bios',
  'caas',
  'caesars',
  'cccs',
  'cifs',
  'cjis',
  'cmcs',
  'cors',
  'cots',
  'csms',
  'dbms',
  'dias',
  'fips',
  'fors',
  'ftps',
  'hips',
  'https',
  'iacs',
  'idms',
  'idps',
  'isms',
  'kmps',
  'ldaps',
  'nids',
  'ntls',
  'pacs',
  'paos',
  'pkcs',
  'rtls',
  'rtos',
  'sans',
  'scas',
  'scms',
  'sips',
  'ssms',
  'taps',
  'ttls',
]);

const IRREGULAR_PLURALS: ReadonlyMap<string, string> = new Map([
  ['children', 'child'],
  ['criteria', 'criterion'],
  ['indices', 'index'],
  ['matrices', 'matrix'],
  ['vertices', 'vertex'],
]);

/**
 * One form for a word and its plural. It is a key and not always a word: `response` and `responses` both give `respon`.
 *
 * `-ie` goes with `-y` because of `cookies`, and a final `e` after a hiss is dropped because of `caches`: neither plural shows which singular it has. A word of three letters that ends in S is an acronym far more often than a plural (`DNS`, `TLS`), unless the capitals say otherwise (`IDs`).
 */
function singularKey(word: string): string {
  const lower = (/^\p{Lu}[\p{Lu}\p{N}]+s$/u.test(word) ? word.slice(0, -1) : word).toLowerCase();
  if (NOT_PLURAL.has(lower) || /^.{0,2}s$/u.test(lower)) return lower;
  const irregular = IRREGULAR_PLURALS.get(lower);
  if (irregular !== undefined) return irregular;
  if (/..ies?$/u.test(lower)) return lower.replace(/ies?$/, 'y');
  const stem = lower.replace(/(?<=[sxz]|[cs]h)es?$/, '');
  if (NOT_PLURAL.has(stem)) return stem;
  // Short stems take their `e` back, so that `case` and `phase` stay clear of the acronyms CAS and PHA.
  if (stem !== lower && /^.{0,3}s$/u.test(stem)) return `${stem}e`;
  return stem.replace(/(?<!s)s$/, '');
}

/**
 * The key of a defined term. Case, accents, punctuation, and a plural last word make no difference.
 *
 * It keeps the words that `nameKey()` drops from titles: a `module map` is not a `map`.
 */
export function termKey(term: string): string {
  const words = without(keyWords(term), ARTICLE);
  const last = words.pop();
  if (last === undefined) return normaliseText(term).toLowerCase();
  return [...words.map((word) => word.toLowerCase()), singularKey(last)].join(' ');
}

/** Words that carry no meaning in a search. */
export const FUNCTION_WORDS: ReadonlySet<string> = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'can',
  'do',
  'does',
  'for',
  'from',
  'how',
  'i',
  'if',
  'in',
  'is',
  'it',
  'its',
  'of',
  'on',
  'or',
  'that',
  'the',
  'there',
  'this',
  'to',
  'what',
  'when',
  'where',
  'which',
  'who',
  'why',
  'with',
]);

/** A question words a requirement in its own way, and the clause that answers "must a server send it?" can say MAY. */
const REQUIREMENT_WORDS: ReadonlySet<string> = new Set(['may', 'must', 'shall', 'should']);

/** Each word of a query is a list for the index to go through, so this bounds what one search costs. `SearchStore.query()` applies it, since only the index knows which spellings are one word: `café` and `cafe`, `client` and `clients`. */
export const MAX_QUERY_WORDS = 16;
/** The most different spellings that the index is asked about for one query. */
const MOST_SPELLINGS = 128;

/** One word or phrase of a query. */
export interface QueryTerm {
  /** As the caller wrote it, without quotes. */
  text: string;
  /** Letters and digits only, so that they can't be read as FTS5 syntax. More than one is a phrase: join them with spaces inside one pair of double quotes. */
  words: string[];
}

export interface ParsedQuery {
  /** Each word that stood in quotes by itself, without them. The index knows no more than its stem, so whoever has the text has to look for the word. */
  asWritten: string[];
  /** What was past the 128th different spelling, as written. */
  leftOut: string[];
  /** Empty when the query has no letter or digit. */
  terms: QueryTerm[];
}

/**
 * Splits a query into words and phrases. Text in double quotes is a phrase, and so is a word with punctuation inside, such as `Retry-After`. A quote with no partner is ignored.
 *
 * Function words outside quotes are dropped while other words remain. A repeated term counts once, whatever its case. It reads 128 different spellings, and a phrase that runs past the last of them keeps the words before it.
 *
 * @param isQuestion Whether `must`, `shall`, `should`, and `may` outside quotes are dropped as well, while a word other than `not` remains.
 */
export function queryTerms(query: string, isQuestion = false): ParsedQuery {
  const pieces = normaliseText(query).split('"');
  const written = pieces.flatMap((piece, i) => {
    const quoted = i % 2 === 1 && i < pieces.length - 1;
    return (quoted ? [piece.trim()] : piece.split(' ')).map((text) => {
      // The "s" of "client's" is a word of its own in the index, where only a quotation needs it.
      const plain = quoted ? text : text.replace(/(?<=\p{L})['’]s(?![\p{L}\p{N}\p{M}])/giu, '');
      const words: string[] = plain.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
      const key = words.join(' ').toLowerCase();
      return { key, quoted, text, words };
    });
  });
  const searchable = written.filter(({ words }) => words.length > 0);
  const meaningful = searchable.filter(({ key, quoted }) => quoted || !FUNCTION_WORDS.has(key));
  const topic = meaningful.filter(({ key, quoted }) => quoted || !REQUIREMENT_WORDS.has(key));
  const hasTopic = isQuestion && topic.some(({ key }) => key !== 'not');
  const wanted = hasTopic ? topic : meaningful.length > 0 ? meaningful : searchable;

  const terms: QueryTerm[] = [];
  const leftOut: string[] = [];
  const seenTerms = new Set<string>();
  const seenWords = new Set<string>();
  for (const { key, text, words } of wanted) {
    if (seenTerms.has(key)) continue;
    seenTerms.add(key);
    const cut = words.findIndex((word) => {
      const isNew = !seenWords.has(word.toLowerCase());
      if (isNew && seenWords.size === MOST_SPELLINGS) return true;
      seenWords.add(word.toLowerCase());
      return false;
    });
    if (cut === -1) {
      terms.push({ text, words });
      continue;
    }
    if (cut > 0) {
      const kept = words.slice(0, cut);
      terms.push({ text: kept.join(' '), words: kept });
    }
    leftOut.push(cut > 0 ? words.slice(cut).join(' ') : text);
  }
  const asWritten = wanted.flatMap(({ quoted, text }) =>
    quoted && !text.includes(' ')
      ? text.replace(/^[^\p{L}\p{N}\p{M}]+|[^\p{L}\p{N}\p{M}]+$/gu, '')
      : [],
  );
  return { asWritten: [...new Set(asWritten)], terms, leftOut };
}

/** Whether a text has a word just as it is written here, whole, and in any case. */
export function hasAsWritten(text: string, word: string): boolean {
  const whole = `(?<![\\p{L}\\p{N}\\p{M}])${RegExp.escape(word)}(?![\\p{L}\\p{N}\\p{M}])`;
  return new RegExp(whole, 'iu').test(normaliseText(text));
}

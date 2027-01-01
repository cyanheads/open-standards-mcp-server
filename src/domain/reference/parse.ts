/**
 * @fileoverview `parseReference()`: splits a citation, as someone typed or pasted it, into the document it names and the place inside it. Pure, and it asks no catalog.
 * @module src/domain/reference/parse
 */

import { controlId } from '../address.js';
import type { Locator, ParsedReference, ReferenceTarget } from '../model.js';
import { nameKey, normaliseText } from '../text.js';
import { HAND_NAMES } from './names.js';
import { matchIdentifier } from './patterns.js';
import { decodeEscapes, fragmentLocator, readUrl, urlBody } from './urls.js';
import { isoDate, lastDay } from './versions.js';

/** The longest citation that is read, in characters. */
export const MAX_REFERENCE_LENGTH = 500;

/** An identifier inside a text that is not one citation. */
export interface Mention {
  /** The place its address names, when it is a URL with a fragment. */
  locator?: Locator;
  /** Its words as a key, when it is a name without a number: `graphql`. */
  name?: string;
  target: ReferenceTarget;
}

/** What `parseReference()` gives. */
export interface ParsedCitation extends ParsedReference {
  /** Set only on a target of kind `name`: the identifiers in the text, in order. `RFC 2119 and RFC 8174` has two. */
  mentions?: Mention[];
  /** Set only on a target of kind `name`: the page of the MCP specification that it is when no document has the name, as in `MCP tools`. `locator` is then a place on that page, and `placeOnPage()` joins the two. */
  page?: string;
  /** Set with `mentions`: `nameKey()` of the text without them. */
  unmentioned?: string;
  /** Set when a name was split from an address, or an identifier from words after it: `nameKey()` of the two together, since both can be one title, as in "Considerations for G.723 Annex A" and "SAML Conformance Clause for AS4/ebMS". */
  whole?: string;
  /** The half that names the document, as written. It can be an entry's id, copied from an earlier answer. */
  written?: string;
}

const BRACKETS: ReadonlyMap<string, string> = new Map([
  ['[', ']'],
  ['(', ')'],
  ['<', '>'],
  ['{', '}'],
]);
const CLOSING = new Set(BRACKETS.values());
const QUOTES = new Set(['"', "'", '`']);

/** Whether the first character's bracket or quote closes at the last one. */
function isWrapped(text: string): boolean {
  const first = text[0] ?? '';
  if (QUOTES.has(first)) return text.length > 1 && text.indexOf(first, 1) === text.length - 1;
  const close = BRACKETS.get(first);
  if (close === undefined) return false;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === first) depth++;
    else if (text[i] === close && --depth === 0) return i === text.length - 1;
  }
  return false;
}

/** Drops brackets without a partner from both ends: what a cut or a careless copy leaves. */
function dropStrayBrackets(text: string): string {
  const open: number[] = [];
  const stray = new Set<number>();
  for (let i = 0; i < text.length; i++) {
    const char = text[i] ?? '';
    if (BRACKETS.has(char)) open.push(i);
    else if (CLOSING.has(char)) {
      if (BRACKETS.get(text[open.at(-1) ?? -1] ?? '') === char) open.pop();
      else stray.add(i);
    }
  }
  for (const i of open) stray.add(i);
  let from = 0;
  let to = text.length;
  while (from < to && stray.has(from)) from++;
  while (to > from && stray.has(to - 1)) to--;
  return text.slice(from, to);
}

/** Drops what surrounds a citation and is no part of it: brackets, quotes, a leading `see`, `cf.`, or `per`, a bibliography's number, and closing punctuation. */
function unwrap(text: string): string {
  let inside = text;
  // Each round removes one layer, and a citation has few: `(see [RFC9110]),`.
  for (let round = 0; round < 6; round++) {
    const before = inside;
    let end = inside.length;
    while (end > 0 && ' ,;:.'.includes(inside[end - 1] ?? '')) end--;
    inside = dropStrayBrackets(inside.slice(0, end).trimStart())
      .trim()
      .replace(/^(?:see|cf\.?|per) (?=\S)/, '')
      // "Per Hop Behavior Identification Codes" is a title.
      .replace(/^(?:See|Cf\.?|Per) (?=\D*\d)/, '')
      .replace(/^\[\d{1,3}\] ?(?=\S)/, '');
    if (isWrapped(inside)) inside = inside.slice(1, -1).trim();
    if (inside === before) break;
  }
  return inside;
}

type MarkerKind =
  'fragment' | 'section' | 'appendix' | 'page' | 'line' | 'criterion' | 'control' | 'example';

const MARKER_KINDS: ReadonlyMap<string, MarkerKind> = new Map<string, MarkerKind>([
  ['app', 'appendix'],
  ['ann', 'appendix'],
  ['p', 'page'],
  ['pp', 'page'],
  ['pag', 'page'],
  ['lin', 'line'],
  ['sc', 'criterion'],
  ['suc', 'criterion'],
  ['con', 'control'],
  ['exa', 'example'],
]);

/** A word or sign that announces an address. Sticky, so that a scan can try it at one place at a time. */
const MARKER =
  /(?:§+|#(?=\S)|(?:sections?|sects?|secs?|clauses?|chapters?|appendix|appendices|annex|pages?|pp?|lines?|success criteri(?:on|a)|sc|controls?|examples?)(?![\w-])\.?) ?/iy;

interface Marker {
  /** `§`, which announces a place and nothing else. */
  isSign: boolean;
  kind: MarkerKind;
  length: number;
}

function markerAt(text: string, at: number): Marker | undefined {
  const isSign = text[at] === '§' || text[at] === '#';
  const previous = text[at - 1] ?? ' ';
  // `§§` is one marker, and a word starts after something that isn't part of a word.
  if (isSign ? previous === '§' : /[\w-]/.test(previous)) return undefined;
  MARKER.lastIndex = at;
  const printed = MARKER.exec(text)?.[0];
  if (printed === undefined) return undefined;
  const word = printed.toLowerCase().replace(/[ .]/g, '');
  const kind = printed[0] === '#' ? 'fragment' : (MARKER_KINDS.get(word.slice(0, 3)) ?? 'section');
  return { isSign: printed[0] === '§', kind, length: printed.length };
}

const REQUIREMENT = /^\[?(mqtt-\d+(?:\.\d+)+-\d+)\]?$/i;
/** `SC 1.4.11`, which only WCAG has. */
const CRITERION = /^(?:sc|success criterion) (\d\.\d{1,2}\.\d{1,2})$/i;
/** `15.6.4`, `B.3`, `A`, `03.01.01`. */
const NUMBER = /^(?:appendix |annex )?((?:[a-z]|\d+)(?:\.(?:[a-z]|\d+))*)\.?$/i;
/** The numbers of the Cybersecurity Framework and the Secure Software Development Framework: `GV.OC-01`, `PO.1.1`. */
const FRAMEWORK_ITEM = /^[a-z]{2}\.(?:[a-z]{2}(?:-\d{1,2})?|\d+(?:\.\d+)?)$/i;
const RANGE = /^\d+(?: ?- ?\d+)?$/;

/** An address that needs no word before it to be one. */
function plainAddress(text: string): Locator | undefined {
  const requirement = REQUIREMENT.exec(text)?.[1];
  if (requirement !== undefined) return { kind: 'requirement', value: requirement.toUpperCase() };
  const control = controlId(text);
  if (control !== undefined) return { kind: 'control', value: control };
  if (FRAMEWORK_ITEM.test(text)) return { kind: 'control', value: text.toUpperCase() };
  const number = NUMBER.exec(text)?.[1];
  return number === undefined ? undefined : { kind: 'number', value: number.toUpperCase() };
}

/** The place `value` names after a marker of `kind`, or undefined when it can't be one. `anyCase` lets a heading start with a small letter. */
function addressAfter(kind: MarkerKind, value: string, anyCase: boolean): Locator | undefined {
  const address = unwrap(value);
  if (address === '') return undefined;
  switch (kind) {
    case 'fragment':
      return fragmentLocator(address);
    case 'page':
    case 'line':
      return RANGE.test(address) ? { kind, value: address.replaceAll(' ', '') } : undefined;
    case 'example':
      return /^\d+$/.test(address) ? { kind, value: address } : undefined;
    case 'control': {
      const plain = plainAddress(address);
      return plain?.kind === 'control' ? plain : undefined;
    }
    case 'criterion':
      if (/^\d+\.\d+\.\d+$/.test(address)) return { kind, value: address };
      return /^\d/.test(address) ? { kind: 'text', value: address } : undefined;
    case 'appendix':
      // `Appendix II` of RFC 959.
      return /^(?:[a-z]|[ivx]{2,5})(?![a-z])/i.test(address)
        ? (plainAddress(address) ?? { kind: 'text', value: address })
        : undefined;
    case 'section': {
      const plain = plainAddress(address);
      if (plain) return plain;
      const isQuoted = address !== value.trim() && /^["'`]/.test(value.trim());
      return anyCase || isQuoted || /^[\p{Lu}\p{N}]/u.test(address)
        ? { kind: 'text', value: address }
        : undefined;
    }
    default:
      return kind satisfies never;
  }
}

/** The place that a text names which begins with a marker. A heading keeps the marker's word beside it. */
function markedPlace(text: string, marker: Marker, anyCase: boolean): Locator | undefined {
  const place = addressAfter(marker.kind, text.slice(marker.length), anyCase);
  const isWord = /^\p{L}/u.test(text);
  return place?.kind === 'text' && isWord ? { ...place, heading: unwrap(text) } : place;
}

/**
 * The place a text names when no document stands beside it: `15.6.4`, `§15.6.4`, `AC-2(3)`, `#tool-names`, `Idempotent Methods`. Undefined for a blank one.
 *
 * `text` and `anchor` are looked up the same way, since a word can be either.
 */
export function parseLocator(text: string): Locator | undefined {
  const written = unwrap(normaliseText(text));
  if (written === '') return undefined;
  const marker = markerAt(written, 0);
  const marked = marker && markedPlace(written, marker, true);
  return (
    marked ??
    plainAddress(written) ?? {
      kind: /^\S*[\d\-_#/.:]\S*$/.test(written) ? 'anchor' : 'text',
      value: decodeEscapes(written),
    }
  );
}

/** `parseLocator()` for an address that a call gave. One with nothing in it, such as `""`, names no section, and an answer has to say so. */
export const requireLocator = (text: string): Locator =>
  parseLocator(text) ?? { kind: 'text', value: text };

interface Cut {
  document: string;
  locator: Locator;
}

const isIdentifier = (text: string) => matchIdentifier(unwrap(text)) !== undefined;

/** `Section 15.6.4 of RFC 9110`, `Section 5.3 [RFC7231]`, `AC-2(3) in SP 800-53`: the address first. */
function cutFront(text: string): Cut | undefined {
  const marker = markerAt(text, 0);
  const rest = marker ? text.slice(marker.length) : text;
  const accept = (value: string, document: string): Cut | undefined => {
    const locator = marker
      ? markedPlace(text.slice(0, marker.length) + value, marker, true)
      : plainAddress(unwrap(value));
    return locator && unwrap(document) !== '' ? { document, locator } : undefined;
  };

  // An address with no heading in it ends at the first word that leads to the document.
  const [, linked = '', after = ''] =
    /^(\S+(?: \(\w{1,3}\)){0,2}),? (?:of|in|from) (.+)$/i.exec(rest) ?? [];
  const point = plainAddress(unwrap(linked));
  // A letter or a whole number needs its marker: `A in B` is a title.
  if (point && (marker || point.kind !== 'number' || point.value.includes('.'))) {
    return accept(linked, after);
  }
  if (!marker) return undefined;
  const [, beside = '', document = ''] = /^(\S+),? (.+)$/.exec(rest) ?? [];
  if (plainAddress(unwrap(beside)) && (/^[[(]/.test(document) || isIdentifier(document))) {
    return accept(beside, document);
  }

  // A heading can hold such a word itself, so its document starts after the last one.
  const lower = rest.toLowerCase();
  const [at, length] = [' of ', ' in ', ' from ']
    .map((word) => [lower.lastIndexOf(word), word.length] as const)
    .reduce((last, next) => (next[0] > last[0] ? next : last));
  return at > 0 ? accept(rest.slice(0, at), rest.slice(at + length)) : undefined;
}

/** How many words that could announce a place are tried in one citation. A title has two or three. */
const MAX_MARKERS = 12;

/** `RFC 9110, Section 15.6.4`: the document first. `from` is where to start looking, past an address. */
function cutBack(text: string, from: number): Cut | undefined {
  let tried = 0;
  for (let i = Math.max(from, 1); i < text.length && tried < MAX_MARKERS; i++) {
    const marker = markerAt(text, i);
    if (!marker) continue;
    tried++;
    const document = unwrap(text.slice(0, i));
    if (document === '') continue;
    const value = text.slice(i + marker.length);
    // `PKCS #1` and `PKCS#8` are names.
    const isNumberSign = marker.kind === 'fragment' && (text[i - 1] === ' ' || /^\d/.test(value));
    if (isNumberSign && from === 0 && !isIdentifier(document)) continue;
    const place = text.slice(i);
    const locator =
      markedPlace(place, marker, from > 0 || marker.isSign) ??
      (isIdentifier(document) ? markedPlace(place, marker, true) : undefined);
    if (locator) return { document, locator };
  }
  return undefined;
}

type Versioned = Extract<ReferenceTarget, { kind: 'id' | 'series' | 'url' | 'name' }>;

/** Adds the version a suffix names. A target that has one already becomes that entry at a version of its own: `MCP 2025-11-25 @fb2bcf7`. */
function withVersion(target: ReferenceTarget, version: string): Versioned | undefined {
  if (target.kind === 'group' || target.kind === 'uncovered' || target.kind === 'erratum')
    return undefined;
  if (target.version === undefined) return { ...target, version };
  if (target.kind !== 'series' || target.body === 'nist') return undefined;
  const id =
    target.body === 'w3c'
      ? `WCAG${target.version.replace('.', '')}`
      : `${target.series}-${target.version}`;
  return { kind: 'id', body: target.body, id, version };
}

/** A page of a document that is kept as several, with the place on it when there is one: `server/tools#tool-names`, `server/tools#3.2`. */
export function placeOnPage(page: string, place: Locator | undefined): Locator {
  if (!place) return { kind: 'text', value: page };
  // No such document has numbered lines, pages, or examples, so a heading that no page has is looked for.
  const isCount = place.kind === 'page' || place.kind === 'line' || place.kind === 'example';
  return isCount
    ? { kind: 'text', value: `${page} ${place.kind} ${place.value}` }
    : { kind: 'anchor', value: `${page}#${place.value}` };
}

/** The place an address and a word after it name together. Two that disagree are kept as one text, which no heading has, so that neither is lost. */
function joinLocators(first: Locator | undefined, second: Locator): Locator {
  if (!first) return second;
  // Of an address, only a page is a text.
  if (first.kind === 'text') return placeOnPage(first.value, second);
  const isSame = first.value.replace(/^(?:section|appendix)-/i, '') === second.value;
  return isSame ? first : { kind: 'text', value: `${first.value} ${second.value}` };
}

/** The half of a citation that names the document: an address, an identifier, either with a version or a bare address after it, or a name. */
function readDocument(text: string): ParsedCitation {
  const read = (part: string): ParsedReference | undefined => {
    const target = matchIdentifier(part);
    return target ? { target } : readUrl(part);
  };

  const whole = read(text);
  if (whole) return whole;

  const [, base = '', since, exact] =
    /^(.+?)(?: as of (.{4,18})| ?@ ?([\w.-]+))$/i.exec(text) ?? [];
  const date = since === undefined ? undefined : isoDate(since);
  const version =
    date !== undefined
      ? lastDay(date)
      : /\d|^(?:draft|os|final)$/i.test(exact ?? '')
        ? exact
        : undefined;
  if (version !== undefined) {
    const plain = version.replace(/^v(?=\d)/i, '');
    // A protocol edition such as SSH@2 is part of its name, not a version of an RFC.
    const edition = nameKey(`${base} ${plain}`);
    const protocol = HAND_NAMES.get(edition.replace(/^ietf /, ''));
    if (
      protocol?.every(
        (target) =>
          (target.kind === 'id' && target.body === 'ietf') ||
          (target.kind === 'group' && target.id.startsWith('STD')),
      )
    ) {
      return { target: { kind: 'name', key: edition } };
    }
    const known = read(unwrap(base));
    const target = known
      ? withVersion(known.target, plain)
      : ({ kind: 'name', key: nameKey(base), version: plain } as const);
    if (target) return { ...known, target };
  }

  // `SP 800-53 AC-2 (3)` has its last space inside the address.
  for (const [, before = '', last = ''] of [
    /^(.+) (\S+)$/.exec(text) ?? [],
    /^(.+) (\S+ \(\w{1,3}\)(?: ?\(\w{1,3}\))?)$/.exec(text) ?? [],
  ]) {
    const known = last === '' ? undefined : read(unwrap(before));
    if (!known) continue;
    const { target } = known;
    const address = plainAddress(unwrap(last));
    if (address && (address.kind !== 'number' || address.value.includes('.'))) {
      return { target, locator: joinLocators(known.locator, address) };
    }
    if (target.kind === 'series' && target.series === 'MCP' && /^[a-z]/i.test(last)) {
      return readPage(target, last);
    }
  }
  return { target: { kind: 'name', key: nameKey(text) }, ...findMentions(text) };
}

/** `MCP tools`, `MCP 2025-11-25 server/tools`. Without a version it can also be a name, which goes first: the resolver takes the page when no document has the name. */
function readPage(
  target: Extract<ReferenceTarget, { kind: 'series' }>,
  page: string,
): ParsedCitation {
  if (page.includes('#')) return { target, locator: { kind: 'anchor', value: page } };
  if (target.version !== undefined) return { target, locator: placeOnPage(page, undefined) };
  const name = { kind: 'name', key: nameKey(`MCP ${page}`) } as const;
  return HAND_NAMES.has(name.key) ? { target: name } : { target: name, page };
}

/** Longest identifier, in words: `NIST Special Publication 800-57 Part 1 Revision 5`. */
const MAX_IDENTIFIER_WORDS = 8;

function findMentions(text: string): Pick<ParsedCitation, 'mentions' | 'unmentioned'> {
  // A Markdown link has its text and its address side by side.
  const words = text.replaceAll('](', '] (').split(' ');
  // A name without a number, such as the first word of "JavaScript Object Notation", counts only when nothing has one.
  const numbered: Mention[] = [];
  const plain: Mention[] = [];
  const rest: string[] = [];
  for (let i = 0; i < words.length; ) {
    let used = 0;
    for (let count = Math.min(MAX_IDENTIFIER_WORDS, words.length - i); count > 0; count--) {
      const piece = words
        .slice(i, i + count)
        .join(' ')
        .replace(/^["'`([{<]+|["'`)\]}>,;:.]+$/g, '');
      const target = matchIdentifier(piece);
      const found = target ? { target } : count === 1 ? readUrl(piece) : undefined;
      if (found && found.target.kind !== 'uncovered') {
        const isNumbered = /\d/.test(piece);
        if (isNumbered) numbered.push(found);
        else plain.push({ ...found, name: nameKey(piece) });
        used = count;
        // It stays among the words around, which can be the document's title.
        if (!isNumbered) rest.push(...words.slice(i, i + count));
        break;
      }
    }
    if (used === 0) rest.push(words[i] ?? '');
    i += Math.max(used, 1);
  }
  const mentions = numbered.length > 0 ? numbered : plain;
  return mentions.length === 0 ? {} : { mentions, unmentioned: nameKey(rest.join(' ')) };
}

/**
 * Splits a citation into its document and the place inside it. Undefined when there is none to read: the text is blank, or longer than `MAX_REFERENCE_LENGTH` once a `:~:text=` fragment is dropped.
 *
 * What it can't make sense of stays in the result, as a name no document has or an address no section has.
 */
export function parseReference(text: string): ParsedCitation | undefined {
  const pasted = normaliseText(text).replace(/#?:~:\S*/g, '');
  const written = pasted.length > MAX_REFERENCE_LENGTH ? '' : unwrap(pasted);
  return written === '' ? undefined : (readLink(written) ?? readCitation(written));
}

/** A whole Markdown link, `[RFC 9110](https://www.rfc-editor.org/rfc/rfc9110)`. Its address says which document is meant, whatever words are linked, and a place that only the words name is kept. Undefined for other text. */
function readLink(written: string): ParsedCitation | undefined {
  const middle = written.lastIndexOf('](');
  if (middle === -1 || !written.startsWith('[') || !written.endsWith(')')) return undefined;
  const words = unwrap(written.slice(1, middle));
  const url = unwrap(written.slice(middle + 2, -1));
  const linked = readUrl(url);
  const label = words === '' ? undefined : readCitation(words);
  // Someone's own page about a standard is no address of it.
  const isElsewhere = linked?.target.kind === 'url' && urlBody(linked.target.url) === undefined;
  if (
    label?.target.kind === 'erratum' &&
    (linked?.target.kind !== 'erratum' || label.target.id !== linked.target.id)
  ) {
    return { target: { kind: 'name', key: nameKey(written) } };
  }
  if (!linked || isElsewhere) return label;
  if (linked.locator || !label) return { ...linked, written: url };
  if (label.locator && label.target.kind !== 'name') return label;
  const marker = markerAt(words, 0);
  const place =
    label.locator ?? (marker ? markedPlace(words, marker, false) : plainAddress(unwrap(words)));
  return { ...linked, ...(place && { locator: place }), written: url };
}

/** `parseReference()` for text that has been brought to one spelling. */
function readCitation(written: string): ParsedCitation {
  const address = /^\S+/.exec(written)?.[0] ?? '';
  const isAddress = readUrl(address) !== undefined;
  if (!isAddress || address === written) {
    const alone = isAddress ? readUrl(written) : readAlone(written);
    if (alone) return alone;
  }

  const cut =
    (isAddress ? undefined : cutFront(written)) ?? cutBack(written, isAddress ? address.length : 0);
  const half = cut ? unwrap(cut.document) : written;
  const read = readDocument(half);
  const document: ParsedCitation = {
    ...read,
    ...(cut &&
      (read.target.kind === 'name' || cut.locator.kind === 'text') && { whole: nameKey(written) }),
    written: half,
  };
  const locator = cut ? joinLocators(document.locator, cut.locator) : document.locator;
  if (!locator) return document;
  const { target } = document;
  const isCriterion =
    target.kind === 'series' &&
    target.series === 'wcag' &&
    locator.kind === 'number' &&
    /^\d+\.\d+\.\d+$/.test(locator.value);
  return { ...document, locator: isCriterion ? { ...locator, kind: 'criterion' } : locator };
}

/** A text that is one identifier, or an address that by itself says which document it is in. */
function readAlone(text: string): ParsedCitation | undefined {
  const requirement = REQUIREMENT.test(text) ? plainAddress(text) : undefined;
  if (requirement) {
    return { target: { kind: 'series', body: 'oasis', series: 'MQTT' }, locator: requirement };
  }
  const criterion = CRITERION.exec(text)?.[1];
  if (criterion !== undefined) {
    return {
      target: { kind: 'series', body: 'w3c', series: 'wcag' },
      locator: { kind: 'criterion', value: criterion },
    };
  }
  const control = controlId(text);
  if (control !== undefined) {
    return {
      target: { kind: 'series', body: 'nist', series: 'SP800-53' },
      locator: { kind: 'control', value: control },
    };
  }
  const target = matchIdentifier(text);
  return target && { target, written: text };
}

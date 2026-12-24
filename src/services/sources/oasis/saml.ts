/**
 * @fileoverview SAML 2.0: eight PDFs that OASIS's list doesn't name, whose lines are numbered through the whole document, and the page of their approved errata, which cites those numbers.
 * @module src/services/sources/oasis/saml
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type {
  Block,
  CatalogEntry,
  Erratum,
  ParsedSection,
  SourceStamp,
} from '../../../domain/model.js';
import { documentNotices } from '../shared/document-notices.js';
import { decodeHtml, type HtmlElement, type HtmlVisitor, walkHtml } from '../shared/html-walk.js';
import type { PdfLayout } from '../shared/pdf/untagged-page.js';
import { MOST_BYTES, readPdf } from '../shared/pdf-reader.js';
import type { ListedEntry, ListLoad, ReadResult, SourceIo } from '../source-adapter.js';

const FOLDER = 'https://docs.oasis-open.org/security/saml/v2.0/';
/** The document of the approved errata, which is the one that OASIS's list has for SAML 2.0. */
const ERRATA_ID = 'SSTC-SAML-APPROVED-ERRATA-2.0';
const ERRATA_URL = `${FOLDER}sstc-saml-approved-errata-2.0.html`;
const LEAST_ERRATA = 80;

const broken = (url: string, message: string) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url });

interface Part {
  abstract: string;
  /** What the documents call each other in brackets: `[SAMLCore]`. */
  label: string;
  /** In its file's name: `saml-core-2.0-os.pdf`. */
  name: string;
  subject: string;
}

const PARTS: readonly Part[] = [
  {
    name: 'core',
    label: 'SAMLCore',
    subject: 'Assertions and Protocols',
    abstract:
      'This specification defines the syntax and semantics for XML-encoded assertions about authentication, attributes, and authorization, and for the protocols that convey this information.',
  },
  {
    name: 'bindings',
    label: 'SAMLBind',
    subject: 'Bindings',
    abstract:
      'This specification defines protocol bindings for the use of SAML assertions and request-response messages in communications protocols and frameworks.',
  },
  {
    name: 'profiles',
    label: 'SAMLProf',
    subject: 'Profiles',
    abstract:
      'This specification defines profiles for the use of SAML assertions and request-response messages in communications protocols and frameworks, as well as profiles for SAML attribute value syntax and naming conventions.',
  },
  {
    name: 'metadata',
    label: 'SAMLMeta',
    subject: 'Metadata',
    abstract:
      'SAML profiles require agreements between system entities regarding identifiers, binding support and endpoints, certificates and keys, and so forth. A metadata specification is useful for describing this information in a standardized way.',
  },
  {
    name: 'authn-context',
    label: 'SAMLAuthCtx',
    subject: 'Authentication Context',
    abstract:
      'This specification defines a syntax for the definition of authentication context declarations and an initial list of authentication context classes for use with SAML.',
  },
  {
    name: 'conformance',
    label: 'SAMLConf',
    subject: 'Conformance Requirements',
    abstract:
      'This normative specification provides the technical requirements for SAML V2.0 conformance and specifies the entire set of documents comprising SAML V2.0.',
  },
  {
    name: 'sec-consider',
    label: 'SAMLSec',
    subject: 'Security and Privacy Considerations',
    abstract:
      'This non-normative specification describes and analyzes the security and privacy properties of SAML.',
  },
  {
    name: 'glossary',
    label: 'SAMLGloss',
    subject: 'Glossary',
    abstract:
      'This specification defines terms used throughout the OASIS Security Assertion Markup Language (SAML) specifications and related documents.',
  },
];

const idOf = ({ name }: Part) => `SAML-${name.toUpperCase()}-2.0`;
const IDS: ReadonlyMap<string, Part> = new Map(PARTS.map((part) => [idOf(part), part]));

/** The name that all eight share. */
export const SAML_GROUP = { id: 'SAML-2.0', members: [...IDS.keys()] };

/** Whether an entry is one of the eight PDFs. */
export const isSamlPart = ({ id }: Pick<CatalogEntry, 'id'>): boolean => IDS.has(id);

/**
 * The eight documents. OASIS's list has one approval for them all, and links only a ZIP of them and their errata.
 *
 * @param listed The other entries. That of the errata has the date of the approval.
 */
export function samlEntries(listed: readonly ListedEntry[]): ListedEntry[] {
  const approval = listed.find(({ id }) => id === ERRATA_ID);
  return PARTS.map((part): ListedEntry => {
    const file = `saml-${part.name}-2.0-os`;
    return {
      id: idOf(part),
      body: 'oasis',
      title: `${part.subject} for the OASIS Security Assertion Markup Language (SAML) V2.0`,
      abstract: part.abstract,
      status: 'OASIS Standard',
      version: '2.0',
      series: `SAML-${part.name.toUpperCase()}`,
      group: 'saml',
      aliases: [part.label, file],
      indexable: true,
      url: `${FOLDER}${file}.pdf`,
      textUrl: `${FOLDER}${file}.pdf`,
      ...(approval?.published !== undefined && { published: approval.published }),
      ...(approval && { updatedBy: [approval.id] }),
    };
  });
}

/** The numbers stand left of this place, in points, and are smaller than the text. */
const MARGIN = 62;
const NUMBER_SIZE = 9;
/** Lines that can be missing between two numbers. */
const MOST_MISSING = 3;

/** All eight have numbers in the left margin that count the lines of the whole document. A drawing and most tables have none, and a footer has one of another count. */
const layoutOf = ({ name }: Part): PdfLayout => ({
  hasDefinitions: name === 'glossary',
  readMargins() {
    let last = 0;
    return ({ runs }) => {
      const at = runs.findIndex(({ text }) => /\S/.test(text));
      const run = runs[at];
      if (run === undefined || run.start > MARGIN || run.size > NUMBER_SIZE) return;
      if (!/^\s*\d{1,4}\s*$/.test(run.text)) return;
      const number = Number(run.text);
      const own = runs.slice(at + 1);
      // Footers and footnotes are counted apart, each from 1.
      if (number <= last || number > last + 1 + MOST_MISSING) return { ids: [], runs: own };
      last = number;
      return { ids: [`line-${number}`], runs: own };
    };
  },
});

/** Each part says in § 1 that "Notes like this are sometimes used to highlight non-normative commentary." A term of the glossary can have several names, set apart by commas. */
function toSamlBlock(block: Block): Block {
  if (block.kind === 'paragraph' && /^Note:\s/.test(block.text)) {
    return { ...block, kind: 'note', informative: true };
  }
  if (block.kind !== 'definition') return block;
  const names = block.terms?.flatMap((term) => term.split(/,\s+/)) ?? [];
  return { ...block, terms: names };
}

const isFrontOf = ({ role }: ParsedSection) => role === 'front';

/**
 * Reads one of the eight PDFs.
 *
 * @throws McpError with `data.reason: 'source_unavailable'` when the file can't be had, is damaged, or is another document.
 */
export async function readSaml(
  { entry, have }: { entry: CatalogEntry; have: SourceStamp | undefined },
  { url, version }: { url: string; version: string },
  io: SourceIo,
): Promise<ReadResult> {
  const part = IDS.get(entry.id);
  if (part === undefined) throw new Error(`${entry.id} is no part of SAML 2.0.`);
  const answer = await io.http.bytes(
    { url, have, download: true, expect: [404], maxBytes: MOST_BYTES },
    io,
  );
  if (answer.state === 'unchanged') return { state: 'unchanged' };
  if (answer.state === 'status') return { state: 'unreadable', why: 'broken_link' };
  if (answer.state === 'too_large') return { state: 'unreadable', why: 'too_large' };
  const reading = await readPdf({
    bytes: answer.body,
    layout: layoutOf(part),
    signal: io.signal,
    url,
  });
  if (reading.state === 'unreadable') return reading;

  const front = reading.sections.filter(isFrontOf).flatMap(({ blocks }) => blocks);
  const isPart = front.some(({ text }) => text.includes(`saml-${part.name}-2.0-os`));
  if (!isPart || reading.sections.every(({ number }) => number === undefined)) {
    throw broken(url, `The file for ${entry.id} is not that document.`);
  }
  // "This non-normative specification describes and analyzes the security and privacy properties of SAML."
  const informative = front.some(({ text }) => text.includes('This non-normative specification'));
  const sections = reading.sections.map((section) => ({
    ...section,
    ...(informative && { informative }),
    blocks: section.blocks.map(toSamlBlock),
  }));
  const status = entry.currency.status;
  return {
    state: 'read',
    document: {
      entryId: entry.id,
      version,
      isLatest: true,
      partial: false,
      sections,
      stamp: answer.stamp,
      statusText: front.find(({ text }) => text.startsWith(`${status}, `))?.text ?? status,
      ...documentNotices(sections),
    },
  };
}

/** A paragraph of the errata: the old wording, the new one, or what is said about them. */
interface Passage {
  kind: 'about' | 'new' | 'original';
  text: string;
}

interface Item {
  anchor?: string;
  passages: Passage[];
  /** `E1: Relay State for HTTP Redirect`. */
  title: string;
}

/** In this font the letter l is a black circle. */
const WINGDINGS = /font-family:\s*["']?wingdings/i;

/** Reads the items of the page. The class of a paragraph says which wording it holds. */
class ErrataReader implements HtmlVisitor {
  readonly items: Item[] = [];
  /** A span whose letters are bullets. */
  #bullet: HtmlElement | undefined;
  /** Text that is struck through has been left out since the last text. */
  #isAfterStruck = false;
  #item: Item | undefined;
  #open: { element: HtmlElement; passage?: Passage } | undefined;

  open(element: HtmlElement): 'skip' | undefined {
    const { attributes, tag } = element;
    if (tag === 'script' || tag === 'style') return 'skip';
    // A new wording shows what it takes out, struck through.
    if (tag === 's' && this.#open?.passage?.kind === 'new') {
      this.#isAfterStruck = true;
      return 'skip';
    }
    if (/^h[1-6]$/.test(tag)) {
      this.#item = { passages: [], title: '' };
      this.items.push(this.#item);
      this.#open = { element };
    } else if (tag === 'p' && this.#item) {
      const isNew = element.has('Erratatext-new');
      const kind = isNew ? 'new' : element.has('Erratatext-original') ? 'original' : 'about';
      const passage: Passage = { kind, text: '' };
      this.#item.passages.push(passage);
      this.#open = { element, passage };
    } else if (tag === 'br') this.#add('\n');
    else if (WINGDINGS.test(attributes.get('style') ?? '')) this.#bullet = element;
    else if (tag === 'a' && this.#item && this.#open?.passage === undefined) {
      const anchor = attributes.get('name');
      if (anchor) this.#item.anchor ??= anchor;
    }
    return;
  }

  close(element: HtmlElement): void {
    if (element === this.#open?.element) this.#open = undefined;
    if (element === this.#bullet) this.#bullet = undefined;
  }

  text(text: string): void {
    const shown = this.#bullet ? text.replaceAll('l', '•') : text;
    this.#add(shown.replace(/[\t\n\r ]+/g, ' '));
  }

  #add(text: string): void {
    const passage = this.#open?.passage;
    if (passage) {
      // The words before and after what is left out each have their space.
      const isDouble = this.#isAfterStruck && /\s$/.test(passage.text);
      passage.text += isDouble ? text.trimStart() : text;
    } else if (this.#open && this.#item) this.#item.title += text;
    this.#isAfterStruck = false;
  }
}

const NBSP = String.fromCodePoint(0xa0);
/** The lines that `br` divides. The spaces that indent an example stay. */
const linesIn = (text: string) =>
  text
    .split('\n')
    .map((line) => line.replace(/^ /, '').replaceAll(NBSP, ' ').trimEnd())
    .join('\n')
    .trim();

const LABELS: ReadonlyMap<string, Part> = new Map(PARTS.map((part) => [part.label, part]));

/** `[SAMLCore]`, or a number after "Section", "Sections", or the number before it, with the document that is named after it. After another number, one without a dot is that of a line. */
const PLACE =
  /\[(SAML\w+)\]|((?<=\bsections?\s+)\d+(?:\.\d+)*|(?<=\d(?:,| and|, and) )\d+(?:\.\d+)+)(?:\s+(?:of|in|to)\s+\[(SAML\w+)\])?/gi;

/** What an item names in one of the eight documents. */
interface Named {
  sections: Set<string>;
}

/** Every document that a text names, with the sections of each. A section belongs to the document named right after it, or to the last one before. */
function placesIn(text: string): Map<string, Named> {
  const places = new Map<string, Named>();
  const at = (label: string) => {
    const named = places.get(label) ?? { sections: new Set() };
    places.set(label, named);
    return named;
  };
  let last: string | undefined;
  for (const [, label, section, after] of text.matchAll(PLACE)) {
    if (label !== undefined) {
      last = label;
      at(label);
    } else if (section !== undefined) {
      const owner = after ?? last;
      if (after !== undefined) last = after;
      if (owner !== undefined) at(owner).sections.add(section);
    }
  }
  return places;
}

/** The label above a wording, which says no more than its class: `Original:`. */
const isBareLabel = (text: string) => /^(?:new|old|original):$/i.test(text);

/** One erratum for each of the documents that an item changes. */
function toErrata({ anchor, passages, title }: Item): Erratum[] {
  const [, number, subject] = /^(E\d+):\s*(.+)$/s.exec(title.replace(/\s+/g, ' ').trim()) ?? [];
  if (number === undefined || subject === undefined) return [];
  const read = passages
    .map(({ kind, text }) => ({ kind, text: linesIn(text) }))
    .filter(({ text }) => text !== '');
  const about = read.flatMap(({ kind, text }) =>
    kind === 'about' && !isBareLabel(text) ? [text] : [],
  );
  const sectionText = about.join('\n');
  const places = [...placesIn(sectionText)].filter(([label]) => LABELS.has(label));
  return places.flatMap(([label, { sections }]): Erratum[] => {
    const part = LABELS.get(label);
    if (part === undefined) return [];
    /** The wordings that are for this document: those under the last label that names it, or under one that names none. */
    const wordings: Record<'new' | 'original', string[]> = { new: [], original: [] };
    let isOwn = true;
    let above: Passage['kind'] = 'about';
    let isUnderNew = false;
    for (const { kind: marked, text } of read) {
      // The new reference of E74 is marked as the old one, below "New at [SAMLCore] lines 3415-3416, …".
      const kind = marked === 'original' && isUnderNew ? 'new' : marked;
      if (kind === 'about') {
        isUnderNew = /^new\b/i.test(text);
        const named = placesIn(text);
        if (named.size > 0) isOwn = named.has(label);
      } else if (isOwn) {
        const known = wordings[kind];
        // Two changes are apart by a blank line, and the paragraphs of one are not.
        known.push(known.length === 0 ? text : `${above === kind ? '\n' : '\n\n'}${text}`);
      }
      above = kind;
    }
    const [original, corrected] = [wordings.original.join(''), wordings.new.join('')];
    return [
      {
        id: `${label}-${number}`,
        entryId: idOf(part),
        status: 'verified',
        notes: subject,
        sectionText,
        sections: [...sections],
        url: anchor === undefined ? ERRATA_URL : `${ERRATA_URL}#${anchor}`,
        ...(original !== '' && { original }),
        ...(corrected !== '' && { corrected }),
      },
    ];
  });
}

/** Reads the approved errata of the eight documents from their page. */
export async function loadSamlErrata(
  have: SourceStamp | undefined,
  io: SourceIo,
): Promise<ListLoad> {
  const answer = await io.http.bytes({ url: ERRATA_URL, have }, io);
  if (answer.state === 'unchanged') return answer;
  const reader = new ErrataReader();
  walkHtml(decodeHtml(answer.body, answer.contentType), reader);
  const items = reader.items.filter(({ title }) => /^\s*E\d+:/.test(title));
  if (items.length < LEAST_ERRATA) {
    throw broken(ERRATA_URL, `The page of SAML's errata came back with ${items.length} items.`);
  }
  return { state: 'loaded', stamp: answer.stamp, entries: [], errata: items.flatMap(toErrata) };
}

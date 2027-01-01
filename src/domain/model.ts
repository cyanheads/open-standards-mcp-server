/**
 * @fileoverview The types every part of the server shares: catalog entries, parsed documents, requirements, definitions, and references. Leaf types only, with no imports from the rest of `src/`.
 * @module src/domain/model
 */

/** The 15 publishers the server covers. `src/domain/bodies.ts` has a row for each. */
export type BodyId =
  | 'ietf'
  | 'w3c'
  | 'whatwg'
  | 'ecma'
  | 'openid'
  | 'openapi'
  | 'json-schema'
  | 'graphql'
  | 'nist'
  | 'oasis'
  | 'mcp'
  | 'cloudevents'
  | 'oci'
  | 'commonmark'
  | 'opentelemetry';

/** A link from one document to another. */
export interface DocumentRef {
  /** `CatalogEntry.id`. Absent when the target is outside the catalog. */
  document?: string;
  /** In `newerInSeries` only: the publisher presents this one as in force in place of the document described. */
  inForce?: boolean;
  /** Set when the target is known not to be current itself. Absent otherwise. */
  isCurrent?: false;
  /** Set when true. */
  isDraft?: boolean;
  /** Set when the target is itself not current, or is a draft. */
  status?: string;
  title: string;
  url: string;
  /** Set when the link is to another version of the same document. */
  version?: string;
  /** The ids between the two, nearest first, when the chain has more than one step. */
  via?: string[];
}

/** Whether a document still stands, in the publisher's own terms. */
export interface Currency {
  /** When the list this came from was last read, ISO 8601. */
  checkedAt: string;
  expiresOn?: string;
  /** False when replaced, withdrawn, retired, historic, expired, or not the edition in force. Absent when unknown: it is never guessed. */
  isCurrent?: boolean;
  /** The body has not finished this document. Absent when unknown. */
  isDraft?: boolean;
  /** Later versions, editions, patches, and drafts: published versions first, newest first, then drafts. */
  newerInSeries: DocumentRef[];
  /** The body's own words. */
  status: string;
  /** What the publisher states replaced it: the ends of the chain. Later versions it never called a replacement are in `newerInSeries`. */
  supersededBy: DocumentRef[];
  /** Documents that change this text. Their changes are not merged into it. */
  updatedBy: DocumentRef[];
  withdrawnOn?: string;
}

/** One file of a document its publisher keeps as several. */
export interface DocumentPage {
  id: string;
  path: string;
  /** Names the page had before, so that an old citation still finds it. */
  was?: string[];
}

/**
 * One document in a body's cached list, built without reading the document.
 *
 * The source adapter supplies every field but `currency` and `detailReadAt`, which the catalog fills when the entry is read.
 */
export interface CatalogEntry {
  abstract?: string;
  /** Internet-Drafts: a working group has taken it on. */
  adopted?: boolean;
  /** Other printed forms and short names. */
  aliases: string[];
  /** Names only. The adapter drops e-mail addresses. */
  authors?: string[];
  body: BodyId;
  /** From `statusRule()` and the stored relations, resolved when the entry is read. */
  currency: Currency;
  /** When the document's own page was last read, ISO 8601. Absent when only the list was. */
  detailReadAt?: string;
  /** Working group, committee, or series. */
  group?: string;
  /** Canonical and printable. Matched without regard to case. */
  id: string;
  /** Belongs in the full-text index. */
  indexable: boolean;
  keywords?: string[];
  /** Other addresses that lead to this document, such as a moved undated series address. */
  otherUrls?: string[];
  /** The files of a document kept as several, in order. */
  pages?: DocumentPage[];
  /** `YYYY`, `YYYY-MM`, or `YYYY-MM-DD`, as precise as the source. */
  published?: string;
  /** A warning the publisher prints beside the document, such as NIST's planning notes. */
  publisherNote?: string;
  /** Key shared by the versions of one specification. */
  series?: string;
  /** The entry a reference with no version means. Exactly one per series. */
  seriesDefault?: boolean;
  /** What the parser reads. Absent means link only. */
  textUrl?: string;
  title: string;
  /** What a person should open. */
  url: string;
  /** Printed version, edition, or revision, and nothing the publisher doesn't print. */
  version?: string;
}

/** One dated, numbered, or committed version of an entry. */
export interface DocumentVersion {
  isLatest: boolean;
  /** `YYYY`, `YYYY-MM`, or `YYYY-MM-DD`. */
  published?: string;
  status?: string;
  textUrl?: string;
  url: string;
  /** `2024-12-12`, `07`, a commit id, or `errata01`. */
  version: string;
}

/** What a publisher said about the copy that was read, for a later conditional request. */
export interface SourceStamp {
  /** As sent, quotes and any `W/` included. */
  etag?: string;
  /** As sent, an HTTP date. */
  lastModified?: string;
  /** ISO 8601. */
  readAt: string;
}

/** Built by `attributionFor()` in `src/domain/attribution.ts`, never by an adapter. */
export interface Attribution {
  /** Title, identifier, authors' names, and copyright line. */
  credit: string;
  licence: string;
  licenceUrl: string;
  statusText?: string;
}

/** The sentences in which a document says how its requirement keywords are to be read. */
export interface KeywordConvention {
  /** `any` when a lowercase keyword counts too. */
  caseRule: 'upper' | 'any';
  /** The document's own sentence or sentences. */
  quote: string;
  url: string;
  /** Explicitly defined keywords when their meanings also use other keywords. */
  words?: string[];
}

/** One version of one document, parsed. The adapter supplies every field. */
export interface ParsedDocument {
  /** Absent when the document declares none. */
  convention?: KeywordConvention;
  /** Its copyright line. */
  copyright?: string;
  entryId: string;
  isLatest: boolean;
  /** Set when the text has the publication's controls alone, for as long as the file with its chapters can't be read: why that is. A file that only didn't come this time makes the text `partial`. */
  lacksChapters?: 'no_text' | 'too_large' | 'too_long' | 'broken_link';
  /** The document's own copyright or licence section, whole. */
  legal?: string;
  /** Set when the document links another licence than its body's. */
  licence?: { name: string; url: string };
  /** Only some pages of a document kept as several were read, so a section that is missing may still exist. */
  partial: boolean;
  /** Document order, every section of what was read. */
  sections: ParsedSection[];
  stamp: SourceStamp;
  /** The publisher's status for this text, when given in the document instead of the release record. */
  status?: string;
  /** Its status and date line. W3C's licence requires it. */
  statusText?: string;
  /** Never empty: the entry's own version, or its date when it has only one. */
  version: string;
}

/** What a section is for. Only `body` and `changes` are searched. */
export type SectionRole =
  | 'body'
  | 'front'
  | 'toc'
  | 'references'
  | 'boilerplate'
  | 'acknowledgements'
  | 'back-index'
  | 'changes';

/** One heading and the text up to the next. */
export interface ParsedSection {
  /** A fragment on `url`, and the one to link to. */
  anchor?: string;
  /** This section's own blocks, not its subsections'. */
  blocks: Block[];
  /** WCAG success criteria. It is `level` on the wire. */
  conformanceLevel?: 'A' | 'AA' | 'AAA';
  /** Without its number. */
  heading: string;
  /** The address people cite: `15.6.4`, `B.3`, `ac-2.3`, `server/tools#tool-names`. Unique in its document: a repeat takes `~2`, `~3` in document order, and text before the first heading has the id `front`. */
  id: string;
  /** Every fragment that lands on this heading. For finding a cited address: it never leaves the server. */
  ids?: string[];
  /** The document marks it non-normative. */
  informative: boolean;
  /** Depth of the heading, 1 at the top. */
  level: number;
  number?: string;
  /** `id` of the enclosing section. */
  parent?: string;
  /** Profiles that include it: WCAG `A`, `AA`, `AAA`; NIST `low`, `moderate`, `high`, `privacy`. */
  profiles?: string[];
  /** Stated by the publisher. */
  replacedBy?: { document: string; section: string }[];
  role: SectionRole;
  /** The file title supplies terminology context outside the section hierarchy. */
  terminology?: boolean;
  /** Deep link into the text that was read. */
  url: string;
  /** The publisher removed it and kept its address. */
  withdrawn?: boolean;
}

export type BlockKind = 'paragraph' | 'list_item' | 'note' | 'code' | 'table' | 'definition';

/** A table cell that spans more than one row or column, counted from 1 in `Block.text`. */
export interface MergedCell {
  column: number;
  columns: number;
  row: number;
  rows: number;
}

/** One paragraph, list item, table, or other unit of text, in the publisher's words. */
export interface Block {
  /** A step of an algorithm the document writes in the imperative. */
  algorithm?: boolean;
  /** A fragment on the section's `url`: a paragraph anchor or a definition id. */
  anchor?: string;
  /** Terms the author marked as defined here, in any kind of block. What a definition list describes is in `terms`. */
  defines?: { term: string; id?: string }[];
  /** Number of enclosing lists; 1 is an item of a top-level list. An item's later paragraphs keep the item's depth. */
  depth?: number;
  /** For kind `table`: how many leading rows are headers. 0 when the source marks none. */
  headerRows?: number;
  /** Every address that lands in this block. For finding a cited address: it never leaves the server. */
  ids?: string[];
  /** A note or example inside a normative section. */
  informative?: boolean;
  /** Requirement keywords the author tagged with markup, in order. */
  keywords?: string[];
  kind: BlockKind;
  /** A counter-example shows what is invalid. */
  label?: 'example' | 'counter-example' | 'issue' | 'warning';
  /** For kind `code`: the language the source names. */
  language?: string;
  /** The list or step number as shown: `4.`, `b.`, `(iii)`. Not part of `text`. Bullets are dropped. */
  marker?: string;
  /** For kind `table`: cells that cover more than one row or column, counted from 1 in the rows of `text`. Absent when none. */
  mergedCells?: MergedCell[];
  /** Set on every block taken from a PDF and on no other: the page of the file, counted from 1. The number printed on the page can differ. */
  page?: number;
  /** Requirements the publisher numbered, in order: `MQTT-3.1.0-2` and its sentence, a verbatim part of `text`. */
  requirements?: { id: string; text: string }[];
  /** For kind `definition`: every term it describes, in order. */
  terms?: string[];
  /** A table is tab-separated cells and newline-separated rows, with an empty cell where a span covers one. A definition is its terms, one per line, then the description. */
  text: string;
}

/** One reported mistake in a published document. */
export interface Erratum {
  corrected?: string;
  entryId: string;
  id: string;
  notes?: string;
  original?: string;
  /** Every section number that `sectionText` names. Empty when it names none. */
  sections: string[];
  /** The free text the reporter gave. */
  sectionText?: string;
  status: 'verified' | 'held' | 'reported' | 'rejected';
  submitted?: string;
  type?: string;
  url: string;
}

/** One place where a term is defined. */
export interface Definition {
  anchor?: string;
  basis: 'marked' | 'glossary' | 'terminology_section' | 'in_text';
  /** The interface or property it belongs to. In a glossary: the term its source prints, where the glossary has it under another. */
  definedFor?: string;
  /** Absent when the source is outside the catalog, and then `source` is set. A list can't know what the catalog holds, so it may give both. */
  entryId?: string;
  heading?: string;
  sectionId?: string;
  /** The printed name of a source. A definition that was found has it only for one outside the catalog. */
  source?: string;
  /** What the glossary itself says of its source. */
  sourceStatus?: 'Superseded' | 'Withdrawn';
  /** As printed. */
  term: string;
  /** Absent when the source marks the place and not the words. */
  text?: string;
  url: string;
}

/** What a requirement keyword asks for, whatever its spelling. */
export type RequirementStrength = 'must' | 'must_not' | 'should' | 'should_not' | 'may';

/** One requirement, as `standards_list_requirements` returns it. */
export interface Statement {
  anchor?: string;
  /** Why it counts as a requirement. `undeclared` when the document defines no keywords. */
  basis: 'marked' | 'numbered' | 'keyword' | 'undeclared' | 'control' | 'success_criterion';
  /** The sentences or cells it depends on, outermost first. */
  context: string[];
  /** As written. */
  keywords: string[];
  page?: number;
  requirementId?: string;
  sectionId: string;
  strength: RequirementStrength;
  text: string;
}

/** An address inside a document. */
export interface Locator {
  /** Other numbers from an erratum to try in order when the first is absent. */
  alternatives?: readonly string[];
  /** With kind `text`: the address with the word that announced it, since a heading can begin so. `Section Headings`, `Appendix A: Revision History`. */
  heading?: string;
  /** `text` is a heading, or the name of an MCP page. */
  kind:
    | 'number'
    | 'anchor'
    | 'page'
    | 'line'
    | 'control'
    | 'criterion'
    | 'requirement'
    | 'example'
    | 'text';
  value: string;
}

/** What a citation names, before any catalog has been asked. */
export type ReferenceTarget =
  /** An RFC Editor report, keyed separately from RFC numbers. */
  | { kind: 'erratum'; id: string }
  /** Names one entry. */
  | { kind: 'id'; body: BodyId; id: string; version?: string }
  /** Names a specification, whose `seriesDefault` answers when there is no version. */
  | { kind: 'series'; body: BodyId; series: string; version?: string }
  /** A name for several entries: BCP 14, STD 97, FYI 17, SAML 2.0. */
  | { kind: 'group'; id: string }
  | { kind: 'url'; url: string; version?: string }
  /** `key` is from `nameKey()`. */
  | { kind: 'name'; key: string; version?: string }
  /** A publisher the server doesn't carry, as in ISO 27001 or IEEE 802.11. `body` is its printed name. */
  | { kind: 'uncovered'; body: string };

/** A citation split into the document it names and the place inside it. */
export interface ParsedReference {
  locator?: Locator;
  target: ReferenceTarget;
}

/** What the catalog holds for a citation. */
export type Resolution =
  | {
      outcome: 'found';
      /** Several when the citation names a group. */
      entries: CatalogEntry[];
      erratum?: Erratum;
      version?: string;
      locator?: Locator;
      /** Ids that share the name and were set aside because they are not current. */
      alsoNamed: string[];
    }
  | { outcome: 'ambiguous'; candidates: CatalogEntry[] }
  | {
      outcome: 'never_issued' | 'not_found' | 'not_covered' | 'unavailable';
      body?: string;
      /** Candidates to offer, never an answer. */
      near: CatalogEntry[];
    };

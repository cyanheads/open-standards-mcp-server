/**
 * @fileoverview Definitions of terms, from the publishers' lists and from the documents themselves: stored by the key of their term, and found by it.
 * @module src/services/store/definition-store
 */

import type { SQLInputValue, SQLOutputValue } from 'node:sqlite';
import { z } from 'zod';
import type { Walk } from '../../domain/cursor.js';
import type { BodyId, Definition } from '../../domain/model.js';
import { normaliseText, termKey } from '../../domain/text.js';
import type { ListId } from '../sources/source-adapter.js';
import { type Database, readRow } from './database.js';
import type { PageRequest } from './search-store.js';

/** Whose definitions to look through. */
export type DefinitionScope =
  /** Entries a call names, by row number, whatever their standing. */
  | { entries: readonly number[] }
  /** The lists, and the documents of the index. */
  | {
      /** Absent: every publisher. */
      bodies?: readonly BodyId[] | undefined;
      includeSuperseded: boolean;
      /** Whether to include definitions whose source is outside the catalog, which belong to none of `bodies`. */
      includeUncatalogued: boolean;
    };

/** One place where a term is defined. */
export interface FoundDefinition {
  /** Without `text` when a list marks the place and the document's words aren't stored. */
  definition: Definition;
  /** Row number of its entry. Absent when its source is outside the catalog. */
  entry?: number;
}

/** Both counts are of the definitions that were there when the walk began. */
export interface DefinitionPage {
  /** In the order of `byRank()`. */
  definitions: FoundDefinition[];
  /** Set while matches are left. */
  next?: Walk;
  /** Of the row numbers of all matches. */
  rowSum: number;
  /** How many more are in documents that are no longer current. 0 when the scope includes those. */
  supersededMatches: number;
  /** Those on earlier pages included. */
  total: number;
}

/** `definitions.origin` of what was read out of a document. Any other value is the list or part it came from. */
const DOCUMENT = 'document';

const optionalText = z
  .string()
  .nullable()
  .transform((value) => value ?? undefined);

const BasisColumn = z.enum(['marked', 'glossary', 'terminology_section', 'in_text']);
type Basis = z.infer<typeof BasisColumn>;

/** A term without the colon that some sections of terms print after each. One that its author marked can end with a colon of its own. */
const printedTerm = (term: string, basis: Basis) =>
  basis === 'terminology_section' ? term.replace(/\s*:$/, '') : term;

/** A definition with what is known of its entry. */
const DefinitionColumns = z.object({
  rowid: z.number(),
  term: z.string(),
  defined_for: optionalText,
  entry: z.number().nullable(),
  source: optionalText,
  source_status: z.enum(['Superseded', 'Withdrawn']).nullable(),
  section: optionalText,
  heading: optionalText,
  anchor: optionalText,
  text: optionalText,
  basis: BasisColumn,
  url: z.string(),
  origin: z.string(),
  entry_id: optionalText,
  published: optionalText,
  is_wanted: z.number(),
  is_current: z.number(),
  is_draft: z.number().nullable(),
});
const DefinitionRow = DefinitionColumns.transform((row) => ({
  ...row,
  term: printedTerm(row.term, row.basis),
}));
type DefinitionRow = z.infer<typeof DefinitionRow>;

const TermRow = z.object({ basis: BasisColumn, term: z.string() });

const PlaceRow = z.object({
  entry: z.number(),
  anchor: z.string(),
  origin: z.string(),
  defined_for: optionalText,
  section: optionalText,
  heading: optionalText,
  text: optionalText,
  url: z.string(),
});

/**
 * Every definition there is, with its entry and the document it was read from. An entry can leave the catalog before the list that has its definitions is read again, and those are skipped.
 *
 * A document read because a call named it is searched only when a call names it.
 */
const DEFINITIONS =
  "definitions n LEFT JOIN entries e ON e.rowid = n.entry LEFT JOIN documents d ON n.origin = 'document' AND d.entry = n.entry AND d.latest = 1 WHERE (n.entry IS NULL OR e.rowid IS NOT NULL)";
const IS_WANTED =
  "iif(:entries IS NOT NULL, n.entry IN (SELECT value FROM json_each(:entries)), (n.origin <> 'document' OR d.scope IS 'index') AND iif(n.entry IS NULL, :includeUncatalogued, :bodies IS NULL OR e.body IN (SELECT value FROM json_each(:bodies))))";
const IS_CURRENT = '(e.is_current IS NOT 0 AND n.source_status IS NULL)';

const BY_KEY = `SELECT n.*, e.id AS entry_id, e.published, e.is_draft, coalesce(${IS_WANTED}, 0) AS is_wanted, ${IS_CURRENT} AS is_current FROM ${DEFINITIONS} AND n.key = :key ORDER BY n.rowid`;
const TERMS_BY_KEY = `SELECT n.term, n.basis, min(n.rowid) FROM json_each(:keys) k CROSS JOIN ${DEFINITIONS} AND n.key = k.value AND ${IS_WANTED} AND (:includeSuperseded OR ${IS_CURRENT}) GROUP BY n.key`;

/** The first row of a place comes last, so that it is the one to stay in a map. */
const SAME_PLACES =
  'SELECT entry, anchor, origin, defined_for, section, heading, text, url FROM definitions WHERE entry IN (SELECT value FROM json_each(?)) AND anchor IN (SELECT value FROM json_each(?)) ORDER BY rowid DESC';

/** The columns that a definition decides. */
function encode(definition: Definition, entry: number | null) {
  return {
    key: termKey(definition.term),
    term: definition.term,
    defined_for: definition.definedFor ?? null,
    entry,
    source: definition.source ?? null,
    source_status: definition.sourceStatus ?? null,
    section: definition.sectionId ?? null,
    heading: definition.heading ?? null,
    anchor: definition.anchor ?? null,
    text: definition.text ?? null,
    basis: definition.basis,
    url: definition.url,
  } satisfies Record<string, SQLInputValue>;
}
type EncodedDefinition = ReturnType<typeof encode>;
type StoredColumns = Readonly<Record<string, SQLOutputValue>>;

const wholeOf = (row: EncodedDefinition | StoredColumns) =>
  JSON.stringify([
    row.key,
    row.term,
    row.defined_for,
    row.entry,
    row.source,
    row.source_status,
    row.section,
    row.heading,
    row.anchor,
    row.text,
    row.basis,
    row.url,
  ]);
/** What stays the same when a publisher rewords a definition or moves it to another heading. */
const placeOf = (row: EncodedDefinition | StoredColumns) =>
  JSON.stringify([
    row.key,
    row.defined_for,
    row.entry,
    row.source,
    row.anchor ?? row.section ?? row.url,
  ]);

/** Takes each row of `old` for one of `next` that has the same sign. `old` and `next` of the result are what is left of both. */
function pairOff(
  old: readonly StoredColumns[],
  next: readonly EncodedDefinition[],
  signOf: (row: EncodedDefinition | StoredColumns) => string,
): {
  next: EncodedDefinition[];
  old: StoredColumns[];
  pairs: [StoredColumns, EncodedDefinition][];
} {
  const waiting = Map.groupBy(old, signOf);
  const pairs: [StoredColumns, EncodedDefinition][] = [];
  const unpaired = next.filter((row) => {
    const match = waiting.get(signOf(row))?.shift();
    if (match !== undefined) pairs.push([match, row]);
    return match === undefined;
  });
  return { pairs, old: [...waiting.values()].flat(), next: unpaired };
}

function decode(row: DefinitionRow): Definition {
  return {
    term: row.term,
    basis: row.basis,
    url: row.url,
    ...(row.defined_for !== undefined && { definedFor: row.defined_for }),
    ...(row.entry_id !== undefined && { entryId: row.entry_id }),
    ...(row.source !== undefined && { source: row.source }),
    ...(row.source_status !== null && { sourceStatus: row.source_status }),
    ...(row.section !== undefined && { sectionId: row.section }),
    ...(row.heading !== undefined && { heading: row.heading }),
    ...(row.anchor !== undefined && { anchor: row.anchor }),
    ...(row.text !== undefined && { text: row.text }),
  };
}

/** One definition, and the rows that hold it: the list's, the document's own, or both. */
interface Candidate extends FoundDefinition {
  /** Spelled as the caller spelled it. */
  isAsAsked: boolean;
  isCurrent: boolean;
  isDraft: boolean;
  /** Its text is the term and nothing more, as where a document lists the terms it takes from others. */
  isNameOnly: boolean;
  published: string;
  /** Those the scope lets a search see, in ascending order. */
  rowids: number[];
}

/** Joins the rows of one place. The words are the document's where it has the definition, and what the term belongs to is known from the list. */
function merge(rows: readonly DefinitionRow[], asked: string): Candidate | undefined {
  const isAsAsked = (row: DefinitionRow) => normaliseText(row.term) === asked;
  const choose = (from: DefinitionRow[]) => from.find(isAsAsked) ?? from[0];
  const listed = choose(rows.filter(({ origin }) => origin !== DOCUMENT));
  const own = choose(rows.filter(({ origin }) => origin === DOCUMENT));
  const row = own ?? listed;
  const rowids = rows.filter((each) => each.is_wanted === 1).map(({ rowid }) => rowid);
  if (row === undefined || rowids.length === 0) return;
  const definedFor = listed?.defined_for ?? row.defined_for;
  return {
    definition: {
      ...decode(row),
      basis: listed?.origin === 'nist-glossary' ? row.basis : (listed?.basis ?? row.basis),
      ...(definedFor !== undefined && { definedFor }),
    },
    ...(row.entry !== null && { entry: row.entry }),
    isAsAsked: rows.some(isAsAsked),
    isCurrent: rows.every((each) => each.is_current === 1),
    isDraft: row.is_draft === 1,
    isNameOnly: row.text !== undefined && termKey(row.text) === termKey(row.term),
    published: row.published ?? '',
    rowids,
  };
}

/** It belongs to an interface or a property. In a glossary the same field has another name of the term. */
const isOwned = ({ definition: { basis, definedFor } }: Candidate) =>
  basis !== 'glossary' && definedFor !== undefined;

const isInText = ({ definition: { basis } }: Candidate) => basis === 'in_text';

/** Only the printed label and whitespace may differ. An alias or a source status carries information the PDF lacks. */
function nistPairKey(row: DefinitionRow): string | undefined {
  if (
    !row.is_wanted ||
    row.entry === null ||
    row.anchor !== undefined ||
    row.defined_for !== undefined ||
    row.source_status !== null ||
    row.text === undefined
  )
    return;
  let meaning = row.text;
  if (row.origin === DOCUMENT && row.basis === 'terminology_section') {
    const end = meaning.indexOf('\n');
    if (end < 0 || meaning.slice(0, end).toLowerCase() !== row.term.toLowerCase()) return;
    meaning = meaning.slice(end + 1);
  } else if (row.origin !== 'nist-glossary' || row.basis !== 'glossary') return;
  const words = meaning.trim().replace(/\s+/g, ' ');
  return words ? JSON.stringify([row.entry, row.term.toLowerCase(), words]) : undefined;
}

/**
 * The best answer first. What says nothing but the term comes last of all, and definitions extracted from running text rank after definitions with any other basis. Among the rest: the term as it was asked for before its other forms, a published document before a draft, a term by itself before one that belongs to an interface or a property, and then the newest document. A date that is missing comes last.
 */
const byRank = (a: Candidate, b: Candidate) =>
  Number(a.isNameOnly) - Number(b.isNameOnly) ||
  Number(isInText(a)) - Number(isInText(b)) ||
  Number(b.isAsAsked) - Number(a.isAsAsked) ||
  Number(a.isDraft) - Number(b.isDraft) ||
  Number(isOwned(a)) - Number(isOwned(b)) ||
  (a.published === b.published ? 0 : a.published > b.published ? -1 : 1) ||
  (a.rowids[0] ?? 0) - (b.rowids[0] ?? 0);

/** SQL of the `definitions` table. */
export class DefinitionStore {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  /**
   * Puts the definitions of a list, or of a part of one, in place of those it had. Call it inside `write()`, after `CatalogStore.replaceList()` when the same list has entries.
   *
   * A definition that is still there keeps its row number, reworded or not, so that a walk through results goes on.
   *
   * @returns Ids that no entry has. A definition with such an id is stored under the printed name of its source, and one without a name isn't stored.
   */
  replaceList(origin: ListId, definitions: readonly Definition[]): string[] {
    const ids = new Set(definitions.flatMap(({ entryId }) => entryId ?? []));
    const entries = new Map(
      this.#database
        .prepare(
          'SELECT wanted.value AS id, e.rowid FROM json_each(?) wanted CROSS JOIN entries e ON e.id = wanted.value',
        )
        .all(JSON.stringify([...ids]))
        .map(({ id, rowid }) => [String(id), Number(rowid)]),
    );
    const next = definitions.flatMap((definition) => {
      const { entryId, source, ...rest } = definition;
      const entry = entryId === undefined ? undefined : entries.get(entryId);
      if (entry !== undefined) return [encode(rest, entry)];
      return entryId === undefined || source !== undefined ? [encode(definition, null)] : [];
    });
    const old = this.#database
      .prepare('SELECT * FROM definitions WHERE origin = ? ORDER BY rowid')
      .all(origin);
    this.#replace(origin, old, next);
    return [...ids].filter((id) => !entries.has(id));
  }

  /**
   * Puts the definitions a document has in place of those it had. `entry` is a row number. Call it inside `write()`, together with `DocumentStore.put()`, and only for the latest text of the entry: other versions have none here.
   */
  replaceDocument(entry: number, definitions: readonly Definition[]): void {
    const old = this.#database
      .prepare('SELECT * FROM definitions WHERE entry = ? AND origin = ? ORDER BY rowid')
      .all(entry, DOCUMENT);
    this.#replace(
      DOCUMENT,
      old,
      definitions.map((definition) => encode(definition, entry)),
    );
  }

  /**
   * Every definition of a term, whatever its case, its accents, and the number of its last word.
   *
   * Where a list and the document itself have the same definition, it is one, with the document's words.
   */
  find(term: string, scope: DefinitionScope, { after, limit }: PageRequest): DefinitionPage {
    return this.#database.read(() => {
      const watermark = after?.watermark ?? this.#highestRow();
      const returned = new Set(after?.returned);
      const includeSuperseded = 'entries' in scope || scope.includeSuperseded;
      const candidates = this.#candidates(term, scope).flatMap((candidate) => {
        const rowids = candidate.rowids.filter((rowid) => rowid <= watermark);
        return rowids.length === 0 ? [] : [{ ...candidate, rowids }];
      });
      const wanted = candidates.filter(({ isCurrent }) => includeSuperseded || isCurrent);
      const remaining = wanted.filter(({ rowids }) => !rowids.some((rowid) => returned.has(rowid)));
      const page = remaining.slice(0, limit);
      return {
        definitions: this.#completed(page),
        rowSum: wanted.flatMap(({ rowids }) => rowids).reduce((sum, rowid) => sum + rowid, 0),
        total: wanted.length,
        supersededMatches: candidates.length - wanted.length,
        ...(remaining.length > page.length && {
          next: {
            watermark,
            returned: [...returned, ...page.flatMap(({ rowids }) => rowids)],
          },
        }),
      };
    });
  }

  /**
   * Other spellings of `term` joined or spaced differently, and then other terms that have every word of `term`, as printed, shortest first, and how many there are.
   *
   * It goes through the keys of all definitions, so ask once for a search and not for each of its pages.
   */
  similar(term: string, scope: DefinitionScope, limit: number): { terms: string[]; total: number } {
    // A key has only its last word in the singular. In front of another word, each has the form it was written in.
    const askedKey = termKey(term);
    const words = termKey(`${term} x`).split(' ').slice(0, -1);
    if (words.length === 0) return { terms: [], total: 0 };
    const singulars = new Map<string, string>();
    const singular = (word: string) => {
      const known = singulars.get(word) ?? termKey(word);
      singulars.set(word, known);
      return known;
    };
    const wanted = words.map(singular);
    const hasEvery = (key: string) => {
      const others = key.split(' ');
      const forms = new Set([...others.slice(0, -1).map(singular), others.at(-1)]);
      return wanted.every((word) => forms.has(word));
    };
    // The longest stretch that every key with these words is sure to have, for SQLite to pass over the rest.
    const part = words
      .map((word) => commonStart(word, singular(word)))
      .reduce((a, b) => (b.length > a.length ? b : a));
    const joined = askedKey.replaceAll(' ', '');
    return this.#database.read(() => {
      const respelledKeys = this.#database
        .prepare(
          "SELECT DISTINCT key FROM definitions WHERE replace(key, ' ', '') = ? AND key <> ?",
        )
        .all(joined, askedKey)
        .map(({ key }) => String(key));
      const respelledSet = new Set(respelledKeys);
      const containingKeys = this.#database
        .prepare('SELECT DISTINCT key FROM definitions WHERE instr(key, ?) > 0 AND key <> ?')
        .all(part, askedKey)
        .map(({ key }) => String(key))
        .filter((key) => !respelledSet.has(key) && hasEvery(key));
      const isNamed = 'entries' in scope;
      const readTerms = (keys: readonly string[]) =>
        keys.length === 0
          ? []
          : this.#database
              .prepare(TERMS_BY_KEY)
              .all({
                ...parametersOf(scope),
                keys: JSON.stringify(keys),
                includeSuperseded: Number(isNamed || scope.includeSuperseded),
              })
              .flatMap((row) => readRow(TermRow, row, 'definitions.term') ?? [])
              .map(({ basis, term: other }) => printedTerm(other, basis))
              .sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
      const terms = [...readTerms(respelledKeys), ...readTerms(containingKeys)];
      return { terms: terms.slice(0, limit), total: terms.length };
    });
  }

  /** What the key finds, one for each place, in the order of a page. */
  #candidates(term: string, scope: DefinitionScope): Candidate[] {
    const rows = this.#database
      .prepare(BY_KEY)
      .all({ ...parametersOf(scope), key: termKey(term) })
      .flatMap((row) => readRow(DefinitionRow, row, 'definitions') ?? []);
    // A glossary entry can describe several printed occurrences. Join it to the first and keep every other location.
    const printed = new Map<string, number>();
    if (rows.some(({ origin }) => origin === 'nist-glossary')) {
      for (const row of rows) {
        if (row.origin !== DOCUMENT) continue;
        const key = nistPairKey(row);
        if (key && !printed.has(key)) printed.set(key, row.rowid);
      }
    }
    const places = Map.groupBy(rows, (row) => {
      if (row.entry !== null && row.anchor !== undefined) return `${row.entry}#${row.anchor}`;
      const key = row.origin === 'nist-glossary' ? nistPairKey(row) : undefined;
      return key ? (printed.get(key) ?? row.rowid) : row.rowid;
    });
    const asked = normaliseText(term);
    return [...places.values()].flatMap((place) => merge(place, asked) ?? []).sort(byRank);
  }

  /** Completes the definitions of a page from what else is stored of their places. A list has no words and the document doesn't say what the term belongs to, and the two can know one place by different terms. */
  #completed(page: readonly Candidate[]): FoundDefinition[] {
    const words = new Map<string, Partial<Definition>>();
    const owners = new Map<string, string>();
    const anchors = page.flatMap(({ definition }) => definition.anchor ?? []);
    const entries = new Set(page.flatMap(({ entry }) => entry ?? []));
    const stored = this.#database
      .prepare(SAME_PLACES)
      .all(JSON.stringify([...entries]), JSON.stringify(anchors));
    for (const row of stored) {
      const placeRow = readRow(PlaceRow, row, 'definitions.place');
      if (!placeRow) continue;
      const { entry, anchor, origin, defined_for, section, heading, text, url } = placeRow;
      const place = `${entry}#${anchor}`;
      if (origin !== DOCUMENT) {
        if (defined_for !== undefined) owners.set(place, defined_for);
      } else if (text !== undefined) {
        words.set(place, {
          text,
          url,
          ...(section !== undefined && { sectionId: section }),
          ...(heading !== undefined && { heading }),
        });
      }
    }
    return page.map(({ definition, entry }) => {
      const place = `${entry}#${definition.anchor}`;
      const definedFor = definition.definedFor ?? owners.get(place);
      return {
        definition: {
          ...definition,
          ...(definedFor !== undefined && { definedFor }),
          ...(definition.text === undefined && words.get(place)),
        },
        ...(entry !== undefined && { entry }),
      };
    });
  }

  #highestRow(): number {
    const row = this.#database.prepare('SELECT max(rowid) AS highest FROM definitions').get();
    return Number(row?.highest ?? 0);
  }

  /** Writes only what differs. */
  #replace(
    origin: string,
    old: readonly StoredColumns[],
    next: readonly EncodedDefinition[],
  ): void {
    const changed = pairOff(old, next, wholeOf);
    const rest = pairOff(changed.old, changed.next, placeOf);
    const update = this.#database.prepare(
      'UPDATE definitions SET key = ?, term = ?, defined_for = ?, entry = ?, source = ?, source_status = ?, section = ?, heading = ?, anchor = ?, text = ?, basis = ?, url = ? WHERE rowid = ?',
    );
    for (const [{ rowid }, row] of rest.pairs) {
      update.run(...Object.values(row), Number(rowid));
    }
    const drop = this.#database.prepare('DELETE FROM definitions WHERE rowid = ?');
    for (const { rowid } of rest.old) drop.run(Number(rowid));
    const first = this.#database.takeRowids('definitions', rest.next.length);
    const insert = this.#database.prepare(
      'INSERT INTO definitions (rowid, origin, key, term, defined_for, entry, source, source_status, section, heading, anchor, text, basis, url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const [i, row] of rest.next.entries()) {
      insert.run(first + i, origin, ...Object.values(row));
    }
  }
}

/** The parameters of `IS_WANTED`. */
function parametersOf(scope: DefinitionScope): Record<string, SQLInputValue> {
  if ('entries' in scope) {
    return { entries: JSON.stringify(scope.entries), bodies: null, includeUncatalogued: 0 };
  }
  const { bodies, includeUncatalogued } = scope;
  return {
    entries: null,
    bodies: bodies === undefined ? null : JSON.stringify(bodies),
    includeUncatalogued: Number(includeUncatalogued),
  };
}

function commonStart(a: string, b: string): string {
  let length = 0;
  while (length < a.length && a[length] === b[length]) length += 1;
  return a.slice(0, length);
}

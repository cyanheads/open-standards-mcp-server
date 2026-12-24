/**
 * @fileoverview The source for Internet-Drafts: the IETF's list of every draft, the Datatracker's record of one with its revisions, and the text of any revision from the archive.
 * @module src/services/sources/ietf-draft
 */

import { z } from '@cyanheads/mcp-ts-core';
import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type {
  CatalogEntry,
  DocumentVersion,
  ParsedSection,
  SourceStamp,
} from '../../domain/model.js';
import { isoDate } from '../../domain/reference/versions.js';
import { documentNotices } from './shared/document-notices.js';
import { readHtml } from './shared/html-reader.js';
import { decodeHtml, generatorOf } from './shared/html-walk.js';
import { readPagedText } from './shared/page-text.js';
import { xml2rfc } from './shared/profiles/xml2rfc.js';
import type {
  ListedEntry,
  ListLoad,
  ReadRequest,
  ReadResult,
  RelationTarget,
  SourceAdapter,
  SourceIo,
} from './source-adapter.js';

const LIST_URL = 'https://www.ietf.org/id/all_id2.txt';

/** A shorter list is a broken one: there were 45,151 rows in December 2026. */
const LEAST_DRAFTS = 40_000;
/** The columns the file documents. More can be added after them. */
const COLUMNS = 17;

const LIFETIME_MS = 185 * 86_400_000;

const pageOf = (name: string) => `https://datatracker.ietf.org/doc/${encodeURI(name)}/`;
/** Without its extension. */
const archived = (name: string, revision: string) =>
  `https://www.ietf.org/archive/id/${encodeURI(name)}-${revision}`;

const broken = (url: string, message: string, cause?: unknown) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url }, { cause });

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The names in `Jane Doe <jane@example.com>, John Roe <john@example.com>`. Somebody with two addresses stands there twice. */
const namesIn = (column: string) => {
  const names = column
    .replace(/<[^<>]*>/g, '')
    .split(',')
    .map((name) => oneLine(name.split('<', 1)[0] ?? ''))
    .filter((name) => name !== '' && !name.includes('@'));
  return [...new Set(names)];
};

/** A title without the e-mail address that one of them has in it. */
const titleIn = (text: string) =>
  oneLine(text)
    .split(' ')
    .filter((word) => !/[^@]@[^@]+\.[^@]/.test(word))
    .join(' ');

/** A group that takes a draft on publishes it under its own name. */
const isAdopted = (name: string) => /^draft-(?:ietf|irtf|iab)-/i.test(name);

/** The IESG and the RFC Editor stop the clock while they work on a draft. */
const canExpire = (state: string, iesgState: string) =>
  state === 'Active' && /^(?:I-D Exists|$)/.test(iesgState);

/** Set while the date is ahead. A draft can stay active long after it. */
const ahead = (date: string | undefined, readAt: string) =>
  date !== undefined && date >= readAt.slice(0, 10) ? { expiresOn: date } : {};

/** What replaced a draft is another draft, or in one case a page about a change of status. */
const replacement = (name: string): RelationTarget =>
  /^draft-/i.test(name) ? name : { title: name, url: pageOf(name) };

/** One row of the list. Undefined for a draft without a state, of which nothing can be said. */
function toEntry(row: string, readAt: string): ListedEntry | undefined {
  const columns = row.split('\t');
  if (columns.length < COLUMNS) {
    throw broken(LIST_URL, 'The list of Internet-Drafts has a row without all of its columns.');
  }
  // By the numbers that the file gives its columns.
  const column = (at: number) => oneLine(columns[at] ?? '');
  const alias = column(0);
  const status = column(2);
  const rfc = column(4);
  const group = column(7);
  const files = column(12);
  const [, name, version] = /^(draft-.+)-(\d\d)$/i.exec(alias) ?? [];
  if (name === undefined || version === undefined) {
    throw broken(LIST_URL, `The list of Internet-Drafts has a row for "${alias}".`);
  }
  if (status === '') return undefined;
  const published = isoDate(column(6));
  const names = namesIn(column(14));
  const supersededBy = [
    ...(/^\d+$/.test(rfc) ? [`RFC${Number(rfc)}`] : []),
    ...column(5)
      .split(',')
      .map((target) => target.trim())
      .filter(Boolean)
      .map(replacement),
  ];
  const expiry =
    published !== undefined && canExpire(status, column(3))
      ? new Date(Date.parse(published) + LIFETIME_MS).toISOString().slice(0, 10)
      : undefined;
  // Only the rows of active drafts say which files there are.
  const isTextOnly = files !== '' && !files.split(',').includes('.html');
  return {
    id: name,
    body: 'ietf',
    aliases: [alias],
    title: titleIn(column(13)),
    version,
    status,
    adopted: isAdopted(name),
    url: pageOf(name),
    textUrl: `${archived(name, version)}${isTextOnly ? '.txt' : '.html'}`,
    indexable: false,
    ...(published !== undefined && { published }),
    ...(names.length > 0 && { authors: names }),
    ...(group !== '' && { group }),
    ...(supersededBy.length > 0 && { supersededBy }),
    ...ahead(expiry, readAt),
  };
}

async function loadDrafts(have: SourceStamp | undefined, io: SourceIo): Promise<ListLoad> {
  const answer = await io.http.text({ url: LIST_URL, have }, io);
  if (answer.state === 'unchanged') return answer;
  const { body, stamp } = answer;
  if (!body.trimEnd().endsWith('\n# end')) {
    throw broken(LIST_URL, 'The list of Internet-Drafts was cut off.');
  }
  const rows = body.split(/\r?\n/).filter((line) => line !== '' && !line.startsWith('#'));
  if (rows.length < LEAST_DRAFTS) {
    throw broken(LIST_URL, `The list of Internet-Drafts came back with only ${rows.length} rows.`);
  }
  const entries = rows.flatMap((row) => toEntry(row, stamp.readAt) ?? []);
  return { state: 'loaded', stamp, entries };
}

/** The Datatracker's record of a draft. It also holds the authors' and shepherd's e-mail addresses, which are not read. */
const DraftRecord = z.object({
  abstract: z.string().nullish(),
  authors: z.array(z.object({ name: z.string() })),
  /** `2027-05-25 10:57:55`. */
  expires: z.string().nullish(),
  group: z.object({ acronym: z.string() }).nullish(),
  iesg_state: z.string().nullish(),
  name: z.string(),
  rev: z.string().regex(/^\d\d$/),
  /** Revisions of the drafts it replaced and of the one that replaced it are here too, and the RFC it became, each under its own name. */
  rev_history: z.array(z.object({ name: z.string(), published: z.string(), rev: z.string() })),
  state: z.string().nullish(),
  title: z.string().regex(/\S/),
});
type DraftRecord = z.infer<typeof DraftRecord>;

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const dayOf = (time: string | null | undefined) => isoDate(time?.slice(0, 10) ?? '');

/** @returns Undefined when the Datatracker has no draft of that name. */
async function readRecord(
  name: string,
  io: SourceIo,
): Promise<{ readAt: string; record: DraftRecord } | undefined> {
  const url = `${pageOf(name)}doc.json`;
  const answer = await io.http.json({ url, expect: [404] }, io);
  if (answer.state === 'status') return undefined;
  const parsed = DraftRecord.safeParse(answer.body);
  if (!parsed.success) {
    throw broken(url, `The Datatracker's record of ${name} can't be read.`, parsed.error);
  }
  const { data: record } = parsed;
  if (!sameName(record.name, name)) {
    throw broken(url, `The Datatracker answered with ${record.name} for ${name}.`);
  }
  return { readAt: answer.stamp.readAt, record };
}

/** Revisions under the draft's own name, newest first. */
const ownRevisions = ({ name, rev_history: history }: DraftRecord) =>
  history
    .filter((revision) => sameName(revision.name, name) && /^\d\d$/.test(revision.rev))
    .sort((a, b) => Number(b.rev) - Number(a.rev));

async function detail(
  target: { entry: CatalogEntry } | { id: string },
  io: SourceIo,
): Promise<ListedEntry | undefined> {
  const entry = 'entry' in target ? target.entry : undefined;
  const asked = 'entry' in target ? target.entry.id : target.id;
  if (!/^draft-[\w.+-]+$/i.test(asked)) return undefined;
  const found = await readRecord(asked, io);
  if (found === undefined) return undefined;
  const { readAt, record } = found;
  const { name, rev: version } = record;
  const status = record.state || entry?.currency.status;
  if (!status) return undefined;
  const isListed = entry?.version === version;
  // The list's own date for the same revision can differ by a day, since the record counts days in UTC.
  const published = (isListed && entry.published) || dayOf(ownRevisions(record)[0]?.published);
  const abstract = oneLine(record.abstract ?? '');
  const authors = record.authors.map((author) => oneLine(author.name)).filter(Boolean);
  const group = record.group?.acronym;
  const rfc = record.rev_history.findLast((event) => /^rfc\d+$/i.test(event.name))?.name;
  return {
    id: entry?.id ?? name,
    body: 'ietf',
    aliases: [`${name}-${version}`],
    title: titleIn(record.title),
    version,
    status,
    adopted: isAdopted(name),
    url: pageOf(name),
    textUrl: (isListed && entry.textUrl) || `${archived(name, version)}.html`,
    indexable: false,
    ...(abstract !== '' && { abstract }),
    ...(authors.length > 0 && { authors }),
    ...(group !== undefined && group !== 'none' && { group }),
    ...(published !== undefined && { published }),
    ...(status === 'RFC' && rfc !== undefined && { supersededBy: [`RFC${Number(rfc.slice(3))}`] }),
    ...(canExpire(status, record.iesg_state ?? '') && ahead(dayOf(record.expires), readAt)),
  };
}

async function versions(entry: CatalogEntry, io: SourceIo): Promise<DocumentVersion[]> {
  const found = await readRecord(entry.id, io);
  if (found === undefined) {
    throw broken(pageOf(entry.id), `The Datatracker has no record of ${entry.id}.`);
  }
  const { record } = found;
  const seen = new Set<string>();
  return ownRevisions(record).flatMap(({ published: time, rev: version }) => {
    if (seen.has(version)) return [];
    seen.add(version);
    const published = dayOf(time);
    const isLatest = version === record.rev;
    return {
      version,
      isLatest,
      url: `${pageOf(entry.id)}${version}/`,
      ...(published !== undefined && { published }),
      ...(isLatest && record.state && { status: record.state }),
    };
  });
}

const OPENING_LENGTH = 6000;
const DRAFT_NAME = /\bdraft-[\w.+-]*-\d\d(?!\d)/gi;

/**
 * Checks that a page is the revision that was asked for, by the names of drafts in its opening lines.
 *
 * A few early drafts don't print their own name. They still call themselves Internet Drafts and number their pages, which an error page doesn't.
 */
function checkName(text: string, name: string, url: string): void {
  const opening = text.slice(0, OPENING_LENGTH);
  const printed = (opening.match(DRAFT_NAME) ?? []).map((found) => found.toLowerCase());
  if (printed.includes(name.toLowerCase())) return;
  const isPagedDraft = /\binternet[\s-]drafts?\b/i.test(opening) && /\bpage\s\s?\d/i.test(text);
  if (printed.length === 0 && isPagedDraft) return;
  throw broken(
    url,
    printed[0] === undefined
      ? `The page for ${name} is not that draft.`
      : `The page for ${name} holds ${printed[0]}.`,
  );
}

const textOf = (sections: readonly ParsedSection[]) =>
  sections.flatMap(({ blocks }) => blocks.map(({ text }) => text)).join('\n');

function readDraftHtml(html: string, name: string, url: string): ParsedSection[] {
  if (!/^xml2rfc \d/.test(generatorOf(html) ?? '')) {
    throw broken(url, `The page for ${name} was not made by the IETF's tool.`);
  }
  const { complete, sections } = readHtml([{ html, url }], xml2rfc);
  checkName(textOf(sections), name, url);
  if (!complete) throw broken(url, `The page of ${name} was cut off.`);
  return sections;
}

function readDraftText(text: string, name: string, title: string, url: string): ParsedSection[] {
  if (/^\s*<(?:!doctype|html)\b/i.test(text)) {
    throw broken(url, `The page for ${name} is not that draft.`);
  }
  checkName(text, name, url);
  return readPagedText(text, { title, url }).sections;
}

/** Revisions are asked for as HTML first. The early ones exist as text alone. */
async function read({ entry, have, version }: ReadRequest, io: SourceIo): Promise<ReadResult> {
  const { id, title } = entry;
  const revision = version?.version ?? entry.version ?? '';
  if (!/^\d\d$/.test(revision)) return { state: 'no_such_version' };
  const isLatest = revision === entry.version;
  const address = archived(id, revision);
  const name = `${id}-${revision}`;
  const result = (sections: ParsedSection[], stamp: SourceStamp): ReadResult => ({
    state: 'read',
    document: {
      entryId: id,
      version: revision,
      isLatest,
      partial: false,
      sections,
      stamp,
      ...documentNotices(sections),
    },
  });

  if (!isLatest || entry.textUrl !== `${address}.txt`) {
    const url = `${address}.html`;
    const answer = await io.http.bytes({ url, have, expect: [404] }, io);
    if (answer.state === 'unchanged') return { state: 'unchanged' };
    if (answer.state === 'ok') {
      const html = decodeHtml(answer.body, answer.contentType);
      return result(readDraftHtml(html, name, url), answer.stamp);
    }
  }
  const url = `${address}.txt`;
  const answer = await io.http.text({ url, have, expect: [404] }, io);
  if (answer.state === 'unchanged') return { state: 'unchanged' };
  if (answer.state === 'ok') {
    return result(readDraftText(answer.body, name, title, url), answer.stamp);
  }
  return isLatest ? { state: 'unreadable', why: 'broken_link' } : { state: 'no_such_version' };
}

/** Internet-Drafts, whose versions are their two-digit revisions. A revision never changes once it is out. */
export const ietfDraftAdapter: SourceAdapter = {
  parserVersion: 1,
  lists: [
    { id: 'ietf-draft', bodies: ['ietf'], ids: /^draft-/i, isNamed: false, refreshHours: 24 },
  ],
  loadList: (id, have, io) =>
    id === 'ietf-draft'
      ? loadDrafts(have, io)
      : Promise.reject(new Error(`The Internet-Draft source has no list "${id}".`)),
  detail,
  versions,
  read,
};

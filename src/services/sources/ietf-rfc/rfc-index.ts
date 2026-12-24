/**
 * @fileoverview The RFC Editor's index: every RFC with its date, status, and what replaced or updated it, the BCP, STD, and FYI sets, and the numbers that were never issued. The JSON index is read first, and the XML one when that fails.
 * @module src/services/sources/ietf-rfc/rfc-index
 */

import { z } from '@cyanheads/mcp-ts-core';
import { McpError, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { logger, requestContextService } from '@cyanheads/mcp-ts-core/utils';
import { Parser } from 'htmlparser2';
import type { SourceStamp } from '../../../domain/model.js';
import { isoDate } from '../../../domain/reference/versions.js';
import type { ListedEntry, ListLoad, SourceIo } from '../source-adapter.js';

const JSON_URL = 'https://www.rfc-editor.org/api/v1/rfc-index.json';
const XML_URL = 'https://www.rfc-editor.org/rfc-index.xml';

/** A shorter list is a broken one: the index had 9,886 RFCs and 189 unissued numbers in December 2026. */
const LEAST_RFCS = 9000;
const LEAST_NEVER_ISSUED = 150;

/** What both indexes say of one RFC. */
interface IndexedRfc {
  abstract: string;
  authors: readonly string[];
  group: string | undefined;
  hasHtml: boolean;
  keywords: readonly string[];
  number: number;
  obsoletedBy: readonly number[];
  published: string;
  status: string;
  /** `BCP14`. */
  subseries: readonly string[];
  title: string;
  updatedBy: readonly number[];
}

const RfcLinks = z.array(z.object({ number: z.int().positive() }));

const JsonIndex = z.object({
  index: z.array(
    z.object({
      abstract: z.string().nullish(),
      // The other fields of an author hold an e-mail address.
      authors: z.array(z.object({ titlepage_name: z.string() })),
      formats: z.array(z.object({ format: z.string() })),
      group: z.object({ acronym: z.string() }).nullish(),
      keywords: z.array(z.string()).nullish(),
      number: z.int().positive(),
      obsoleted_by: RfcLinks,
      published: z.iso.date(),
      status: z.object({ name: z.string().regex(/\S/) }),
      subseries: z.array(z.object({ number: z.int().positive(), type: z.string() })),
      title: z.string().regex(/\S/),
      updated_by: RfcLinks,
    }),
  ),
});

const broken = (url: string, message: string, cause?: unknown) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url }, { cause });

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** `proposed standard` in one index and `PROPOSED STANDARD` in the other are "Proposed Standard". */
const titleCase = (status: string) =>
  oneLine(status)
    .toLowerCase()
    .replace(/(?<=^| )\p{L}/gu, (letter) => letter.toUpperCase());

/** From May 2002 on the index knows the day. Every earlier RFC has the first of its month, which stands for an unknown day. */
const knownDate = (date: string) => (date < '2002-05' ? date.slice(0, 7) : date);

const rfcId = (number: number) => `RFC${number}`;
/** The two indexes list a relation in different orders, and the JSON one names an RFC twice in a few. */
const inOrder = (numbers: readonly number[]) =>
  [...new Set(numbers)].sort((a, b) => a - b).map(rfcId);

function toEntry(rfc: IndexedRfc): ListedEntry {
  const { group, hasHtml, number, status } = rfc;
  const url = `https://www.rfc-editor.org/rfc/rfc${number}.html`;
  const abstract = oneLine(rfc.abstract);
  const authors = rfc.authors.map(oneLine).filter(Boolean);
  // Whoever searches for "STD 97" or "BCP14" means the documents that have the number.
  const numbers = rfc.subseries.flatMap((id) => [id, id.replace(/(?<=\D)(?=\d)/, ' ')]);
  const keywords = [...rfc.keywords.map(oneLine).filter(Boolean), ...numbers];
  return {
    id: rfcId(number),
    body: 'ietf',
    aliases: [`RFC ${number}`, `rfc${number}`],
    title: oneLine(rfc.title),
    published: knownDate(rfc.published),
    status: titleCase(status),
    url,
    indexable: hasHtml,
    ...(hasHtml && { textUrl: url }),
    ...(abstract !== '' && { abstract }),
    ...(authors.length > 0 && { authors }),
    ...(keywords.length > 0 && { keywords }),
    ...(group !== undefined && { group }),
    ...(rfc.obsoletedBy.length > 0 && { supersededBy: inOrder(rfc.obsoletedBy) }),
    ...(rfc.updatedBy.length > 0 && { updatedBy: inOrder(rfc.updatedBy) }),
  };
}

function toLoad(rfcs: readonly IndexedRfc[], stamp: SourceStamp, url: string): ListLoad {
  if (rfcs.length < LEAST_RFCS) {
    throw broken(url, `The RFC index came back with only ${rfcs.length} RFCs.`);
  }
  const groups = new Map<string, string[]>();
  for (const { number, subseries } of [...rfcs].sort((a, b) => a.number - b.number)) {
    for (const id of subseries) {
      const members = groups.get(id);
      if (members) members.push(rfcId(number));
      else groups.set(id, [rfcId(number)]);
    }
  }
  return {
    state: 'loaded',
    stamp,
    entries: rfcs.map(toEntry),
    groups: [...groups].map(([id, members]) => ({ id, members })),
  };
}

async function loadJson(have: SourceStamp | undefined, io: SourceIo): Promise<ListLoad> {
  const answer = await io.http.json({ url: JSON_URL, have }, io);
  if (answer.state === 'unchanged') return answer;
  const parsed = JsonIndex.safeParse(answer.body);
  if (!parsed.success) {
    throw broken(JSON_URL, 'The RFC index does not have the form it should.', parsed.error);
  }
  const rfcs = parsed.data.index.map(
    (rfc): IndexedRfc => ({
      abstract: rfc.abstract ?? '',
      authors: rfc.authors.map((author) => author.titlepage_name),
      group: rfc.group?.acronym === 'none' ? undefined : rfc.group?.acronym,
      hasHtml: rfc.formats.some(({ format }) => format === 'html'),
      keywords: rfc.keywords ?? [],
      number: rfc.number,
      obsoletedBy: rfc.obsoleted_by.map(({ number }) => number),
      published: rfc.published,
      status: rfc.status.name,
      subseries: rfc.subseries.map(({ number, type }) => `${type.toUpperCase()}${number}`),
      title: rfc.title,
      updatedBy: rfc.updated_by.map(({ number }) => number),
    }),
  );
  return toLoad(rfcs, answer.stamp, JSON_URL);
}

/** One record of the XML index. The texts of its elements are under their path: `title`, `author/name`, `obsoleted-by/doc-id`. */
interface XmlRecord {
  fields: ReadonlyMap<string, readonly string[]>;
  kind: string;
}

function xmlRecords(xml: string): XmlRecord[] {
  const records: XmlRecord[] = [];
  /** Names of the open elements, the root and the record included. */
  const open: string[] = [];
  let fields = new Map<string, string[]>();
  let text = '';
  const parser = new Parser(
    {
      onopentagname(name) {
        open.push(name);
        text = '';
        if (open.length === 2) fields = new Map();
      },
      ontext(piece) {
        text += piece;
      },
      onclosetag(name) {
        const path = open.slice(2).join('/');
        open.pop();
        if (open.length === 1) records.push({ fields, kind: name });
        else if (/\S/.test(text)) {
          const texts = fields.get(path);
          if (texts) texts.push(text);
          else fields.set(path, [text]);
        }
        text = '';
      },
    },
    { decodeEntities: true, xmlMode: true },
  );
  parser.end(xml);
  return records;
}

/** Reads the XML index. A body that was cut between two records still parses, so its last tag is looked at first. */
async function readXml(have: SourceStamp | undefined, io: SourceIo) {
  const answer = await io.http.text({ url: XML_URL, have }, io);
  if (answer.state === 'unchanged') return answer;
  if (!answer.body.trimEnd().endsWith('</rfc-index>')) {
    throw broken(XML_URL, 'The XML index of the RFCs was cut off.');
  }
  return { state: 'read', records: xmlRecords(answer.body), stamp: answer.stamp } as const;
}

/** The number in `RFC2119`, however it is padded. */
function numberIn(docId: string): number {
  const number = /^RFC0*([1-9]\d*)$/.exec(docId.trim())?.[1];
  if (number === undefined) throw broken(XML_URL, `"${docId}" in the XML index is not an RFC.`);
  return Number(number);
}

function fromXml({ fields }: XmlRecord): IndexedRfc {
  const all = (path: string) => fields.get(path) ?? [];
  const one = (path: string) => {
    const text = all(path)[0];
    if (text === undefined) {
      throw broken(XML_URL, `${all('doc-id')[0] ?? 'A record'} in the XML index has no ${path}.`);
    }
    return oneLine(text);
  };
  const [day] = all('date/day');
  const printed = `${day === undefined ? '' : `${oneLine(day)} `}${one('date/month')} ${one('date/year')}`;
  const published = isoDate(printed);
  if (published === undefined) {
    throw broken(XML_URL, `${one('doc-id')} in the XML index has the date "${printed}".`);
  }
  const [group] = all('wg_acronym');
  return {
    abstract: all('abstract/p').join('\n'),
    authors: all('author/name'),
    group: group === undefined || /^non working group$/i.test(group.trim()) ? undefined : group,
    hasHtml: all('format/file-format').some((format) => format.trim() === 'HTML'),
    keywords: all('keywords/kw'),
    number: numberIn(one('doc-id')),
    obsoletedBy: all('obsoleted-by/doc-id').map(numberIn),
    published,
    status: one('current-status'),
    subseries: all('is-also/doc-id').map((id) => oneLine(id).replace(/(?<=\D)0+(?=\d)/, '')),
    title: one('title'),
    updatedBy: all('updated-by/doc-id').map(numberIn),
  };
}

/**
 * Loads `ietf-rfc`.
 *
 * When the JSON index can't be read, the XML one gives the same RFCs with dates to the month, and no group for an RFC that came from an area and not a working group. The stamp then holds the time alone, since its validators belong to another address.
 */
export async function loadRfcIndex(have: SourceStamp | undefined, io: SourceIo): Promise<ListLoad> {
  try {
    return await loadJson(have, io);
  } catch (error) {
    const isSourceFailure =
      error instanceof McpError && error.data?.reason === 'source_unavailable';
    if (!isSourceFailure || io.signal.aborted) throw error;
    logger.warning(
      `The JSON index of the RFCs could not be used, so the XML one is read: ${error.message}`,
      requestContextService.createRequestContext({ operation: 'loadRfcIndex' }),
    );
  }
  const answer = await readXml(undefined, io);
  if (answer.state === 'unchanged') return answer;
  const rfcs = answer.records.filter(({ kind }) => kind === 'rfc-entry').map(fromXml);
  return toLoad(rfcs, { readAt: answer.stamp.readAt }, XML_URL);
}

/** Loads `ietf-never-issued`: the numbers the RFC Editor says it gave to no document. One that is only waiting for its RFC isn't among them. */
export async function loadNeverIssued(
  have: SourceStamp | undefined,
  io: SourceIo,
): Promise<ListLoad> {
  const answer = await readXml(have, io);
  if (answer.state === 'unchanged') return answer;
  const neverIssued = answer.records
    .filter(({ kind }) => kind === 'rfc-not-issued-entry')
    .flatMap(({ fields }) => fields.get('doc-id') ?? [])
    .map((id) => rfcId(numberIn(id)));
  if (neverIssued.length < LEAST_NEVER_ISSUED) {
    throw broken(XML_URL, `Only ${neverIssued.length} RFC numbers were listed as never issued.`);
  }
  return { state: 'loaded', stamp: answer.stamp, entries: [], neverIssued };
}

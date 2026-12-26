/**
 * @fileoverview The source for the CommonMark specification: the list of its versions, and the text of one of them with the exact code of its examples.
 * @module src/services/sources/commonmark
 */

import { z } from '@cyanheads/mcp-ts-core';
import type {
  CatalogEntry,
  ParsedDocument,
  ParsedSection,
  SourceStamp,
} from '../../domain/model.js';
import {
  compareVersions,
  isAfterUpTo,
  isLaterVersion,
  isoDate,
} from '../../domain/reference/versions.js';
import { broken } from './shared/broken.js';
import { documentNotices } from './shared/document-notices.js';
import { type FetchedPage, fetchPage } from './shared/fetch-page.js';
import { type HtmlPage, readHtml } from './shared/html-reader.js';
import { type HtmlElement, walkHtml } from './shared/html-walk.js';
import { oneLine } from './shared/one-line.js';
import { commonmark } from './shared/profiles/commonmark.js';
import type {
  ListedEntry,
  ListLoad,
  ReadRequest,
  ReadResult,
  SourceAdapter,
  SourceIo,
  StatedChange,
} from './source-adapter.js';

const LIST_URL = 'https://spec.commonmark.org/';
const CHANGES_URL = `${LIST_URL}changelog.txt`;
const SERIES = 'COMMONMARK';

/** Versions are never taken back, so that fewer are a broken list: there were 27 in December 2026. */
const LEAST_VERSIONS = 20;

/** One line of the list. */
interface Release {
  /** `YYYY-MM-DD`. */
  published: string;
  /** `0.31.2`. */
  version: string;
}

/** Reads the list: `0.30 (2021-06-19) (view changes | test cases)` for each version, and "Latest version (0.31.2)" above them. */
function releasesIn(html: string): { latest: Release; releases: Release[] } {
  const releases: Release[] = [];
  let named: string | undefined;
  let line = '';
  const isWhole = walkHtml(html, {
    open({ tag }) {
      if (tag === 'li' || tag === 'p') line = '';
      return;
    },
    text(text) {
      line += text;
    },
    close({ tag }) {
      if (tag !== 'li' && tag !== 'p') return;
      const printed = oneLine(line);
      if (tag === 'p') {
        named ??= /^Latest version \((\d+(?:\.\d+)+)\)/.exec(printed)?.[1];
        return;
      }
      const [, version, date = ''] = /^(\d+(?:\.\d+)+) \(([\d-]+)\)/.exec(printed) ?? [];
      const published = isoDate(date);
      if (version === undefined || published === undefined) {
        throw broken(LIST_URL, `CommonMark's list has a line that can't be read: "${printed}".`);
      }
      releases.push({ version, published });
    },
  });
  const [latest] = releases.toSorted((a, b) => compareVersions(b.version, a.version) ?? 0);
  if (!isWhole || latest === undefined || releases.length < LEAST_VERSIONS) {
    throw broken(LIST_URL, `CommonMark's list came back with ${releases.length} versions.`);
  }
  if (latest.version !== named) {
    throw broken(LIST_URL, `CommonMark's list ends at ${latest.version} and names ${named}.`);
  }
  return { latest, releases };
}

const idOf = ({ version }: Release) => `${SERIES}-${version}`;

function toEntry(release: Release, latest: Release): ListedEntry {
  const { published, version } = release;
  const url = `${LIST_URL}${version}/`;
  const isLatest = version === latest.version;
  return {
    id: idOf(release),
    body: 'commonmark',
    title: `CommonMark Spec ${version}`,
    aliases: ['CommonMark'],
    series: SERIES,
    version,
    published,
    url,
    textUrl: url,
    indexable: isLatest,
    status: isLatest ? 'Latest version' : 'Version',
    ...(isLatest
      ? { seriesDefault: true }
      : { editionInForce: idOf(latest), newerInSeries: [idOf(latest)] }),
  };
}

async function loadVersions(have: SourceStamp | undefined, io: SourceIo): Promise<ListLoad> {
  const answer = await io.http.text({ url: LIST_URL, have }, io);
  if (answer.state === 'unchanged') return answer;
  const { latest, releases } = releasesIn(answer.body);
  return {
    state: 'loaded',
    stamp: answer.stamp,
    entries: releases.map((release) => toEntry(release, latest)),
  };
}

/** The examples of a version as its test file has them. */
const Examples = z.array(z.object({ example: z.number(), html: z.string(), markdown: z.string() }));

/** The Markdown and the HTML of each example by its number. */
type ExampleCode = ReadonlyMap<number, ReadonlyMap<string, string>>;

/** The list links a test file for this version and the one before it all the same. */
const LAST_WITHOUT_TEST_FILE = '0.12';

/** Undefined for a version without a test file. */
async function loadExamples(version: string, io: SourceIo): Promise<ExampleCode | undefined> {
  if (!isLaterVersion(version, LAST_WITHOUT_TEST_FILE)) return undefined;
  const url = `${LIST_URL}${version}/spec.json`;
  const { body } = await io.http.json({ url }, io);
  const parsed = Examples.safeParse(body);
  if (!parsed.success) {
    throw broken(url, `The examples of CommonMark ${version} can't be read.`, parsed.error);
  }
  return new Map(
    parsed.data.map(({ example, html, markdown }) => [
      example,
      new Map(Object.entries({ html, markdown })),
    ]),
  );
}

/** Code as a page shows it. */
interface PrintedCode {
  /** `markdown`, `html`, or `tree`. */
  language?: string;
  text: string;
}

/** `markdown` of the classes `language-markdown` and, up to 0.15, `markdown`. */
const languageOf = (element: HtmlElement) =>
  element.attributes.get('class')?.replace(/^language-/, '');

/**
 * Every piece of code on a page that isn't blank, in order, without its last line break.
 *
 * A page drops a blank line at the end of an example, and shows a tab as `→`. The specification says so under "About this document", and no example has that character for itself.
 */
function codeIn({ html, url }: HtmlPage, examples: ExampleCode | undefined): PrintedCode[] {
  const printed: PrintedCode[] = [];
  let example = 0;
  let open: PrintedCode | undefined;
  walkHtml(html, {
    open(element) {
      const { id = '', tag } = element;
      if (tag === 'div' && element.has('example')) example = Number(id.replace('example-', ''));
      if (tag === 'pre') open = { text: '' };
      const language = languageOf(element);
      if (open && language && /^(?:code|pre)$/.test(tag)) open.language = language;
      return;
    },
    text(text) {
      if (open) open.text += text;
    },
    close(element) {
      if (element.tag !== 'pre' || !open) return;
      const { language = '', text } = open;
      const isExample = element.closest((around) => around.has('example')) !== undefined;
      const exact = isExample && examples ? examples.get(example)?.get(language) : text;
      const shown = exact?.replaceAll('\t', '→');
      if (shown?.trimEnd() !== text.trimEnd()) {
        throw broken(url, `Example ${example} isn't the one in the specification's test file.`);
      }
      if (text.trim() !== '') printed.push({ ...open, text: shown.replace(/\n$/, '') });
      open = undefined;
    },
  });
  return printed;
}

/** Puts the exact code in place of what the reader made of it. The reader takes the spaces from the ends of lines and the blank lines from around code, and Markdown gives them a meaning: two spaces at the end of a line break it. */
function withCode(
  sections: readonly ParsedSection[],
  printed: Iterator<PrintedCode, undefined>,
): ParsedSection[] {
  return sections.map((section) => ({
    ...section,
    blocks: section.blocks.map((block) =>
      block.kind === 'code' ? { ...block, ...printed.next().value } : block,
    ),
  }));
}

/** Reads the page of a version, which must be that version and whole. */
function readVersion(
  page: FetchedPage,
  { id, version }: CatalogEntry,
): { sections: ParsedSection[]; statusText: string } {
  const { url } = page;
  const { complete, sections, title } = readHtml([page], commonmark);
  if (!complete) throw broken(url, `The page of ${id} was cut off.`);
  // "Version 0.31.2 (2024-01-28)" stands under the title.
  const front = sections.find(({ role }) => role === 'front');
  const statusText = front?.blocks.find(({ text }) => /^Version \d/.test(text))?.text ?? '';
  if (title !== 'CommonMark Spec' || statusText.split(' ')[1] !== version) {
    throw broken(url, `The page for ${id} is "${title}", "${statusText}".`);
  }
  return { sections, statusText };
}

async function read({ entry, have }: ReadRequest, io: SourceIo): Promise<ReadResult> {
  const { id, textUrl: url, version } = entry;
  if (url === undefined || version === undefined) {
    throw new Error(`${id} has no address or no version in the catalog.`);
  }
  const page = await fetchPage({ name: id, url, have }, io);
  if (page.state !== 'ok') return page;
  const { sections, statusText } = readVersion(page, entry);
  const code = codeIn(page, await loadExamples(version, io));
  return {
    state: 'read',
    document: {
      entryId: id,
      version,
      isLatest: true,
      partial: false,
      sections: withCode(sections, code.values()),
      stamp: page.stamp,
      statusText,
      ...documentNotices(sections),
    },
  };
}

/** From the change list, every version after the older one, up to the newer one, oldest first. The list goes back to 0.13, and it has versions that have no page, such as 0.31.1. */
async function statedChanges(
  older: ParsedDocument,
  newer: ParsedDocument,
  io: SourceIo,
): Promise<{ changes: StatedChange[] }> {
  const { body } = await io.http.text({ url: CHANGES_URL }, io);
  // Each version is a line of its own, `[0.31.2]`, with its changes below.
  const [, ...parts] = `\n${body}`.split(/\n\[(\d+(?:\.\d+)+)\][ \t]*(?=\n|$)/);
  if (parts.length === 0) throw broken(CHANGES_URL, "CommonMark's change list has no version.");
  const changes: StatedChange[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const [version = '', text = ''] = parts.slice(i, i + 2);
    if (!isAfterUpTo(version, older.version, newer.version)) continue;
    changes.push({ title: version, url: CHANGES_URL, text: text.trimEnd().replace(/^\s*\n/, '') });
  }
  return { changes: changes.toReversed() };
}

/** The versions of the CommonMark specification, each with one text that never changes. */
export const commonmarkAdapter: SourceAdapter = {
  parserVersion: 2,
  lists: [
    { id: 'commonmark', bodies: ['commonmark'], ids: /^COMMONMARK(?:-|$)/i, refreshHours: 24 },
  ],
  loadList: (_id, have, io) => loadVersions(have, io),
  read,
  statedChanges,
};

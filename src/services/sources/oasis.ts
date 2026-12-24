/**
 * @fileoverview The source for OASIS: the list of what it has approved, the stages of each document, and the text of one stage from its HTML page, or from its PDF when it has no page.
 * @module src/services/sources/oasis
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type {
  CatalogEntry,
  DocumentVersion,
  ParsedSection,
  SourceStamp,
} from '../../domain/model.js';
import { compareStages, readOasisFile, stageStatus } from '../../domain/reference/oasis-files.js';
import { canonicalUrl } from '../../domain/reference/urls.js';
import { nameKey } from '../../domain/text.js';
import { readTopics, topicLines } from './oasis/dita.js';
import { readOasisHtml } from './oasis/html.js';
import { loadOasisList } from './oasis/list.js';
import { isPdf, readOasisPdf } from './oasis/pdf.js';
import { isSamlPart, loadSamlErrata, readSaml } from './oasis/saml.js';
import { documentNotices } from './shared/document-notices.js';
import { type HtmlDocument, type HtmlPage, visibleText } from './shared/html-reader.js';
import { decodeHtml, type HtmlElement, walkHtml } from './shared/html-walk.js';
import type { ReadRequest, ReadResult, SourceAdapter, SourceIo } from './source-adapter.js';

const broken = (url: string, message: string) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url });

/** The stage at the address of a text, and the name of the only version of a text whose address has none. */
function stageAt(url: string): string {
  const { folderStage, merged, stage } = readOasisFile(pathOf(url));
  return merged ?? stage ?? folderStage ?? 'os';
}

const pathOf = (url: string) => new URL(url).pathname.replace(/\.\w+$/, '');

/** Where the text of another stage should be. */
type AddressOfStage = (stage: string) => string;

/** Where the stages of a document are kept side by side: `/mqtt/mqtt/v5.0/` of `/mqtt/mqtt/v5.0/os/mqtt-v5.0-os.html`. */
const STAGE_FOLDER = /^(.*\/)(os|cd\d\d|cos\d\d|cs\d\d|csprd\d\d|csd\d\d|ps\d\d|psd\d\d)\/(.*)$/;
/** A text with its corrections merged in is one folder further down: `/mqtt/mqtt/v3.1.1/errata01/os/mqtt-v3.1.1-errata01-os-complete.html`. */
const MERGED_FOLDER = /^(.*\/)(errata\d\d)\/os\/(complete\/)?(.*)$/;

/** The folder with the stages of a document, and where in it each should be. Undefined when its address doesn't follow the usual pattern. */
function stagesBeside(url: string): { addressOf: AddressOfStage; folder: string } | undefined {
  const [, above, errata, complete = '', merged] = MERGED_FOLDER.exec(url) ?? [];
  // The folder also has the list of the corrections, which is a document with stages of its own.
  if (above !== undefined && merged !== undefined && stageAt(url) === errata) {
    return {
      folder: above,
      addressOf: (stage) =>
        stage.startsWith('errata')
          ? `${above}${stage}/os/${complete}${merged.replaceAll(errata, stage)}`
          : `${above}${stage}/${merged.replaceAll(`-${errata}-os`, `-${stage}`).replace(/-complete(?=\.)/, '')}`,
    };
  }
  const [, folder, own, rest] = STAGE_FOLDER.exec(url) ?? [];
  if (folder === undefined || own === undefined || rest === undefined) return undefined;
  const named = new RegExp(`-${own}(?=[-./])`, 'g');
  return {
    folder,
    addressOf: (stage) => `${folder}${stage}/${rest.replaceAll(named, `-${stage}`)}`,
  };
}

/** The names in the listing of a folder. Those of folders end with a slash. Empty for a folder that isn't there. */
async function listFolder(url: string, io: SourceIo): Promise<string[]> {
  const answer = await io.http.text({ url, expect: [403, 404] }, io);
  if (answer.state === 'status') return [];
  const names: string[] = [];
  walkHtml(answer.body, {
    open({ attributes, tag }) {
      const href = tag === 'a' ? attributes.get('href') : undefined;
      if (href !== undefined && /^[^/?#]+\/?$/.test(href)) names.push(href);
      return;
    },
    close: () => undefined,
    text: () => undefined,
  });
  return names;
}

/** Looks up what the text of a stage is called, for files were renamed between stages: `ws-trust-1.4-spec-os.html` became `ws-trust-1.4-errata01-os-complete.html`. */
async function findStage(
  stage: string,
  { addressOf, id }: { addressOf: AddressOfStage; id: string },
  io: SourceIo,
): Promise<DocumentVersion | undefined> {
  const expected = addressOf(stage);
  const folder = expected.slice(0, expected.lastIndexOf('/') + 1);
  const texts = (await listFolder(folder, io)).flatMap((name) => {
    const text = folder + name;
    // Where the listed stage has no page, neither have the others.
    if (isPdf(expected) ? !isPdf(name) : !/\.html?$/i.test(name)) return [];
    // `errata01/kmip-spec-v1.4-errata01.html` has another id: it is the list of the corrections, and not a text that has them.
    const isOwn = [id, `${id}-SPEC`].includes(readOasisFile(pathOf(text)).id);
    return isOwn && stageAt(text) === stage ? [text] : [];
  });
  const url = texts.find((text) => text === expected) ?? texts[0];
  if (url === undefined) return undefined;
  const status = stageStatus(stage);
  return { version: stage, isLatest: false, url, textUrl: url, ...(status && { status }) };
}

/** The listed stage, and those that OASIS's server has beside it as a page. The list of approvals leaves out drafts and candidates. */
async function versions(entry: CatalogEntry, io: SourceIo): Promise<DocumentVersion[]> {
  const { currency, id, published, textUrl, url } = entry;
  const latest = stageAt(textUrl ?? url);
  const listed: DocumentVersion = {
    version: latest,
    isLatest: true,
    status: currency.status,
    url,
    ...(published !== undefined && { published }),
    ...(textUrl !== undefined && { textUrl }),
  };
  const beside = textUrl === undefined ? undefined : stagesBeside(textUrl);
  if (beside === undefined) return [listed];
  const { addressOf, folder } = beside;
  const stages = (await listFolder(folder, io))
    .map((name) => /^([a-z]+\d*)\/$/.exec(name)?.[1] ?? '')
    .filter((stage) => stage !== latest && stageStatus(stage) !== undefined);
  const found = await Promise.all(stages.map((stage) => findStage(stage, { addressOf, id }, io)));
  const others = found.filter((version) => version !== undefined);
  return [listed, ...others.toSorted((a, b) => compareStages(b.version, a.version))];
}

const OWN_ADDRESS =
  /docs\.oasis-open(?:-projects)?\.org(\/[^\s"<>()]{1,300}?)\.(?:html?|pdf|docx?|odt|md|xml|zip)\b/gi;

const textOf = (sections: readonly ParsedSection[]) =>
  sections
    .flatMap(({ blocks, heading }) => [heading, ...blocks.map(({ text }) => text)])
    .join('\n');

/** Fails unless the page is the document that was asked for, at its stage. The first address of the document on its title page is its own, under "This version". */
function checkPage(
  {
    pageTitle = '',
    sections,
    title = pageTitle,
  }: Pick<HtmlDocument, 'pageTitle' | 'sections' | 'title'>,
  entry: CatalogEntry,
  { stage, url }: { stage: string; url: string },
): void {
  const opening = textOf(sections.filter(({ role }) => role === 'front'));
  for (const [, path = ''] of opening.matchAll(OWN_ADDRESS)) {
    const printed = readOasisFile(path);
    if (printed.id.toLowerCase() !== entry.id.toLowerCase()) continue;
    const own = printed.merged ?? printed.stage ?? printed.folderStage;
    if (own === undefined || own === stage) return;
    throw broken(url, `The text for ${entry.id} at stage ${stage} holds stage ${own}.`);
  }
  // "Document Location: http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-x509-token-profile-1.0"
  const address = `${new URL(url).host}${pathOf(url)}`.toLowerCase();
  if (
    opening
      .toLowerCase()
      .split(/\s+/)
      .some((word) => word.endsWith(address))
  )
    return;
  // "This version: docs.oasis-open.org/soa-rm/v1.0/"
  const folder = url.slice(url.indexOf('//') + 2, url.lastIndexOf('/') + 1).toLowerCase();
  if (/\d\.\d/.test(folder) && opening.toLowerCase().includes(folder)) return;
  // "Document identifier: docbook-4.5-spec (.xml, .html, .pdf)"
  const file = pathOf(url).split('/').at(-1)?.toLowerCase() ?? '';
  if (/\d\.\d/.test(file) && opening.toLowerCase().split(/\s+/).includes(file)) return;
  const names = [entry.title, ...entry.aliases].map(nameKey);
  const printed = nameKey(visibleText(title));
  const isNamed = names.some((name) => printed.includes(name) || name.includes(printed));
  // The server answers for a folder with a list of its files.
  if (printed !== '' && isNamed && !/^index of \//i.test(title)) return;
  throw broken(url, `The text for ${entry.id} is not that document.`);
}

/** `OASIS Standard, 07 March 2019`, as the title page has it, on one line or on two. */
function statusLine(sections: readonly ParsedSection[], status: string): string {
  const lines = sections
    .filter(({ role }) => role === 'front')
    .flatMap(({ blocks, heading }) => [heading, ...blocks.map(({ text }) => text)]);
  const whole = lines.find((line) => line.startsWith(`${status}, `) && /\d{4}$/.test(line));
  if (whole !== undefined) return whole;
  const date = lines.slice(0, 12).find((line) => /^\d{1,2} \p{L}+ \d{4}$/u.test(line));
  return [status, date].filter(Boolean).join(', ');
}

/** Whether a page only leads to the pages of its document: most of it is contents, and no section has a number. */
function isIndex(sections: readonly ParsedSection[]): boolean {
  const count = (some: readonly ParsedSection[]) =>
    some.reduce((total, { blocks }) => total + blocks.length, 0);
  const contents = sections.filter(({ role }) => role === 'toc');
  return (
    sections.every(({ number }) => number === undefined) && count(contents) * 2 > count(sections)
  );
}

/** A sheet, such as the data dictionary of EML 5.0: 240,000 cells and no heading. */
const EXCEL = /<meta\b[^<>]*\bcontent="?microsoft excel\b/i;

/** A line of a table of contents that names a section by its number: "4.3.1 Overview". */
const NUMBERED_LINE =
  /^(?:(?:appendix|annex)\s+)?((?:\d{1,3}|[A-Z]\.\d{1,3})(?:\.\d{1,3})*)[.:]?\s+\S/i;

/** Fails when the outline lacks more than a quarter of the numbered sections that the page's own contents name. Then its headings are in markup that this reader takes for text, and a section would be said not to exist. Fewer can be the publisher's: it misprints a number here and there, and CAP 1.2 has 8 of 47 as rows of a table. */
function checkOutline(
  sections: readonly ParsedSection[],
  { id }: CatalogEntry,
  { html, url }: { html?: string; url: string },
): void {
  const lines = sections
    .filter(({ heading, role }) => role === 'toc' && !/\b(?:figures|tables)\b/i.test(heading))
    .flatMap(({ blocks }) => blocks)
    .map(({ marker = '', text }) => `${marker} ${text}`.trim());
  const numbers = new Set(sections.map(({ number }) => number));
  const compare = (some: readonly string[]) => {
    const printed = some.flatMap((line) => NUMBERED_LINE.exec(line)?.[1] ?? []);
    const missing = printed.filter((number) => !numbers.has(number)).length;
    return { isWhole: missing * 4 <= printed.length, missing, printed: printed.length };
  };
  if (compare(lines).isWhole) return;
  const elsewhere = html === undefined ? undefined : linksElsewhere({ html, url });
  const { isWhole, missing, printed } = compare(
    lines.filter((line) => !elsewhere?.has(nameKey(line))),
  );
  if (isWhole) return;
  throw broken(
    url,
    `The text of ${id} lists ${printed} numbered sections, and ${missing} of them were not found below that list.`,
  );
}

/** The words of the links to places in other files. The contents of OpenDocument 1.2 go on with those of its three parts, each a document of its own. */
function linksElsewhere({ html, url }: HtmlPage): Set<string> {
  const words = new Set<string>();
  const own = url.slice(url.lastIndexOf('/') + 1);
  let link: { element: HtmlElement; text: string } | undefined;
  walkHtml(html, {
    open(element) {
      const href = element.tag === 'a' ? element.attributes.get('href') : undefined;
      if (href && !href.startsWith('#') && !href.startsWith(`${own}#`))
        link = { element, text: '' };
      return;
    },
    close(element) {
      if (link?.element !== element) return;
      words.add(nameKey(link.text));
      link = undefined;
    },
    text(text) {
      if (link) link.text += text;
    },
  });
  return words;
}

/** Reads a document from its PDF. */
async function readFile(
  {
    entry,
    have,
    isLatest,
    url,
  }: { entry: CatalogEntry; have: SourceStamp | undefined; isLatest: boolean; url: string },
  io: SourceIo,
): Promise<ReadResult> {
  const file = await readOasisPdf({ have, url }, io);
  if (file.state !== 'text') {
    const isMissing = file.state === 'unreadable' && file.why === 'broken_link';
    return isMissing && !isLatest ? { state: 'no_such_version' } : file;
  }
  if (canonicalUrl(file.url) !== canonicalUrl(url)) {
    throw broken(url, `The address of ${entry.id} leads to ${file.url}.`);
  }
  const { sections, stamp } = file;
  const stage = stageAt(url);
  checkPage(file, entry, { stage, url });
  checkOutline(sections, entry, { url });
  const status = isLatest ? entry.currency.status : (stageStatus(stage) ?? stage);
  return {
    state: 'read',
    document: {
      entryId: entry.id,
      version: stage,
      isLatest,
      partial: false,
      sections,
      stamp,
      statusText: statusLine(sections, status),
      ...documentNotices(sections),
    },
  };
}

async function read(
  { addresses = [], entry, have, version }: ReadRequest,
  io: SourceIo,
): Promise<ReadResult> {
  const { textUrl } = entry;
  const url =
    version === undefined || version.isLatest
      ? textUrl
      : (version.textUrl ?? (textUrl && stagesBeside(textUrl)?.addressOf(version.version)));
  if (url === undefined) {
    return textUrl === undefined
      ? { state: 'unreadable', why: 'no_text' }
      : { state: 'no_such_version' };
  }
  const isLatest = url === textUrl;
  if (isSamlPart(entry)) return readSaml({ entry, have }, { url, version: stageAt(url) }, io);
  if (isPdf(url)) return readFile({ entry, have, isLatest, url }, io);
  const answer = await io.http.bytes({ url, have, expect: [404] }, io);
  if (answer.state === 'unchanged') return { state: 'unchanged' };
  if (answer.state === 'status') {
    return isLatest ? { state: 'unreadable', why: 'broken_link' } : { state: 'no_such_version' };
  }
  if (canonicalUrl(answer.url) !== canonicalUrl(url)) {
    throw broken(url, `The address of ${entry.id} leads to ${answer.url}.`);
  }
  if (answer.contentType !== undefined && !/\bx?html\b/i.test(answer.contentType)) {
    return { state: 'unreadable', why: 'no_text' };
  }
  const page = { html: decodeHtml(answer.body, answer.contentType), url };
  if (EXCEL.test(page.html.slice(0, 1000))) return { state: 'unreadable', why: 'no_text' };
  const document = readOasisHtml(page);
  const stage = stageAt(url);
  if (!document.complete) throw broken(url, `The page of ${entry.id} was cut off.`);
  checkPage(document, entry, { stage, url });
  const lines = topicLines(page);
  if (lines.length === 0) {
    if (isIndex(document.sections)) return { state: 'unreadable', why: 'no_text' };
    checkOutline(document.sections, entry, page);
  }
  const { partial, sections } =
    lines.length > 0
      ? await readTopics({ first: page, lines }, addresses, io)
      : { partial: false, sections: document.sections };
  const status = isLatest ? entry.currency.status : (stageStatus(stage) ?? stage);
  return {
    state: 'read',
    document: {
      entryId: entry.id,
      version: stage,
      isLatest,
      partial,
      sections,
      stamp: answer.stamp,
      statusText: statusLine(sections, status),
      ...documentNotices(sections),
    },
  };
}

/** OASIS's specifications. A document's versions are its stages: `cs01`, `os`, and `errata01` for a standard with its corrections merged in. */
export const oasisAdapter: SourceAdapter = {
  parserVersion: 1,
  lists: [
    { id: 'oasis', bodies: ['oasis'], refreshHours: 168 },
    {
      id: 'oasis-errata',
      bodies: ['oasis'],
      gives: ['errata'],
      // OASIS keeps no list of errata for its other standards.
      ids: /^SAML/i,
      needs: ['oasis'],
      refreshHours: 168,
    },
  ],
  loadList(id, have, io) {
    switch (id) {
      case 'oasis':
        return loadOasisList(io);
      case 'oasis-errata':
        return loadSamlErrata(have, io);
      default:
        return Promise.reject(new Error(`The OASIS source has no list "${id}".`));
    }
  },
  versions,
  read,
};

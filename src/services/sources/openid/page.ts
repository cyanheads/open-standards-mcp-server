/**
 * @fileoverview Reads one page of an OpenID specification: its text, its title and date, and the name of the version it holds.
 * @module src/services/sources/openid/page
 */

import type { ParsedSection } from '../../../domain/model.js';
import { readUrl } from '../../../domain/reference/urls.js';
import { isoDate } from '../../../domain/reference/versions.js';
import { nameKey } from '../../../domain/text.js';
import { broken } from '../shared/broken.js';
import { readHtml, visibleText } from '../shared/html-reader.js';
import { walkHtml } from '../shared/html-walk.js';
import { xml2rfcProfile } from '../shared/profiles/xml2rfc-legacy.js';
import { FINAL, OBSOLETE, WITH_ERRATA } from './list.js';

export interface SpecificationPage {
  /** `YYYY-MM-DD` or `YYYY-MM`. Two drafts print no date. */
  published?: string;
  sections: ParsedSection[];
  /** As printed: `OpenID Connect Core 1.0 incorporating errata set 2`. */
  title: string;
  /** Its title with what stands before it in the page's `<title>`, such as `Final:` or `Draft-02:`. */
  windowTitle: string;
}

/** Where a page leads that says only that its specification has another name now. */
function newNameIn(html: string): string | undefined {
  let id: string | undefined;
  walkHtml(html, {
    open({ attributes, tag }) {
      if (tag !== 'meta' || attributes.get('http-equiv')?.toLowerCase() !== 'refresh') return;
      const address = /\burl=\s*(\S+)/i.exec(attributes.get('content') ?? '')?.[1];
      const target = address === undefined ? undefined : readUrl(address)?.target;
      if (target?.kind === 'id' && target.body === 'openid') id ??= target.id;
      return;
    },
    close: () => undefined,
    text: () => undefined,
  });
  return id;
}

/** The date on the title page: the line `Published:` in newer specifications, and the only line that is a date in older ones. */
function dateOf(sections: readonly ParsedSection[]): string | undefined {
  const lines = sections
    .filter(({ role }) => role === 'front')
    .flatMap(({ blocks }) => blocks.map(({ text }) => text.replace(/^Published:\n/, '')));
  for (const line of lines) {
    const date = isoDate(line);
    if (date !== undefined) return date;
  }
  return undefined;
}

/**
 * Reads a page. One that only names the specification's new id has that as `newId`.
 *
 * @throws McpError `source_unavailable` for a page that is cut off, or that isn't a specification: OpenID's error page is one of its website's.
 */
export function readSpecificationPage(
  html: string,
  url: string,
): SpecificationPage | { newId: string } {
  const profile = xml2rfcProfile(html);
  if (profile === undefined) {
    const newId = newNameIn(html);
    if (newId !== undefined) return { newId };
    throw broken(url, `The page at ${url} is not a specification.`);
  }
  const { complete, pageTitle = '', sections, title } = readHtml([{ html, url }], profile);
  if (!complete) throw broken(url, `The page at ${url} was cut off.`);
  const published = dateOf(sections);
  const windowTitle = visibleText(pageTitle).trim();
  return {
    sections,
    title: title ?? windowTitle.replace(/^(?:Final|Draft(?:-\d+)?): /, ''),
    windowTitle,
    ...(published !== undefined && { published }),
  };
}

/**
 * The name of the version a page holds, by what the page says of itself first: the list calls the Back-Channel Logout page its second errata set, and the page is the first.
 *
 * @param suffix What the end of its file name says. Without one the page can be any version.
 * @param status The status the list gives it.
 */
export function versionOf(
  { published, windowTitle }: SpecificationPage,
  suffix: string | undefined,
  status: string,
): string {
  const numbered = (name: RegExp) => name.exec(windowTitle)?.[1];
  const errata = numbered(/\berrata set (\d+)/i);
  if (errata !== undefined) return `errata${errata}`;
  if (suffix !== undefined && !/^\d/.test(suffix)) return suffix;
  const approved = numbered(/\bimplementer['’]?s draft (\d+)\b/i);
  if (approved !== undefined) return `id${approved}`;
  if (status === FINAL || windowTitle.startsWith('Final: ')) return 'final';
  const draft = numbered(/\bdraft[ -](\d{1,2})\b/i)?.padStart(2, '0');
  return draft ?? suffix ?? published ?? 'undated';
}

/** The status of a version. `listed` is the one its page has on the list, which can still call a finished text a draft. */
export function statusOf(version: string, listed: string): string {
  if (listed === OBSOLETE) return listed;
  if (version.startsWith('errata')) return WITH_ERRATA;
  return version === 'final' ? FINAL : listed;
}

/** Words that many of the specifications have in their names. */
const COMMON_WORDS: ReadonlySet<string> = new Set(
  'and api connect fapi fastfed final for heart igov in oauth oauth2 of openid profile the to with'.split(
    ' ',
  ),
);

const tellingWords = (name: string) =>
  nameKey(name)
    .split(' ')
    .filter((word) => /^\p{L}/u.test(word) && !COMMON_WORDS.has(word));

/** Whether a page can be the specification with this id and title. The list words some titles in another way than the page, so one telling word in common is enough. */
export function isAbout(page: SpecificationPage, { id, title }: { id: string; title: string }) {
  const printed = new Set(tellingWords(page.windowTitle));
  return [...tellingWords(id.replaceAll('-', ' ')), ...tellingWords(title)].some((word) =>
    printed.has(word),
  );
}

/**
 * @fileoverview Reads DITA 1.1, 1.2, and 1.3, which OASIS keeps as a page for each topic, up to 982 of them, behind one with the title and the contents.
 * @module src/services/sources/oasis/dita
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type { Locator, ParsedSection } from '../../../domain/model.js';
import { decodeEscapes } from '../../../domain/reference/urls.js';
import { nameKey } from '../../../domain/text.js';
import { type ContentsLink, readPageSet } from '../shared/html-pages.js';
import type { HtmlPage } from '../shared/html-reader.js';
import { type HtmlElement, walkHtml } from '../shared/html-walk.js';
import { dita } from '../shared/profiles/dita.js';
import type { SourceIo } from '../source-adapter.js';

/** One line of the contents. Its `fragment` is empty in DITA 1.1, which links a page and no place on it. */
export type TopicLine = ContentsLink & { number: string };

/** Pages that a caller can wait for, at four a second. The background fill reads all of them at two a second, which takes up to nine minutes. */
const MOST_FOR_A_CALL = 24;

/** What stands before the link in a line of the contents: `2.1.1`, `B.2`, or "Appendix B" in DITA 1.2. */
const PRINTED_NUMBER = /^\s*(?:appendix\s+)?((?:[A-Z]|\d{1,3})(?:\.\d{1,3})*)\s*$/i;

/** The topics of a document, in order: the lines "2.1.1 Terminology" of its contents. None for a page that isn't one of DITA's. */
export function topicLines({ html, url }: HtmlPage): TopicLine[] {
  const lines: TopicLine[] = [];
  if (!html.includes('class="titlepageinfodescription"')) return lines;
  const folder = url.slice(0, url.lastIndexOf('/') + 1);
  let line: { before: string; element: HtmlElement; href?: string; text: string } | undefined;
  walkHtml(html, {
    open(element) {
      if (element.tag === 'p' && element.has('titlepageinfodescription')) {
        line = { before: '', element, text: '' };
      } else if (line && element.tag === 'a') line.href ??= element.attributes.get('href') ?? '';
      return;
    },
    close(element) {
      if (line?.element !== element) return;
      const { before, href = '', text } = line;
      line = undefined;
      // The links to other forms of the document have no number.
      const number = PRINTED_NUMBER.exec(before)?.[1];
      if (number === undefined || !URL.canParse(href, url)) return;
      const address = new URL(href, url);
      const fragment = decodeEscapes(address.hash.slice(1));
      address.hash = '';
      if (!address.href.startsWith(folder) || address.href === url) return;
      lines.push({ fragment, number, page: address.href, text: text.replace(/\s+/g, ' ').trim() });
    },
    text(text) {
      if (line === undefined) return;
      if (line.href === undefined) line.before += text;
      else line.text += text;
    },
  });
  return lines;
}

/** `2` of `2.0`, as DITA 1.1 numbers its chapters. */
const plainNumber = (number: string) => number.replace(/\.0$/, '');
const outerNumber = (number: string) => /^(.+)\.\d+$/.exec(plainNumber(number))?.[1];

/** `langref/term.html` is the page of the topic `term`, except for a few in DITA 1.1, whose contents name no topic. */
const topicId = ({ fragment, page }: ContentsLink) =>
  fragment || page.slice(page.lastIndexOf('/') + 1).replace(/\.html?$/, '');

/** Tells whether an address is a topic's, or that of a part of it: `term__attributes`. */
function matcher({ kind, value }: Locator): (line: TopicLine) => boolean {
  const key = nameKey(value);
  const [topic = ''] = value.split('__', 1);
  switch (kind) {
    case 'number':
      return ({ number }) => plainNumber(number) === plainNumber(value);
    case 'anchor':
      return (line) => [value, topic].includes(topicId(line));
    case 'text':
      return ({ text }) => nameKey(text) === key;
    default:
      return () => false;
  }
}

/** The topics at some addresses. The ones below them come along when a caller can wait for all, and so does the page that says how the requirement keywords are to be read. */
function topicsAt(addresses: readonly Locator[], lines: readonly TopicLine[]): Set<TopicLine> {
  const wanted = new Set(addresses.flatMap((address) => lines.filter(matcher(address))));
  if (wanted.size === 0) return wanted;
  const above = [...wanted].map(({ number }) => `${plainNumber(number)}.`);
  const below = lines.filter(({ number }) => above.some((outer) => number.startsWith(outer)));
  const all = new Set([...wanted, ...below]);
  const chosen = all.size < MOST_FOR_A_CALL ? all : wanted;
  const convention = lines.find(({ text }) => /^terminology$/i.test(text));
  if (convention) chosen.add(convention);
  return chosen;
}

/** Red marks around the text that an erratum of DITA 1.3 changed. They stand inside of words, sentences, and headings, and the contents print the headings without them. */
const CHANGE_MARK = /[►◄]/g;

/** The last lines of a page in DITA 1.1 and 1.2, which nothing in the markup sets apart. */
const FOOT = /^Return to main page\.$|^OASIS DITA Version 1\.\d\b[^\n]*\n?Copyright ©[^\n]*$/;

const pageOf = ({ url }: ParsedSection) => url.split('#', 1)[0] ?? '';

/**
 * Puts each topic under the one its number names.
 *
 * DITA 1.1 prints the numbers in its contents only, and none of the three marks the letter of an appendix as one.
 */
function placed(sections: readonly ParsedSection[], lines: readonly TopicLine[]): ParsedSection[] {
  const unread = new Map(lines.map((line) => [line.page, line]));
  const byNumber = new Map<string, ParsedSection>();
  /** By the id that the section had before. */
  const moved = new Map<string, ParsedSection>();
  return sections.map((section) => {
    const { blocks, heading, id, informative, role } = section;
    const page = pageOf(section);
    const line = unread.get(page);
    // The first section of a page is its topic.
    unread.delete(page);
    const around = line
      ? byNumber.get(outerNumber(line.number) ?? '')
      : moved.get(section.parent ?? '');
    const { parent: _, ...own } = section;
    // The page with the contents has a title page and no topic.
    const subject = around?.role ?? (line ? 'body' : 'front');
    // From the second chapter on a topic has the name of what it describes, such as the element "copyright" or "Table of contents".
    const isAboutDita = line !== undefined && /^(?!1\b)\d/.test(line.number);
    const now: ParsedSection = {
      ...own,
      blocks: blocks.filter(({ text }) => !FOOT.test(text)),
      informative: informative || around?.informative === true,
      level: line ? plainNumber(line.number).split('.').length : (around?.level ?? 0) + 1,
      role: role === 'body' || isAboutDita ? subject : role,
      ...(around && { parent: around.id }),
      ...(line && {
        heading: heading.startsWith(`${line.number} `)
          ? heading.slice(line.number.length + 1)
          : heading,
        id: line.number,
        number: line.number,
      }),
    };
    moved.set(id, now);
    if (line) byNumber.set(plainNumber(line.number), now);
    return now;
  });
}

/**
 * Reads the topics of a document: all of them, or those at `addresses` when they are more than a caller can wait for. The page with the contents is always read, and without an address that can be placed it is all a caller gets.
 *
 * @throws McpError with `data.reason: 'source_unavailable'` when a page fails, isn't whole, or isn't one of this document.
 */
export async function readTopics(
  { first, lines }: { first: HtmlPage; lines: readonly TopicLine[] },
  addresses: readonly Locator[],
  io: SourceIo,
): Promise<{ partial: boolean; sections: ParsedSection[] }> {
  const isWhole = io.priority === 'fill' || lines.length <= MOST_FOR_A_CALL;
  const chosen = isWhole ? undefined : topicsAt(addresses, lines);
  const contents = chosen ? lines.filter((line) => chosen.has(line)) : lines;
  const file = first.url.slice(first.url.lastIndexOf('/') + 1);
  const { sections } = await readPageSet(
    {
      first,
      contents,
      profile: dita,
      rewrite: (html) => html.replace(CHANGE_MARK, ''),
      pageOfIds: () => Promise.resolve(new Map()),
      check({ html, url }, { complete }) {
        // Every page links back: "Return to main page."
        if (complete && html.includes(`${file}#`)) return;
        const message = complete
          ? `The page is not one of the document at ${first.url}.`
          : 'The page was cut off.';
        throw serviceUnavailable(message, { reason: 'source_unavailable', url });
      },
    },
    [],
    io,
  );
  return { partial: chosen !== undefined, sections: placed(sections, lines) };
}

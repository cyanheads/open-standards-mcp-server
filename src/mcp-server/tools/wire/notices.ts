/**
 * @fileoverview The sentences that warn a caller: the list a handler collects them in, those about a document, and how the notice is shown in `content[]`.
 * @module src/mcp-server/tools/wire/notices
 */

import { type Context, z } from '@cyanheads/mcp-ts-core';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import { BODIES } from '../../../domain/bodies.js';
import type {
  Block,
  BodyId,
  CatalogEntry,
  DocumentRef,
  ParsedDocument,
} from '../../../domain/model.js';
import type { ListStatus } from '../../../services/catalog/catalog-service.js';
import { quotaEndsAt } from '../../../services/http/host-client.js';
import {
  accessTo,
  isOlderVersion,
  type ShownDocument,
  shownVersion,
  type UnreadableReason,
} from './document-card.js';

/** The `enrichment` of every tool. */
export const noticeEnrichment = {
  notice: z
    .string()
    .optional()
    .describe(
      'What to know before relying on this result, one sentence or two on each line. Absent when there is nothing.',
    ),
};

/** The `enrichmentTrailer` of every tool. The notice is raw text, with titles and words of the caller in it, so it is escaped here and nowhere before. */
export const noticeTrailer = {
  notice: {
    render(notice = ''): string {
      const lines = escapeMarkdownInline(notice).split('\n');
      return `${lines.map((line) => `> ${line}`).join('\n')}\n\n`;
    },
  },
};

/** The notices of one call, each said once, in the order they were added. */
export class Notices {
  readonly #sentences = new Set<string>();

  /** Takes sentences as raw text, without Markdown. `undefined` adds nothing. */
  add(...sentences: readonly (string | undefined)[]): void {
    for (const sentence of sentences) if (sentence !== undefined) this.#sentences.add(sentence);
  }

  /** Puts them all in the result. Call it once, at the end: a later notice would take the place of an earlier one. */
  send(ctx: { enrich: Pick<Context['enrich'], 'notice'> }): void {
    if (this.#sentences.size > 0) ctx.enrich.notice([...this.#sentences].join('\n'));
  }
}

/** When a call can succeed that something unread has spoiled. Without an error, the read is still going on. */
export function whenToCallAgain(error?: unknown): string {
  const at = quotaEndsAt(error);
  return at === undefined
    ? 'Call again in a minute.'
    : `The site takes no more requests until ${at}. Call again then.`;
}

type UnreadList = { body: BodyId; deferred?: true; error?: unknown; list?: string };

/** An unfinished read has no failure to report. */
export function listReadState({ body, error, list }: UnreadList): string {
  const name =
    list === 'opentelemetry-semconv'
      ? 'OpenTelemetry Semantic Conventions'
      : list === 'oasis-committee'
        ? 'OASIS committee publications'
        : BODIES[body].name;
  return `The ${name} list ${error === undefined ? 'is still being read' : 'could not be read'}`;
}

/** Disclosure for a deferred supplemental list that has not finished loading yet. */
export function deferredListNotice(list: UnreadList): string {
  const what =
    list.list === 'oasis-committee' ? 'newer OASIS committee editions' : 'its supplemental entries';
  return `${listReadState(list)}, so ${what} are not covered yet.`;
}

/** For the lists that could hold another document of the name a call gave, or deferred supplemental editions not yet covered. */
export const unreadListNotices = (unread: readonly UnreadList[]): string[] =>
  unread.map((list) =>
    list.deferred
      ? deferredListNotice(list)
      : `${listReadState(list)}. It may hold another document with this name.`,
  );

/** For a stored text whose publisher was to be asked whether it has changed, and didn't answer. */
export const uncheckedText = ({
  document: { stamp },
  entry: { body, id },
}: {
  document: Pick<ParsedDocument, 'stamp'>;
  entry: Pick<CatalogEntry, 'body' | 'id'>;
}): string =>
  `${id} could not be checked with ${BODIES[body].name} just now. This is its text as read on ${stamp.readAt.slice(0, 10)}.`;

const listed = new Intl.ListFormat('en');

/** A document as a caller can cite it: an older version by its id and version, `WCAG22@2023-10-05`. */
function nameOf(shown: ShownDocument): string {
  const { id } = shown.entry;
  const version = isOlderVersion(shown) ? shownVersion(shown) : undefined;
  return version === undefined ? id : `${id}@${version}`;
}

/** The documents that refs lead to. The latest version of `shown` itself is its plain id, with the version beside it. */
const namesOf = (refs: readonly DocumentRef[], { entry }: ShownDocument) =>
  listed.format(
    refs.map(({ document, title, version }) =>
      document === entry.id && version !== undefined
        ? `${document} (version ${version})`
        : (document ?? title),
    ),
  );

/** `page 3`, or `pages 3, 5 to 9, and 12`. */
function pagesOf(blocks: readonly Pick<Block, 'page'>[]): string {
  const pages = new Set(blocks.flatMap(({ page }) => page ?? []));
  const runs: { first: number; last: number }[] = [];
  for (const page of [...pages].sort((a, b) => a - b)) {
    const run = runs.at(-1);
    if (run?.last === page - 1) run.last = page;
    else runs.push({ first: page, last: page });
  }
  const names = runs.map(({ first, last }) => (last > first ? `${first} to ${last}` : `${first}`));
  return `${pages.size === 1 ? 'page' : 'pages'} ${listed.format(names)}`;
}

/** U+FFFD, and characters whose meaning is a font's own. */
const UNREAD_CHARACTER = new RegExp(`[${String.fromCodePoint(0xfffd)}\\p{Co}]`, 'u');
/** A text that writes about U+FFFD prints it on purpose, as the URL Standard does. */
const NAMES_THE_CHARACTER = /U\+FFFD|replacement character/i;

const REASONS: ReadonlyMap<string | undefined, string> = new Map<UnreadableReason, string>([
  ['no_text', 'the publisher offers none in a form it reads'],
  ['too_large', 'the file is larger than this server takes'],
  ['too_long', 'it has more pages than this server takes'],
  ['broken_link', "the publisher's link is broken"],
]);

/** A sentence about one document, or undefined when it doesn't apply. */
type Rule = (shown: ShownDocument, lists: readonly ListStatus[]) => string | undefined;

const isDraftRef = ({ isDraft }: DocumentRef) => isDraft === true;

/** What a row or a card doesn't already show in a field of its own. */
const standingRules: readonly Rule[] = [
  (shown) => {
    const { supersededBy } = shown.currency;
    if (supersededBy.length === 0) return;
    return `${nameOf(shown)} was replaced by ${namesOf(supersededBy, shown)}.`;
  },
  (shown) => {
    const { newerInSeries, supersededBy } = shown.currency;
    const inForce = newerInSeries.filter(({ inForce }) => inForce);
    if (inForce.length === 0 || supersededBy.length > 0) return;
    return `${nameOf(shown)} is not the edition in force. ${namesOf(inForce, shown)} is.`;
  },
  (shown) => {
    const { isCurrent, newerInSeries, status, supersededBy } = shown.currency;
    if (isCurrent !== false || supersededBy.length > 0) return;
    if (newerInSeries.some(({ inForce }) => inForce)) return;
    const later = laterThan(shown);
    return `${nameOf(shown)} is ${status}. ${later ?? 'The publisher names no replacement.'}`;
  },
  (shown) => {
    const { updatedBy } = shown.currency;
    if (updatedBy.length === 0) return;
    const [change, their, them] =
      updatedBy.length === 1 ? ['changes', 'Its', 'it'] : ['change', 'Their', 'them'];
    const name = nameOf(shown);
    const updaters = listed.format(
      updatedBy.map(({ document, isCurrent, title }) => {
        const label = document ?? title;
        return isCurrent === false ? `${label} (no longer current)` : label;
      }),
    );
    return `${updaters} ${change} ${name}. ${their} changes are not in this text. Read ${them} too before relying on ${name}.`;
  },
  (shown) => {
    const { isCurrent, isDraft, newerInSeries } = shown.currency;
    if (isCurrent === false || newerInSeries.length === 0) return;
    const name = nameOf(shown);
    if (isCurrent && !newerInSeries.every(isDraftRef)) {
      return `The publisher has not replaced ${name}. ${laterThan(shown)}`;
    }
    return isCurrent && isDraft === false
      ? `${name} is the latest published version. ${laterThan(shown)}`
      : laterThan(shown, ` of ${name}`);
  },
];

/** Names the later published versions, or else the later drafts. `of` says of what, where the sentence before doesn't. */
function laterThan(shown: ShownDocument, of = ''): string | undefined {
  const { newerInSeries } = shown.currency;
  const published = newerInSeries.filter((ref) => !isDraftRef(ref));
  const refs = published.length > 0 ? published : newerInSeries;
  if (refs.length === 0) return;
  const [one, several] =
    published.length > 0
      ? ['A later version', 'Later versions']
      : ['A newer draft', 'Newer drafts'];
  return `${refs.length === 1 ? `${one}${of} exists` : `${several}${of} exist`}: ${namesOf(refs, shown)}.`;
}

/** What no row shows. */
const textRules: readonly Rule[] = [
  ({ blocks = [], entry }) => {
    const paged = blocks.filter(({ page }) => page !== undefined);
    if (paged.length === 0) return;
    return `The text of ${entry.id} was extracted from a PDF. Check ${pagesOf(paged)} of the file before quoting a table, a formula, or a line break.`;
  },
  ({ blocks = [], entry }) => {
    const unread = blocks.filter(
      ({ text }) => UNREAD_CHARACTER.test(text) && !NAMES_THE_CHARACTER.test(text),
    );
    if (unread.length === 0) return;
    const where = unread.every(({ page }) => page !== undefined)
      ? `on ${pagesOf(unread)} of ${entry.id}`
      : `in the text of ${entry.id}`;
    return `Some characters ${where} could not be read. Open the link to see them.`;
  },
  ({ entry }) =>
    entry.publisherNote === undefined
      ? undefined
      : `The publisher prints a note about ${entry.id}. Read publisher_note before relying on it.`,
  ({ currency, entry, isChecked }) => {
    if (!BODIES[entry.body].standingOnPageOnly) return;
    if (entry.detailReadAt !== undefined || currency.supersededBy.length > 0) return;
    return isChecked === false
      ? `The publisher's page for ${entry.id} could not be read, so a replacement named there would not show. Call again in a minute.`
      : `The publisher's page for ${entry.id} was not read, so a replacement named there would not show. standards_get_documents with this reference alone reads it.`;
  },
  (shown) => {
    const { entry, stored, why } = shown;
    if (accessTo(shown) !== 'link_only') return;
    const cause = why ?? stored?.error;
    if (entry.body === 'opentelemetry' && isOlderVersion(shown) && cause === 'broken_link') {
      return `The file for ${nameOf(shown)} was not found at this path. Check the release for an earlier path or omit the version to read the latest text.`;
    }
    const reason = REASONS.get(cause) ?? REASONS.get('no_text');
    const next = cause === 'broken_link' ? 'Its url may still lead to it.' : 'Open the link.';
    return `${entry.id} has no text this server can read: ${reason}. ${next}`;
  },
  ({ document, entry, stored }) => {
    const cause = (document ?? stored)?.lacksChapters;
    if (cause === undefined) return;
    const next =
      cause === 'broken_link' ? 'Its url may still lead to them.' : 'Open the link for them.';
    return `This server has only the controls of ${entry.id}, not its chapters and appendices: ${REASONS.get(cause)}. ${next}`;
  },
  ({ entry }, lists) => lateList(entry, lists),
];

/** `checkedAt` is the time of the entry's own list, which tells it from the publisher's others. */
function lateList(
  { body, currency: { checkedAt } }: Pick<CatalogEntry, 'body' | 'currency'>,
  lists: readonly ListStatus[],
): string | undefined {
  const isLate = lists.some(
    (list) => list.isLate && list.readAt === checkedAt && list.bodies.includes(body),
  );
  if (!isLate) return;
  return `The ${BODIES[body].name} list was last read on ${checkedAt.slice(0, 10)}. What it says of whether a document is current may be out of date.`;
}

/** The last of `documentNotices()` alone, for a result that shows entries and no cards. */
export const lateListNotices = (
  entries: readonly Pick<CatalogEntry, 'body' | 'currency'>[],
  lists: readonly ListStatus[],
): string[] => [...new Set(entries.flatMap((entry) => lateList(entry, lists) ?? []))];

/** A status that isn't in the server's table settles nothing, unless something else does. */
const unknownStatus: Rule = (shown) => {
  const { isCurrent, isDraft, status } = shown.currency;
  const open = [
    ...(isCurrent === undefined ? ['current'] : []),
    ...(isDraft === undefined ? ['a draft'] : []),
  ];
  if (open.length === 0) return;
  if (shown.entry.body === 'opentelemetry' && status === 'Unknown') {
    const why = `The status of ${nameOf(shown)} is unknown without its text.`;
    return accessTo(shown) === 'link_only'
      ? why
      : `${why} Use standards_get_sections to check whether this release has the file.`;
  }
  return `"${status}" is not a status this server knows, so it does not say whether ${nameOf(shown)} is ${open.join(' or ')}.`;
};

/**
 * The sentences about the documents of a result, one for each condition and document, in the order of the conditions. A list that is late is named once.
 *
 * With `showsStanding`, the rows or cards that a caller reads already show whether each document stands and what came after it, and only what they don't show is said.
 *
 * `lists` is `catalog.lists()`.
 */
export function documentNotices(
  documents: readonly ShownDocument[],
  { lists, showsStanding }: { lists: readonly ListStatus[]; showsStanding: boolean },
): string[] {
  const rules = [unknownStatus, ...(showsStanding ? [] : standingRules), ...textRules];
  return [
    ...new Set(rules.flatMap((rule) => documents.flatMap((shown) => rule(shown, lists) ?? []))),
  ];
}

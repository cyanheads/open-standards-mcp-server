/**
 * @fileoverview What to tell a caller whose reference names no document, or several: as a row beside other rows, and as the failure of a call that needs one document.
 * @module src/mcp-server/tools/wire/unresolved
 */

import { type ErrorFactoryOptions, McpError } from '@cyanheads/mcp-ts-core/errors';
import { MAX_REFERENCE_LENGTH, parseReference } from '../../../domain/reference/parse.js';
import type { CatalogAnswer } from '../../../services/catalog/catalog-service.js';
import { quotaEndsAt } from '../../../services/http/host-client.js';
import { deferredListNotice, listReadState, whenToCallAgain } from './notices.js';

/** An answer that doesn't settle on what was asked for. */
export type Unresolved = Exclude<CatalogAnswer, { outcome: 'found' }>;

type Missing = Exclude<Unresolved, { outcome: 'ambiguous' }>;

const BY_TITLE = 'Search by title with standards_search_documents.';
const CHECK_ERRATUM =
  'Check the erratum number against the RFC Editor’s list, then pass it as EID followed by the number.';
const TOO_LONG = `Pass one citation at a time, in ${MAX_REFERENCE_LENGTH} characters at most.`;

const notCovered = (body: string) =>
  `This server does not carry ${body} documents. standards_list_reference with topic bodies lists what it covers.`;

const versionNames = ({ versions = [] }: Missing) =>
  versions.map(({ version }) => version).join(', ');

/** The versions as references that every tool takes: `MQTT-5.0@cs02`. */
const citations = ({ near: [entry], versions = [] }: Missing) =>
  versions.map(({ version }) => (entry ? `${entry.id}@${version}` : version));

/** What exactly isn't there, when the answer says more than that nothing matches. */
function missingFrom(reference: string, answer: Missing): string | undefined {
  const { highestRfc, missingVersion } = answer;
  if (missingVersion !== undefined) return `This server lists no version ${missingVersion}.`;
  const number = /\brfc[ -]?0*(\d+)/i.exec(reference)?.[1];
  if (highestRfc === undefined || number === undefined) return;
  return `The RFC index has no RFC ${number}. The highest it lists is ${highestRfc}, and numbers are assigned before they are published.`;
}

/** The read that left a reference unsettled. */
function unreadPart({ body, near, unread }: Missing): string {
  const [first] = unread;
  const [entry] = near;
  if (first?.list?.endsWith('-errata'))
    return first.error === undefined
      ? 'The RFC errata list is still being read'
      : 'The RFC errata list could not be read';
  if (first?.what === 'versions' && entry) return `The versions of ${entry.id} could not be read`;
  if (first?.what === 'page')
    return `The page ${body ?? 'its publisher'} has for it could not be read`;
  return first ? listReadState(first) : `The ${body ?? "publisher's"} list could not be read`;
}

/** The error of a site that takes no more requests for now, when that is why. */
const quotaError = ({ unread }: Missing) =>
  unread.find(({ error }) => quotaEndsAt(error) !== undefined)?.error;

/** What to do about something that could not be read. */
function afterUnread(answer: Missing): string {
  const error = quotaError(answer);
  const [entry] = answer.near;
  return error !== undefined && entry?.body === 'whatwg' && answer.unread[0]?.what === 'versions'
    ? `Name a commit or a Review Draft in place of the date, such as URL Standard @2026-07, or call again after ${quotaEndsAt(error)}.`
    : whenToCallAgain(error);
}

/** Deferred supplemental disclosures attached to a not_found answer. */
const deferredNotes = ({ unread }: Missing): string =>
  unread
    .filter(({ deferred }) => deferred)
    .map(deferredListNotice)
    .join(' ');

/** What to do next about a reference, in a sentence or two. */
export function guidanceFor(
  reference: string,
  answer: Unresolved,
  { includeDeferred = true }: { includeDeferred?: boolean } = {},
): string {
  switch (answer.outcome) {
    case 'ambiguous':
      return 'Pass one of the candidate ids.';
    case 'never_issued':
      return `The RFC Editor lists this number as never issued. ${BY_TITLE}`;
    case 'not_covered':
      return notCovered(answer.body ?? 'such');
    case 'unavailable':
      return `${unreadPart(answer)}. ${afterUnread(answer)}`;
    case 'not_found': {
      const citation = parseReference(reference);
      if (!citation) return TOO_LONG;
      if (citation.target.kind === 'erratum')
        return `The RFC Editor lists no erratum ${citation.target.id}. ${CHECK_ERRATUM}`;
      const names = versionNames(answer);
      const missing = missingFrom(reference, answer);
      const deferred = includeDeferred ? deferredNotes(answer) : '';
      const next =
        answer.near.length > 0 ? 'Pass one of the candidate ids if it is the one meant.' : BY_TITLE;
      const base =
        names !== ''
          ? `${missing} It lists ${names}.`
          : missing === undefined
            ? next
            : `${missing} ${next}`;
      return deferred === '' ? base : `${base} ${deferred}`;
    }
    default:
      return answer satisfies never;
  }
}

/** The failure of a read as a tool throws it. The tool's own recovery text says to wait a minute, which doesn't help while a site takes no more requests. */
export function readFailure(error: unknown): unknown {
  if (!(error instanceof McpError) || quotaEndsAt(error) === undefined) return error;
  const data = { ...error.data, recovery: { hint: whenToCallAgain(error) } };
  return new McpError(error.code, error.message, data, { cause: error });
}

/** The arguments of `ctx.fail()` for a tool that reads one document. Without `recovery` in `data`, the tool's own recovery text is the right one. */
export interface UnresolvedFailure {
  data?: { recovery: { hint: string } };
  message: string;
  options: ErrorFactoryOptions;
  reason: 'ambiguous_document' | 'document_not_found' | 'source_unavailable';
}

/**
 * Why a call can't go on with a reference. For a reference to a group, pass its members as the candidates of an `ambiguous` answer.
 *
 * @param version The argument in which the call names the version apart from the reference. An id together with the same version would fail the same way.
 */
export function unresolvedFailure(
  reference: string,
  answer: Unresolved,
  version?: string,
): UnresolvedFailure {
  const hinted = (hint: string) => ({ data: { recovery: { hint } } });
  switch (answer.outcome) {
    case 'ambiguous': {
      const ids = answer.candidates.map(({ id }) => id);
      return {
        reason: 'ambiguous_document',
        message: `"${reference}" names several documents: ${ids.join(', ')}.`,
        options: { literals: ids },
      };
    }
    case 'unavailable': {
      const [failed] = answer.unread.flatMap(({ error }) => (error === undefined ? [] : [error]));
      return {
        reason: 'source_unavailable',
        message: `${unreadPart(answer)}, so "${reference}" could not be looked up.`,
        ...(failed === undefined && hinted('It is still being read. Call again in a minute.')),
        ...(quotaError(answer) !== undefined && hinted(afterUnread(answer))),
        options: { cause: failed },
      };
    }
    case 'not_covered':
      return {
        reason: 'document_not_found',
        message: `"${reference}" is not in a collection this server carries.`,
        ...hinted(notCovered(answer.body ?? 'such')),
        options: {},
      };
    case 'never_issued':
      return {
        reason: 'document_not_found',
        message: `The RFC Editor lists the number in "${reference}" as never issued.`,
        options: {},
      };
    case 'not_found': {
      if (parseReference(reference)?.target.kind === 'erratum')
        return {
          reason: 'document_not_found',
          message: `The RFC Editor lists no report matching "${reference}".`,
          ...hinted(CHECK_ERRATUM),
          options: {},
        };
      const names = versionNames(answer);
      const ids = answer.near.map(({ id }) => id);
      const missing = missingFrom(reference, answer);
      const deferred = deferredNotes(answer);
      const pass =
        version !== undefined && answer.missingVersion !== undefined
          ? 'Pass one of these ids as document and leave version out'
          : 'Pass one of these ids';
      return {
        reason: 'document_not_found',
        message: [
          `Nothing matches "${reference}".`,
          ...(missing === undefined ? [] : [missing]),
          ...(deferred === '' ? [] : [deferred]),
        ].join(' '),
        ...(names !== ''
          ? hinted(
              version === undefined
                ? `Pass one of these: ${citations(answer).join(', ')}.`
                : `Pass one of these as version: ${names}.`,
            )
          : ids.length > 0
            ? hinted(`${pass}: ${ids.join(', ')}.`)
            : !parseReference(reference) && hinted(TOO_LONG)),
        options: {
          literals: names === '' ? ids : (answer.versions ?? []).map(({ version }) => version),
        },
      };
    }
    default:
      return answer satisfies never;
  }
}

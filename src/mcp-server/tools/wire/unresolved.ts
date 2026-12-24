/**
 * @fileoverview What to tell a caller whose reference names no document, or several: as a row beside other rows, and as the failure of a call that needs one document.
 * @module src/mcp-server/tools/wire/unresolved
 */

import type { ErrorFactoryOptions } from '@cyanheads/mcp-ts-core/errors';
import type { CatalogAnswer } from '../../../services/catalog/catalog-service.js';

/** An answer that doesn't settle on what was asked for. */
export type Unresolved = Exclude<CatalogAnswer, { outcome: 'found' }>;

type Missing = Exclude<Unresolved, { outcome: 'ambiguous' }>;

const BY_TITLE = 'Search by title with standards_search_documents.';

const notCovered = (body: string) =>
  `This server does not carry ${body} documents. standards_list_reference with topic bodies lists what it covers.`;

const versionNames = ({ versions = [] }: Missing) =>
  versions.map(({ version }) => version).join(', ');

/** What exactly isn't there, when the answer says more than that nothing matches. */
function missingFrom(reference: string, answer: Missing): string | undefined {
  const { highestRfc, missingVersion } = answer;
  if (missingVersion !== undefined) return `There is no version ${missingVersion}.`;
  const number = /\brfc[ -]?0*(\d+)/i.exec(reference)?.[1];
  if (highestRfc === undefined || number === undefined) return;
  return `The RFC index has no RFC ${number}. The highest it lists is ${highestRfc}, and numbers are assigned before they are published.`;
}

/** What to do next about a reference, in a sentence or two. */
export function guidanceFor(reference: string, answer: Unresolved): string {
  switch (answer.outcome) {
    case 'ambiguous':
      return 'Pass one of the candidate ids.';
    case 'never_issued':
      return `The RFC Editor lists this number as never issued. ${BY_TITLE}`;
    case 'not_covered':
      return notCovered(answer.body ?? 'such');
    case 'unavailable':
      return `The ${answer.body ?? "publisher's"} list could not be read. Call again in a minute.`;
    case 'not_found': {
      const names = versionNames(answer);
      const missing = missingFrom(reference, answer);
      if (names !== '') return `${missing} The versions are ${names}.`;
      const next =
        answer.near.length > 0 ? 'Pass one of the candidate ids if it is the one meant.' : BY_TITLE;
      return missing === undefined ? next : `${missing} ${next}`;
    }
    default:
      return answer satisfies never;
  }
}

/** The arguments of `ctx.fail()` for a tool that reads one document. Without `recovery` in `data`, the tool's own recovery text is the right one. */
export interface UnresolvedFailure {
  data?: { recovery: { hint: string } };
  message: string;
  options: ErrorFactoryOptions;
  reason: 'ambiguous_document' | 'document_not_found' | 'source_unavailable';
}

/** Why a call can't go on with a reference. For a reference to a group, pass its members as the candidates of an `ambiguous` answer. */
export function unresolvedFailure(reference: string, answer: Unresolved): UnresolvedFailure {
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
        message: `The ${answer.body ?? "publisher's"} list could not be read, so "${reference}" could not be looked up.`,
        ...(failed === undefined && hinted('It is still being read. Call again in a minute.')),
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
      const names = versionNames(answer);
      const ids = answer.near.map(({ id }) => id);
      const missing = missingFrom(reference, answer);
      return {
        reason: 'document_not_found',
        message: `Nothing matches "${reference}".${missing === undefined ? '' : ` ${missing}`}`,
        ...(names !== ''
          ? hinted(`Pass one of these as version: ${names}.`)
          : ids.length > 0 && hinted(`Pass one of these ids: ${ids.join(', ')}.`)),
        options: {
          literals: names === '' ? ids : (answer.versions ?? []).map(({ version }) => version),
        },
      };
    }
    default:
      return answer satisfies never;
  }
}

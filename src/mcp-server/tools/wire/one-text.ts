/**
 * @fileoverview What the tools that read one document do alike when they don't get its text.
 * @module src/mcp-server/tools/wire/one-text
 */

import type { McpError } from '@cyanheads/mcp-ts-core/errors';
import { attributionFor } from '../../../domain/attribution.js';
import { BODIES } from '../../../domain/bodies.js';
import { currencyFor } from '../../../domain/currency.js';
import type { DocumentOutcome, WholeDocument } from '../../../services/library/one-document.js';
import type { ShownDocument } from './document-card.js';
import { readFailure, type UnresolvedFailure, unresolvedFailure } from './unresolved.js';

/** `ctx.fail` of a tool that declares these reasons. */
type Fail = (
  reason: UnresolvedFailure['reason'],
  message: string,
  data?: UnresolvedFailure['data'],
  options?: UnresolvedFailure['options'],
) => McpError;

type Outcome = DocumentOutcome | WholeDocument;
/** There is no telling whether the document has a text, or which one it is. */
type Unsettled = { state: 'failed' | 'late' | 'unresolved' };

/**
 * The document that a call names, with its text or with why it has none.
 *
 * @param version The argument in which the call names the version apart from `reference`.
 * @throws McpError the tool's failure, when the reference doesn't settle on a document, or its publisher failed or was too slow.
 */
export function settledDocument<T extends Outcome>(
  opened: T,
  { reference, version }: { reference: string; version?: string | undefined },
  fail: Fail,
): Exclude<T, Unsettled>;
export function settledDocument(
  opened: Outcome,
  { reference, version }: { reference: string; version?: string | undefined },
  fail: Fail,
): Exclude<Outcome, Unsettled> {
  switch (opened.state) {
    case 'unresolved': {
      const { data, message, options, reason } = unresolvedFailure(
        reference,
        opened.answer,
        version,
      );
      throw fail(reason, message, data, options);
    }
    case 'failed':
      throw readFailure(opened.error);
    case 'late': {
      const { entry, isReading } = opened;
      throw fail(
        'source_unavailable',
        `${entry.id} could not be read from ${BODIES[entry.body].name} in time.`,
        isReading
          ? { recovery: { hint: 'It is still being read. Call again in a minute.' } }
          : undefined,
      );
    }
    default:
      return opened;
  }
}

/** The card of a document without a text that can be read. */
export const unreadableDocument = (
  { entry, version, why }: Extract<DocumentOutcome, { state: 'unreadable' }>,
  hasPage: boolean,
): ShownDocument => ({
  entry,
  attribution: attributionFor(entry),
  currency: currencyFor(entry, version),
  hasPage,
  why,
  ...(version && { version }),
});

/**
 * @fileoverview What a caller is told whose reference names no document or several, as guidance in a row and as the failure of a call.
 * @module tests/mcp-server/tools/wire/unresolved
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import { BODIES } from '../../../../src/domain/bodies.js';
import type { BodyId, CatalogEntry } from '../../../../src/domain/model.js';
import {
  guidanceFor,
  type Unresolved,
  unresolvedFailure,
} from '../../../../src/mcp-server/tools/wire/unresolved.js';
import type { Unread } from '../../../../src/services/catalog/catalog-service.js';

const entry = (id: string, body: BodyId = 'w3c') => ({ id, body }) as CatalogEntry;
const version = (name: string) => ({ version: name, url: 'https://x.test/', isLatest: false });
const missing = (more: object): Unresolved =>
  ({ outcome: 'not_found', near: [], unread: [], ...more }) as Unresolved;

const hintOf = (reference: string, answer: Unresolved, asked?: string) =>
  unresolvedFailure(reference, answer, asked).data?.recovery.hint;

const NOT_CARRIED =
  'This server does not carry ISO documents. standards_list_reference with topic bodies lists what it covers.';
const BY_TITLE = 'Search by title with standards_search_documents.';

describe('a reference that names', () => {
  it('several documents: every id is in the message', () => {
    const answer = {
      outcome: 'ambiguous',
      candidates: [entry('a-1'), entry('a-2')],
      unread: [],
    } as Unresolved;
    expect(guidanceFor('A', answer)).toBe('Pass one of the candidate ids.');
    expect(unresolvedFailure('A', answer)).toEqual({
      reason: 'ambiguous_document',
      message: '"A" names several documents: a-1, a-2.',
      options: { literals: ['a-1', 'a-2'] },
    });
  });

  it('a publisher that is not covered', () => {
    const answer = missing({ outcome: 'not_covered', body: 'ISO' });
    expect(guidanceFor('ISO 1', answer)).toBe(NOT_CARRIED);
    expect(unresolvedFailure('ISO 1', answer)).toEqual({
      reason: 'document_not_found',
      message: '"ISO 1" is not in a collection this server carries.',
      data: { recovery: { hint: NOT_CARRIED } },
      options: {},
    });
  });

  it('a number that was never given out', () => {
    const answer = missing({ outcome: 'never_issued' });
    expect(guidanceFor('RFC 26', answer)).toBe(
      `The RFC Editor lists this number as never issued. ${BY_TITLE}`,
    );
    expect(unresolvedFailure('RFC 26', answer)).toEqual({
      reason: 'document_not_found',
      message: 'The RFC Editor lists the number in "RFC 26" as never issued.',
      options: {},
    });
  });
});

describe('a reference that nothing matches', () => {
  it('leads to the search by title', () => {
    expect(guidanceFor('nothing', missing({}))).toBe(BY_TITLE);
    expect(unresolvedFailure('nothing', missing({}))).toEqual({
      reason: 'document_not_found',
      message: 'Nothing matches "nothing".',
      options: { literals: [] },
    });
  });

  it('leads to near matches', () => {
    const answer = missing({ near: [entry('b-1'), entry('b-2')] });
    expect(guidanceFor('b', answer)).toBe('Pass one of the candidate ids if it is the one meant.');
    expect(hintOf('b', answer)).toBe('Pass one of these ids: b-1, b-2.');
    expect(unresolvedFailure('b', answer).options).toEqual({ literals: ['b-1', 'b-2'] });
  });

  it.each(['RFC 99999', 'rfc99999', 'RFC-099999'])(
    'says how far the RFC index goes: %s',
    (reference) => {
      const answer = missing({ highestRfc: 10107 });
      const why =
        'The RFC index has no RFC 99999. The highest it lists is 10107, and numbers are assigned before they are published.';
      expect(guidanceFor(reference, answer)).toBe(`${why} ${BY_TITLE}`);
      expect(unresolvedFailure(reference, answer).message).toBe(
        `Nothing matches "${reference}". ${why}`,
      );
      expect(guidanceFor('a title', answer)).toBe(BY_TITLE);
    },
  );

  it('lists the versions there are', () => {
    const answer = missing({
      missingVersion: '2001',
      near: [entry('WCAG22')],
      versions: [version('2024-12-12'), version('2023-10-05')],
    });
    expect(guidanceFor('WCAG 2.2 @2001', answer)).toBe(
      'This server lists no version 2001. It lists 2024-12-12, 2023-10-05.',
    );
    expect(unresolvedFailure('WCAG 2.2 @2001', answer)).toEqual({
      reason: 'document_not_found',
      message: 'Nothing matches "WCAG 2.2 @2001". This server lists no version 2001.',
      data: { recovery: { hint: 'Pass one of these: WCAG22@2024-12-12, WCAG22@2023-10-05.' } },
      options: { literals: ['2024-12-12', '2023-10-05'] },
    });
  });

  it('does not send a caller back with the version that failed', () => {
    const answer = missing({ missingVersion: '9', near: [entry('ECMA262-2026', 'ecma')] });
    const pass = 'Pass one of these ids';
    expect(hintOf('ECMA-262', answer, '9')).toBe(
      `${pass} as document and leave version out: ECMA262-2026.`,
    );
    expect(hintOf('ECMA-262 9', answer)).toBe(`${pass}: ECMA262-2026.`);
    expect(hintOf('ECMA', missing({ near: [entry('ECMA262-2026', 'ecma')] }), '9')).toBe(
      `${pass}: ECMA262-2026.`,
    );
  });
});

describe('something that could not be read', () => {
  const failed = serviceUnavailable('www.w3.org did not answer.', { reason: 'source_unavailable' });
  const used = serviceUnavailable('api.github.com takes no more requests.', {
    reason: 'source_unavailable',
    retryAt: '2026-12-24T04:10:59.000Z',
  });
  const unread = (
    what: Unread['what'],
    body: BodyId,
    error?: Error,
    near: CatalogEntry[] = [],
  ): Unresolved => ({
    outcome: 'unavailable',
    body: BODIES[body].name,
    near,
    unread: [{ what, body, ...(error && { error }) }],
  });

  it.each<[name: string, answer: Unresolved, part: string]>([
    ['a list', unread('list', 'w3c', failed), 'The W3C list'],
    [
      'the versions of a document',
      unread('versions', 'w3c', failed, [entry('WCAG22')]),
      'The versions of WCAG22',
    ],
    ['a page', unread('page', 'nist', failed), 'The page NIST has for it'],
  ])('is named: %s', (_name, answer, part) => {
    expect(guidanceFor('X', answer)).toBe(`${part} could not be read. Call again in a minute.`);
    expect(unresolvedFailure('X', answer)).toEqual({
      reason: 'source_unavailable',
      message: `${part} could not be read, so "X" could not be looked up.`,
      options: { cause: failed },
    });
  });

  it('is said to be on its way when nothing failed', () => {
    expect(hintOf('X', unread('list', 'w3c'))).toBe(
      'It is still being read. Call again in a minute.',
    );
  });

  it('comes with the time when a site takes no more requests', () => {
    const answer = unread('list', 'mcp', used);
    // Not a second too early, so to the minute after.
    const next = 'The site takes no more requests until 2026-12-24 04:11 UTC. Call again then.';
    expect(guidanceFor('MCP', answer)).toBe(`The MCP list could not be read. ${next}`);
    expect(hintOf('MCP', answer)).toBe(next);
  });

  it('has a way round it for a date of a WHATWG standard', () => {
    const answer = unread('versions', 'whatwg', used, [entry('whatwg-url', 'whatwg')]);
    const next =
      'Name a commit or a Review Draft in place of the date, such as URL Standard @2026-07, or call again after 2026-12-24 04:11 UTC.';
    expect(guidanceFor('URL as of 2026-06-01', answer)).toBe(
      `The versions of whatwg-url could not be read. ${next}`,
    );
    expect(hintOf('URL as of 2026-06-01', answer)).toBe(next);
    const page = unread('page', 'whatwg', used, [entry('whatwg-url', 'whatwg')]);
    expect(hintOf('URL', page)).toContain('takes no more requests until');
  });

  it('appends deferred oasis-committee disclosure to not_found guidance and message while preserving candidates and recovery', () => {
    const loading: Unread = {
      what: 'list',
      body: 'oasis',
      list: 'oasis-committee',
      deferred: true,
    };
    const failedDeferred: Unread = { ...loading, error: failed };

    const withNear = missing({ near: [entry('RFC9110', 'ietf')], unread: [loading] });
    expect(guidanceFor('HTTP Semantics and Content', withNear)).toBe(
      'Pass one of the candidate ids if it is the one meant. The OASIS committee publications list is still being read, so newer OASIS committee editions are not covered yet.',
    );
    expect(unresolvedFailure('HTTP Semantics and Content', withNear)).toEqual({
      reason: 'document_not_found',
      message:
        'Nothing matches "HTTP Semantics and Content". The OASIS committee publications list is still being read, so newer OASIS committee editions are not covered yet.',
      data: { recovery: { hint: 'Pass one of these ids: RFC9110.' } },
      options: { literals: ['RFC9110'] },
    });

    const withVersion = missing({
      missingVersion: '6.0',
      near: [entry('MQTT-5.0', 'oasis')],
      unread: [failedDeferred],
    });
    expect(guidanceFor('MQTT 6.0', withVersion)).toBe(
      'This server lists no version 6.0. Pass one of the candidate ids if it is the one meant. The OASIS committee publications list could not be read, so newer OASIS committee editions are not covered yet.',
    );
    expect(unresolvedFailure('MQTT 6.0', withVersion)).toEqual({
      reason: 'document_not_found',
      message:
        'Nothing matches "MQTT 6.0". This server lists no version 6.0. The OASIS committee publications list could not be read, so newer OASIS committee editions are not covered yet.',
      data: { recovery: { hint: 'Pass one of these ids: MQTT-5.0.' } },
      options: { literals: ['MQTT-5.0'] },
    });

    // Without near candidates, default tool recovery is preserved (no data.recovery override).
    const bare = missing({ unread: [loading] });
    expect(unresolvedFailure('Completely Nonexistent Spec', bare)).toEqual({
      reason: 'document_not_found',
      message:
        'Nothing matches "Completely Nonexistent Spec". The OASIS committee publications list is still being read, so newer OASIS committee editions are not covered yet.',
      options: { literals: [] },
    });
  });
});

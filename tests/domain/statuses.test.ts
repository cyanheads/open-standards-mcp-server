/**
 * @fileoverview What each publisher's status term says about whether a document stands, and that an unknown term says nothing.
 * @module tests/domain/statuses
 */

import { describe, expect, it } from 'vitest';
import { BODY_IDS } from '../../src/domain/bodies.js';
import type { BodyId } from '../../src/domain/model.js';
import { STATUS_ROWS, statusRule } from '../../src/domain/statuses.js';

/** By publisher, each status as its lists print it. `gone`: not current. `draft`: unfinished. */
const PRINTED: Record<BodyId, Record<'stands' | 'draft' | 'gone' | 'goneDraft', string[]>> = {
  ietf: {
    stands: [
      'Internet Standard',
      'Draft Standard',
      'Proposed Standard',
      'Best Current Practice',
      'Informational',
      'Experimental',
      'Unknown',
    ],
    draft: ['Active'],
    gone: ['Historic', 'RFC'],
    goneDraft: ['Expired', 'Replaced', 'Withdrawn by Submitter', 'Withdrawn by IETF'],
  },
  w3c: {
    stands: ['Recommendation', 'Note', 'Statement'],
    draft: [
      'Working Draft',
      'First Public Working Draft',
      'Last Call Working Draft',
      'Candidate Recommendation Snapshot',
      'Candidate Recommendation Draft',
      'Proposed Recommendation',
      'Draft Note',
      'Draft Registry',
    ],
    gone: ['Retired', 'Superseded Recommendation'],
    goneDraft: [],
  },
  whatwg: {
    stands: ['Living Standard'],
    draft: ['Draft Community Group Report'],
    gone: [],
    goneDraft: [],
  },
  ecma: { stands: ['Ecma Standard'], draft: ['Draft'], gone: [], goneDraft: [] },
  openid: {
    stands: ['Final', 'Final, incorporating errata'],
    draft: ["Implementer's Draft"],
    gone: ['Obsolete'],
    goneDraft: [],
  },
  openapi: { stands: ['Published'], draft: [], gone: [], goneDraft: [] },
  // Drafts by name only.
  'json-schema': {
    stands: ['2020-12', 'Draft 2019-09', 'Draft 7'],
    draft: [],
    gone: ['Obsolete'],
    goneDraft: [],
  },
  graphql: { stands: ['Release'], draft: ['Working Draft'], gone: [], goneDraft: [] },
  nist: {
    stands: ['Final'],
    draft: [
      'Initial Working Draft',
      'Initial Preliminary Draft',
      '2nd Preliminary Draft',
      'Initial Public Draft',
      '2nd Public Draft',
      '3rd Public Draft',
      'Final Public Draft',
    ],
    gone: ['Withdrawn'],
    goneDraft: [],
  },
  oasis: {
    stands: [
      'OASIS Standard',
      'OASIS Standard incorporating Approved Errata 01',
      'Approved Errata 05',
      'Candidate OASIS Standard 02',
      'Committee Specification 02',
      'Committee Specification',
      'OASIS Committee Specification 01',
      'Project Specification 01',
      'Technical Memorandum',
    ],
    draft: [
      'Committee Specification Draft 04',
      'Committee Specification Draft 02 / Public Review Draft 02',
      'Committee Draft 03',
      'Project Specification Draft 01',
      'Committee Note Draft 01',
      'Working Draft 09',
    ],
    gone: [],
    goneDraft: [],
  },
  mcp: {
    stands: ['Current', 'Stable'],
    draft: [
      'Draft',
      'Beta',
      'Beta, to Core',
      'Beta, destination not yet stated',
      'Experimental',
      'In-Review',
      'Accepted',
    ],
    gone: ['Final', 'Superseded', 'Rejected', 'Withdrawn', 'Dormant'],
    goneDraft: [],
  },
  cloudevents: {
    stands: ['Latest Release', 'Not versioned'],
    draft: ['Working Draft'],
    gone: ['Release'],
    goneDraft: [],
  },
  oci: { stands: ['Release'], draft: ['Draft'], gone: [], goneDraft: [] },
  commonmark: { stands: ['Latest version'], draft: [], gone: ['Version'], goneDraft: [] },
  opentelemetry: {
    stands: ['Stable', 'Mixed', 'Release Candidate', 'Not stated'],
    draft: ['Development', 'Alpha'],
    gone: ['Deprecated'],
    goneDraft: [],
  },
};

describe('statusRule', () => {
  it.each(BODY_IDS)('says what each status of %s means', (body) => {
    const { stands, draft, gone, goneDraft } = PRINTED[body];
    const rules = (statuses: string[]) =>
      statuses.map((status) => {
        const rule = statusRule(body, status);
        return [status, rule?.isCurrent, rule?.isDraft];
      });
    expect(rules(stands)).toEqual(stands.map((status) => [status, true, false]));
    expect(rules(draft)).toEqual(draft.map((status) => [status, true, true]));
    expect(rules(gone)).toEqual(gone.map((status) => [status, false, false]));
    expect(rules(goneDraft)).toEqual(goneDraft.map((status) => [status, false, true]));
  });

  it('reads a status whatever its case, spaces, and quotes', () => {
    expect(statusRule('ietf', 'HISTORIC')?.isCurrent).toBe(false);
    expect(statusRule('w3c', ' working\u00A0draft ')?.isDraft).toBe(true);
    expect(statusRule('openid', 'Implementer’s Draft')?.isDraft).toBe(true);
    expect(statusRule('nist', '2ND PUBLIC DRAFT')?.isDraft).toBe(true);
  });

  it.each<[BodyId, string]>([
    ['mcp', 'Betamax'],
    ['mcp', 'Stabled'],
    ['nist', '2 Public Draft'],
    ['nist', 'Final (being revised)'],
    ['nist', 'Superseded'],
    ['oasis', 'Committee Specification of the Year'],
    ['w3c', 'Internet Standard'],
    ['w3c', 'Recommendations'],
    ['whatwg', 'Retired'],
    ['json-schema', 'Draft next'],
    ['ietf', 'constructor'],
    ['opentelemetry', 'Feature-freeze'],
    ['opentelemetry', 'Experimental'],
  ])('knows nothing of the %s status "%s"', (body, status) => {
    expect(statusRule(body, status)).toBeUndefined();
  });

  it('knows nothing of an empty status, in any body', () => {
    expect(BODY_IDS.filter((body) => statusRule(body, ' ') ?? statusRule(body, ''))).toEqual([]);
  });
});

describe('STATUS_ROWS', () => {
  it('lists every term under the rule that a document with it gets', () => {
    // A term behind another's pattern would be shown with one meaning and used with another.
    const filled = (status: string) =>
      status.replace('{number}', status.includes('Specification') ? '02' : '3rd');
    const wrong = STATUS_ROWS.filter(({ body, status, meaning }) => {
      const printed = filled(status).replace('{release}', '7');
      return statusRule(body, printed)?.meaning !== meaning;
    });
    expect(wrong).toEqual([]);
    expect(new Set(STATUS_ROWS.map(({ body }) => body))).toEqual(new Set(BODY_IDS));
  });
});

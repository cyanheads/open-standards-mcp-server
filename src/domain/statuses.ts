/**
 * @fileoverview What each publisher's own status terms say about whether a document stands. The catalog fills `Currency` from this table, and `standards_list_reference` prints it.
 * @module src/domain/statuses
 */

import type { BodyId } from './model.js';
import { normaliseText } from './text.js';

/** What a status term says by itself. */
export interface StatusRule {
  /** True unless the word itself says otherwise. A document also stops being current when its publisher names a replacement or presents a later edition as the one in force: `meaning` says where that applies. */
  isCurrent: boolean;
  /** The body has not finished a document with this status. */
  isDraft: boolean;
  /** One plain sentence for a reader who doesn't know the body's process. */
  meaning: string;
}

/** One term of one body. */
export interface StatusRow extends StatusRule {
  body: BodyId;
  /** The publisher's term. A part in braces varies: `Committee Specification {number}`. */
  status: string;
}

/** `pattern` is for a term with a part that varies. It is tried on the term in lower case. */
type Term = Omit<StatusRow, 'body'> & { pattern?: RegExp };

const TERMS: Readonly<Record<BodyId, readonly Term[]>> = {
  ietf: [
    {
      status: 'Internet Standard',
      isCurrent: true,
      isDraft: false,
      meaning: 'A mature and widely used standard, current unless another RFC obsoletes it.',
    },
    {
      status: 'Draft Standard',
      isCurrent: true,
      isDraft: false,
      meaning:
        'The middle step of the standards track, no longer given to new RFCs, and current unless another RFC obsoletes it.',
    },
    {
      status: 'Proposed Standard',
      isCurrent: true,
      isDraft: false,
      meaning:
        'The first step of the standards track, where most Internet standards stay, and current unless another RFC obsoletes it.',
    },
    {
      status: 'Best Current Practice',
      isCurrent: true,
      isDraft: false,
      meaning: 'Rules or advice the IETF has agreed on, current unless another RFC obsoletes them.',
    },
    {
      status: 'Informational',
      isCurrent: true,
      isDraft: false,
      meaning:
        'Published for information and not a standard, current unless another RFC obsoletes it.',
    },
    {
      status: 'Experimental',
      isCurrent: true,
      isDraft: false,
      meaning: 'Published for trial and not a standard, current unless another RFC obsoletes it.',
    },
    {
      status: 'Unknown',
      isCurrent: true,
      isDraft: false,
      meaning: 'An early RFC that was never classified, current unless another RFC obsoletes it.',
    },
    {
      status: 'Historic',
      isCurrent: false,
      isDraft: false,
      meaning: 'An RFC the IETF has retired, whether or not another one replaced it.',
    },
    {
      status: 'Active',
      isCurrent: true,
      isDraft: true,
      meaning:
        'The latest revision of an Internet-Draft, which is work in progress and not a standard.',
    },
    {
      status: 'Expired',
      isCurrent: false,
      isDraft: true,
      meaning: 'An Internet-Draft that lapsed because no new revision came in time.',
    },
    {
      status: 'RFC',
      isCurrent: false,
      isDraft: false,
      meaning: 'An Internet-Draft that was published as an RFC, which takes its place.',
    },
    {
      status: 'Replaced',
      isCurrent: false,
      isDraft: true,
      meaning: 'An Internet-Draft whose work moved to another draft.',
    },
    {
      status: 'Withdrawn by Submitter',
      isCurrent: false,
      isDraft: true,
      meaning: 'An Internet-Draft its submitter took back.',
    },
    {
      status: 'Withdrawn by IETF',
      isCurrent: false,
      isDraft: true,
      meaning: 'An Internet-Draft the IETF took back.',
    },
  ],
  w3c: [
    {
      status: 'Recommendation',
      isCurrent: true,
      isDraft: false,
      meaning: 'A finished W3C standard, current unless W3C says another one supersedes it.',
    },
    {
      status: 'Statement',
      isCurrent: true,
      isDraft: false,
      meaning:
        'A Note that W3C as a whole has endorsed, current unless W3C says another document supersedes it.',
    },
    {
      status: 'Note',
      isCurrent: true,
      isDraft: false,
      meaning:
        'A finished document that is not a standard, current unless W3C says another one supersedes it.',
    },
    {
      status: 'Proposed Recommendation',
      isCurrent: true,
      isDraft: true,
      meaning: "A draft before W3C's members for the last review before it becomes a standard.",
    },
    {
      status: 'Candidate Recommendation Snapshot',
      isCurrent: true,
      isDraft: true,
      meaning: 'A draft that W3C considers ready for implementations and is testing with them.',
    },
    {
      status: 'Candidate Recommendation Draft',
      isCurrent: true,
      isDraft: true,
      meaning:
        'A Candidate Recommendation with changes that have not been through a formal review.',
    },
    {
      status: 'Last Call Working Draft',
      isCurrent: true,
      isDraft: true,
      meaning: "A draft put out for final comments, a step in W3C's earlier process.",
    },
    {
      status: 'Working Draft',
      isCurrent: true,
      isDraft: true,
      meaning: 'Work in progress that can change at any time.',
    },
    {
      status: 'First Public Working Draft',
      isCurrent: true,
      isDraft: true,
      meaning: 'The first draft W3C published of a document, which can change at any time.',
    },
    {
      status: 'Draft Note',
      isCurrent: true,
      isDraft: true,
      meaning: 'A Note that is still being written.',
    },
    {
      status: 'Draft Registry',
      isCurrent: true,
      isDraft: true,
      meaning: 'A table of registered values whose rules are still being written.',
    },
    {
      status: 'Retired',
      isCurrent: false,
      isDraft: false,
      meaning:
        'A document W3C no longer develops or recommends, usually without naming a replacement.',
    },
    {
      status: 'Superseded Recommendation',
      isCurrent: false,
      isDraft: false,
      meaning: 'A former standard that W3C advises against because a newer one took its place.',
    },
  ],
  whatwg: [
    {
      status: 'Living Standard',
      isCurrent: true,
      isDraft: false,
      meaning:
        'A standard that is edited in place and always in force, so a commit snapshot or Review Draft of it is an older copy.',
    },
    {
      status: 'Draft Community Group Report',
      isCurrent: true,
      isDraft: true,
      meaning: 'A proposal of a W3C Community Group, which WHATWG hosts and has not adopted.',
    },
  ],
  ecma: [
    {
      status: 'Ecma Standard',
      isCurrent: true,
      isDraft: false,
      meaning: 'A published yearly edition, in force only while it is the latest one.',
    },
    {
      status: 'Draft',
      isCurrent: true,
      isDraft: true,
      meaning: 'The text of the next edition, which changes from day to day.',
    },
  ],
  openid: [
    {
      status: 'Final',
      isCurrent: true,
      isDraft: false,
      meaning: "A finished specification that the OpenID Foundation's members approved.",
    },
    {
      status: 'Final, incorporating errata',
      isCurrent: true,
      isDraft: false,
      meaning: 'A finished specification with its approved corrections merged into the text.',
    },
    {
      status: "Implementer's Draft",
      isCurrent: true,
      isDraft: true,
      meaning: 'A draft approved for trial use, whose final text can still differ.',
    },
    {
      status: 'Obsolete',
      isCurrent: false,
      isDraft: false,
      meaning: 'A draft the OpenID Foundation lists as no longer in use.',
    },
  ],
  openapi: [
    {
      status: 'Published',
      isCurrent: true,
      isDraft: false,
      meaning:
        'A release, in force only while it is the newest patch of its minor version, so 3.0, 3.1, and 3.2 each have one that is.',
    },
  ],
  'json-schema': [
    {
      status: 'Draft {release}',
      pattern: /^(?:draft[ -])?\d/,
      isCurrent: true,
      isDraft: false,
      meaning:
        'The name of a published release, a draft in name only, and in force only while it is the newest.',
    },
    {
      status: 'Obsolete',
      isCurrent: false,
      isDraft: false,
      meaning: 'An earlier printing of a release, which a later one has replaced.',
    },
  ],
  graphql: [
    {
      status: 'Release',
      isCurrent: true,
      isDraft: false,
      meaning: 'A published edition, in force only while it is the newest one.',
    },
    {
      status: 'Working Draft',
      isCurrent: true,
      isDraft: true,
      meaning: 'The text of the next edition, which can change at any time.',
    },
  ],
  nist: [
    {
      status: 'Final',
      isCurrent: true,
      isDraft: false,
      meaning: "A finished publication, in force unless NIST's page for it names a replacement.",
    },
    {
      status: 'Withdrawn',
      isCurrent: false,
      isDraft: false,
      meaning: 'A publication NIST took out of force, whose page names what replaced it, if any.',
    },
    {
      status: 'Initial Working Draft',
      isCurrent: true,
      isDraft: true,
      meaning: 'An early draft that NIST shares while it is still being worked out.',
    },
    {
      status: 'Initial Preliminary Draft',
      isCurrent: true,
      isDraft: true,
      meaning: 'An early draft that NIST puts out for comment before a public draft.',
    },
    {
      status: '{number} Preliminary Draft',
      pattern: /^\d+(?:st|nd|rd|th) preliminary draft$/,
      isCurrent: true,
      isDraft: true,
      meaning: 'A later round of a preliminary draft, such as the 2nd.',
    },
    {
      status: 'Initial Public Draft',
      isCurrent: true,
      isDraft: true,
      meaning: 'The first complete draft that NIST puts out for public comment.',
    },
    {
      status: '{number} Public Draft',
      pattern: /^\d+(?:st|nd|rd|th) public draft$/,
      isCurrent: true,
      isDraft: true,
      meaning: 'A later round of public comment on a draft, such as the 2nd.',
    },
    {
      status: 'Final Public Draft',
      isCurrent: true,
      isDraft: true,
      meaning: 'The last draft put out for public comment before the finished publication.',
    },
  ],
  oasis: [
    {
      status: 'OASIS Standard',
      isCurrent: true,
      isDraft: false,
      meaning:
        "A standard approved by OASIS's members, always counted as current because OASIS publishes no replacements or withdrawals.",
    },
    {
      status: 'OASIS Standard incorporating Approved Errata {number}',
      pattern: /^oasis standard incorporating approved errata\b/,
      isCurrent: true,
      isDraft: false,
      meaning: 'An OASIS Standard with its approved corrections merged into the text.',
    },
    {
      status: 'Approved Errata {number}',
      pattern: /^(?:oasis )?approved errata\b/,
      isCurrent: true,
      isDraft: false,
      meaning: 'A list of approved corrections to an OASIS Standard, whose own text lacks them.',
    },
    {
      status: 'Candidate OASIS Standard {number}',
      pattern: /^candidate oasis standard\b/,
      isCurrent: true,
      isDraft: false,
      meaning: "A Committee Specification put before OASIS's members for approval as a standard.",
    },
    {
      status: 'Committee Specification {number}',
      pattern: /^(?:oasis )?committee specification(?: \d+)?$/,
      isCurrent: true,
      isDraft: false,
      meaning:
        "A committee's finished work that is not an OASIS Standard, always counted as current because OASIS publishes no withdrawals.",
    },
    {
      status: 'Project Specification {number}',
      pattern: /^(?:oasis )?project specification(?: \d+)?$/,
      isCurrent: true,
      isDraft: false,
      meaning:
        "An open project's finished work that is not an OASIS Standard, always counted as current because OASIS publishes no withdrawals.",
    },
    {
      status: 'Technical Memorandum',
      isCurrent: true,
      isDraft: false,
      meaning:
        'An early OASIS paper that is not a standard, always counted as current because OASIS publishes no withdrawals.',
    },
    {
      status: 'Committee Specification Draft {number}',
      pattern: /^(?:oasis )?committee (?:specification )?draft\b/,
      isCurrent: true,
      isDraft: true,
      meaning: "A committee's work in progress, some of it put out for public review.",
    },
    {
      status: 'Project Specification Draft {number}',
      pattern: /^(?:oasis )?project specification draft\b/,
      isCurrent: true,
      isDraft: true,
      meaning: "An open project's work in progress.",
    },
    {
      status: 'Committee Note Draft {number}',
      pattern: /^(?:oasis )?committee note draft\b/,
      isCurrent: true,
      isDraft: true,
      meaning: 'An explanatory paper that a committee is still writing.',
    },
    {
      status: 'Working Draft {number}',
      pattern: /^(?:oasis )?working draft\b/,
      isCurrent: true,
      isDraft: true,
      meaning: 'A draft that its committee has not approved in any form.',
    },
  ],
  mcp: [
    {
      status: 'Current',
      isCurrent: true,
      isDraft: false,
      meaning: 'The protocol version in force, which can still receive compatible changes.',
    },
    {
      status: 'Final',
      isCurrent: false,
      isDraft: false,
      meaning:
        'A past protocol version, or a proposal kept as it was accepted: the current specification governs.',
    },
    {
      status: 'Draft',
      isCurrent: true,
      isDraft: true,
      meaning: 'A protocol version, extension, or proposal that is still being written.',
    },
    {
      status: 'Stable',
      pattern: /^stable(?=[\s,]|$)/,
      isCurrent: true,
      isDraft: false,
      meaning: 'An extension that changes only with a new version of the protocol.',
    },
    {
      status: 'Beta',
      pattern: /^beta(?=[\s,]|$)/,
      isCurrent: true,
      isDraft: true,
      meaning:
        'An extension that is open to real use but can still break, with its destination after a comma, as in "Beta, to Core".',
    },
    {
      status: 'Experimental',
      pattern: /^experimental(?=[\s,]|$)/,
      isCurrent: true,
      isDraft: true,
      meaning: 'An extension that can change or disappear at any time.',
    },
    {
      status: 'In-Review',
      isCurrent: true,
      isDraft: true,
      meaning: 'A proposal that the Core Maintainers are deciding on.',
    },
    {
      status: 'Accepted',
      isCurrent: true,
      isDraft: true,
      meaning: 'An approved proposal whose specification text or implementation is not finished.',
    },
    {
      status: 'Superseded',
      isCurrent: false,
      isDraft: false,
      meaning: 'A proposal that a newer one replaced.',
    },
    {
      status: 'Rejected',
      isCurrent: false,
      isDraft: false,
      meaning: 'A proposal that the Core Maintainers declined.',
    },
    {
      status: 'Withdrawn',
      isCurrent: false,
      isDraft: false,
      meaning: 'A proposal that its author took back.',
    },
    {
      status: 'Dormant',
      isCurrent: false,
      isDraft: false,
      meaning: 'A proposal closed for lack of a sponsor, which one could still revive.',
    },
  ],
  cloudevents: [
    {
      status: 'Latest Release',
      isCurrent: true,
      isDraft: false,
      meaning: 'The newest release of a document, and the one in force.',
    },
    {
      status: 'Release',
      isCurrent: false,
      isDraft: false,
      meaning: 'An earlier release, out of force since a newer one came out.',
    },
    {
      status: 'Working Draft',
      isCurrent: true,
      isDraft: true,
      meaning: 'The text of the next release, which can change at any time.',
    },
    {
      status: 'Not versioned',
      isCurrent: true,
      isDraft: false,
      meaning: 'A document without releases, whose text on the main branch is the one in force.',
    },
  ],
  oci: [
    {
      status: 'Release',
      isCurrent: true,
      isDraft: false,
      meaning: 'A published release, in force only while it is the highest version.',
    },
    {
      status: 'Draft',
      isCurrent: true,
      isDraft: true,
      meaning:
        'Unreleased text on the main branch, called a draft by this server because OCI gives it no status.',
    },
  ],
  commonmark: [
    {
      status: 'Latest version',
      isCurrent: true,
      isDraft: false,
      meaning: 'The newest version of the specification, and the one in force.',
    },
    {
      status: 'Version',
      isCurrent: false,
      isDraft: false,
      meaning: 'An earlier version, out of force since a newer one came out.',
    },
  ],
  opentelemetry: [
    {
      status: 'Stable',
      isCurrent: true,
      isDraft: false,
      meaning: 'A finished specification document with backwards-compatibility guarantees.',
    },
    {
      status: 'Mixed',
      isCurrent: true,
      isDraft: false,
      meaning:
        'A specification document whose sections carry different maturity levels, some stable and some still in development.',
    },
    {
      status: 'Release Candidate',
      isCurrent: true,
      isDraft: false,
      meaning: 'A specification document frozen for final review before it becomes Stable.',
    },
    {
      status: 'Development',
      isCurrent: true,
      isDraft: true,
      meaning:
        'A specification document that is still being worked out and can change incompatibly.',
    },
    {
      status: 'Alpha',
      isCurrent: true,
      isDraft: true,
      meaning: 'An early specification document, still experimental and subject to major changes.',
    },
    {
      status: 'Deprecated',
      isCurrent: false,
      isDraft: false,
      meaning: 'A specification document OpenTelemetry no longer recommends for new use.',
    },
    {
      status: 'Not stated',
      isCurrent: true,
      isDraft: false,
      meaning:
        'A document with no single overall status line, including OTLP, which states its status per signal.',
    },
  ],
};

/** Every term the server knows, in the order the bodies and their terms are shown. */
export const STATUS_ROWS: readonly StatusRow[] = Object.entries(TERMS).flatMap(([body, terms]) =>
  terms.map(({ status, isCurrent, isDraft, meaning }) => ({
    body: body as BodyId,
    status,
    isCurrent,
    isDraft,
    meaning,
  })),
);

/**
 * What `status` says in `body`'s terms, whatever its case. Undefined for a term that isn't in the table: the caller then has no `isCurrent` to give, and must not choose one.
 */
export function statusRule(body: BodyId, status: string): StatusRule | undefined {
  const printed = normaliseText(status).toLowerCase();
  return TERMS[body].find(
    (term) => term.pattern?.test(printed) ?? term.status.toLowerCase() === printed,
  );
}

/**
 * @fileoverview Tells from a heading what a section is for, and from its first words whether the document marks it as information only.
 * @module src/services/sources/shared/section-roles
 */

import type { SectionRole } from '../../../domain/model.js';

/**
 * Tried in order, on the whole heading. A match on its beginning is wrong on real documents: OpenAPI has a "Reference Object", and WCAG a criterion "Change on Request".
 */
const ROLES: readonly (readonly [SectionRole, RegExp])[] = [
  [
    'toc',
    /^(?:(?:short|full|detailed|brief|quick|expanded|abbreviated) )?(?:table of )?contents$|^(?:list|table) of (?:figures|tables)$|^appendices$/i,
  ],
  [
    'references',
    /^(?:(?:(?:non[- ]?)?normative|informative|informational|other|additional|external|general|cited|selected)(?: and (?:informative|non[- ]?normative))? )?(?:references?|bibliography)(?: cited)?$|^citations$|^literature$/i,
  ],
  [
    'acknowledgements',
    /^(?:acknowledge?ments?(?: (?:and|of) .*)?|contributors?|contributors and .*|credits|participants .*|enabling funders|authors and .*acknowledge?ments?)$/i,
  ],
  [
    'boilerplate',
    /^(?:status of (?:(?:this|the) )?(?:memo|document)|(?:full )?copyright(?: notices?| statements?)?(?: (?:and|&) .*)?|licens(?:e|ing)|software licen[cs]e|intellectual property(?: rights)?(?: (?:statement|notice|considerations))?(?: and copyright statements?)?|disclaimer(?: of validity)?|(?:author|editor|chair|contributor|working group chair)s?'?s?'? address(?:es)?|notices?|note to readers|foreword|iesg note|working group information|expiration date|colophon)$/i,
  ],
  [
    'back-index',
    /^(?:index|indices|index of .*|terms index|terms defined (?:by|in) .*|(?:property|properties|idl|selectors?|at-rules?|values?|term) index)$/i,
  ],
  [
    // Two versions, not two algorithms: FIPS 186-5 has "Differences between EdDSA and HashEdDSA".
    'changes',
    /^(?:(?:summary|list|log) of )?(?:(?:significant|recent|major|minor|substantive|substantial|editorial|other|further) )?(?:changes?|differences(?! between (?!.*(?:\d[.-]\d|\brfc ?\d|\b(?:drafts?|earlier|editions?|previous|prior|releases?|revisions?|versions?)\b)))|modifications|additions(?: and changes)?|updates(?= (?:since|from))|corrections(?: and clarifications)?)(?: (?:since|from|between|in|to|made|introduced|relative|compared|for|that introduce|with|of) .*)?$|^(?:change ?logs?|revision history|document history|release history|history of changes|document revision history|version history|errat(?:a|um)|comparison with .*(?:\d[.-]\d|\brfc ?\d|\b(?:drafts?|earlier|editions?|previous|prior|releases?|revisions?|versions?)\b).*|new features in .*|appendix: change ?log)$/i,
  ],
];

/** "Non-normative information", "Non normative example". */
const NON_NORMATIVE =
  /^(?:(?:appendix|annex) )?(?:[A-Z\d.]+ )?non[- ]?normative\b(?! (?:and|or|portions)\b)/i;

/** What stands before the name of an appendix, with its mark: "Appendix A: Revision History", "Appendix A. (Informative) Acknowledgments" in SARIF, and "Appendix: Copyright and Licensing" in GraphQL. */
const PREFIX =
  /^(?:(?:appendix|annex)(?: [a-z](?: ?[.:–—-] ?| |$)|: ))?(?:\((non[- ]?normative|informative|normative)\) ?)?/i;

/** The longest heading that is one of these is far shorter. */
const MAX_LENGTH = 120;

/**
 * What a section is for, from its heading without the number. Undefined when the heading names a subject: the section then has its parent's role, or `body`.
 *
 * Case, a final `.` or `:`, the letter of an appendix, and a mark such as `(Non-Normative)` before or after it make no difference.
 */
export function sectionRole(heading: string): SectionRole | undefined {
  if (heading.length > MAX_LENGTH) return undefined;
  const plain = heading
    .replace(/\s+/g, ' ')
    .replace(/[‘’]/g, "'")
    .replace(PREFIX, '')
    .replace(/ ?\((?:non[- ]?normative|informative|normative)\)$/i, '')
    .replace(/[.:]+$/, '')
    .trim();
  return ROLES.find(([, pattern]) => pattern.test(plain))?.[0];
}

const SUFFIX = /\((non[- ]?normative|informative|normative)\)[.:]?$/i;
const INFORMATIVE =
  /^(?:this|the following) (?:(?:sub-?)?section|appendix|annex|guideline|clause|chapter)(?: and (?:all )?(?:of )?its (?:sub-?sections|appendices))?,? (?:is|are) (?:informative|non[- ]?normative|not (?:a )?normative)\b|^this section [^.]{1,200}\. it(?:['’]s| is) (?:informative|non[- ]?normative)\b|^the [^.]{1,100} in this section are (?:informative|non[- ]?normative)\b|^non-normative[.:]?$|^\((?:non[- ]?normative|informative)\) \S/i;
const NORMATIVE = /^this (?:section|appendix|annex|clause) is normative\b/i;

/** Whether a section says what conforming means. It isn't information only because the section around it is: DID Core has it under an introduction that is. */
export const isConformance = (heading: string) => /^conformance$/i.test(heading);

/** Whether a mark at the end or the beginning of a heading makes its section information only. Undefined when it has none. */
export function markedInformative(heading: string): boolean | undefined {
  if (NON_NORMATIVE.test(heading)) return true;
  const mark = (SUFFIX.exec(heading) ?? PREFIX.exec(heading))?.[1];
  return mark === undefined ? undefined : mark.toLowerCase() !== 'normative';
}

/** Whether a paragraph says that its section is information only: "This section is non-normative." Undefined when it says neither. Ask it of a section's first three blocks. */
export function statedInformative(paragraph: string): boolean | undefined {
  if (INFORMATIVE.test(paragraph)) return true;
  return NORMATIVE.test(paragraph) ? false : undefined;
}

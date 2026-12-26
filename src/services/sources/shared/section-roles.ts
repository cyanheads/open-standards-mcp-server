/**
 * @fileoverview Tells from a heading what a section is for, and from its first words whether the document marks it as information only.
 * @module src/services/sources/shared/section-roles
 */

import type { Block, SectionRole } from '../../../domain/model.js';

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
    /^(?:acknowledge?ments?(?: and .*| of (?:contributors|funders|funding|support))?|contributors?|contributors and .*|credits|participants .*|enabling funders|authors and .*acknowledge?ments?)$/i,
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

/** "Non-normative information", "B.1 Non normative text", "Variable header non normative example". */
const NON_NORMATIVE =
  /^(?:(?:appendix|annex) )?(?:[a-z\d][\d.]* )?non[- ]?normative\b(?! (?:and|or|portions)\b)|\bnon[- ]?normative examples?$/i;

/** What stands before the name of an appendix, with its mark: "Appendix A: Revision History", "Appendix A. (Informative) Acknowledgments" in SARIF, and "Appendix: Copyright and Licensing" in GraphQL. */
const PREFIX =
  /^(?:(?:appendix|annex)(?: [a-z](?: ?[.:–—-] ?| |$)|: ))?(?:\((non[- ]?normative|informative|normative)\) ?)?/i;

/** The longest heading that is one of these is far shorter. */
const MAX_LENGTH = 120;

/** Where a section stands in its document. */
interface SectionPlace {
  number?: string | undefined;
  /** The role that it has from the section around it. */
  parent?: SectionRole | undefined;
}

/** Headings of numbered sections that are about what they name, by how deep they stand among sections of text: "4.6.3 References" in RFC 822 is a header field, "2.6 Index" in IndexedDB belongs to an object store, and "4.4.2 Notice" in RFC 1459 is a command. "1.3 Normative References" and "1.4 Acknowledgments" are what they say. */
const SUBJECTS: readonly (readonly [depth: number, RegExp])[] = [
  [1, /^reference$/i],
  [2, /^(?:foreword|notices?|index|indices|terms? index|terms defined (?:by|in) .*)$/i],
  [3, /^(?:acknowledge?ments?|(?:external )?references)$/i],
];

function namesSubject(heading: string, { number = '', parent }: SectionPlace): boolean {
  // Elements of DITA 1.0 and eContracts, and attributes of XLIFF 2.1.
  if (/^(?:copyright|reference)$/.test(heading)) return true;
  if (parent !== 'body') return false;
  const isNumbered = /^(?:\d|[IVX]{2})/.test(number);
  const depth = isNumbered ? number.split('.').filter(Boolean).length : 1;
  return SUBJECTS.some(([least, pattern]) => depth >= least && pattern.test(heading));
}

/**
 * What a section is for, from its heading without the number. Undefined when the heading names a subject: the section then has its parent's role, or `body`.
 *
 * Case, a final `.` or `:`, the letter of an appendix, and a mark such as `(Non-Normative)` before or after it make no difference.
 */
export function sectionRole(heading: string, place: SectionPlace = {}): SectionRole | undefined {
  if (heading.length > MAX_LENGTH || namesSubject(heading, place)) return undefined;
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

/** What a paragraph calls the part of the document that it stands in. */
const PART = '(?:(?:sub-?)?section|appendix|annex|guideline|clause|chapter)';
const WHOLE_PART = `(?:this|the following|the contents? (?:in|of) this) (?:entire )?${PART}(?:['’]s (?:sub-?)?sections| and (?:all )?(?:of )?its (?:(?:sub-?)?sections|appendices))?,?`;
const START = '^[_(]?(?:note: |unless specified otherwise, )?';
const NOT_NORMATIVE = '(?:informative|non[- ]?normative)';

/** Each is said of the whole section. "This section defines informative response codes" isn't. */
const INFORMATIVE = new RegExp(
  [
    `${START}${WHOLE_PART} (?:is|are)(?: therefore)? (?:${NOT_NORMATIVE}|not (?:a )?normative)\\b`,
    `${START}this ${NOT_NORMATIVE} ${PART}\\b`,
    `${START}this ${PART} (?:is|contains|defines|gives|outlines|presents|provides|specifies)(?: are)? (?:(?:an?|the) )?(?:set of )?non[- ]?normative\\b`,
    `${START}this ${PART} (?:is|gives|presents|provides|specifies) an informative\\b`,
    `^this ${PART} [^.]{1,200}(?: and is(?: therefore)?|\\. it(?:['’]s| is)) ${NOT_NORMATIVE}\\b`,
    `^the [^.]{1,100} in this section are ${NOT_NORMATIVE}\\b`,
    `^non-normative[.:]?$|^\\(${NOT_NORMATIVE}\\)(?:[.:]?$| \\S)`,
  ].join('|'),
  'i',
);
const NORMATIVE = new RegExp(
  `${START}(?:${WHOLE_PART} (?:is|are) (?:a )?normative|this normative ${PART})\\b`,
  'i',
);

/** Whether a section says what conforming means. It isn't information only because the section around it is: DID Core has it under an introduction that is. */
export const isConformance = (heading: string) => /^conformance$/i.test(heading);

/** Whether a mark at the end or the beginning of a heading makes its section information only. Undefined when it has none. */
export function markedInformative(heading: string): boolean | undefined {
  if (NON_NORMATIVE.test(heading)) return true;
  const mark = (SUFFIX.exec(heading) ?? PREFIX.exec(heading))?.[1];
  return mark === undefined ? undefined : mark.toLowerCase() !== 'normative';
}

/** Whether a paragraph says that its section is information only: "This section is non-normative." Undefined when it says neither. Ask it of a section's first three blocks, as `saysInformative()` does. */
export function statedInformative(paragraph: string): boolean | undefined {
  if (INFORMATIVE.test(paragraph)) return true;
  return NORMATIVE.test(paragraph) ? false : undefined;
}

/** Whether a section says in one of its first three blocks that it is information only. Undefined when it says neither. */
export function saysInformative(blocks: readonly Pick<Block, 'text'>[]): boolean | undefined {
  for (const { text } of blocks.slice(0, 3)) {
    const stated = statedInformative(text);
    if (stated !== undefined) return stated;
  }
  return undefined;
}

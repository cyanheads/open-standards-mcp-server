/**
 * @fileoverview Tells a list of references from a section about references that is headed the same way.
 * @module src/domain/reference-sections
 */

import { findKeywords } from './keywords.js';
import type { ParsedDocument, ParsedSection } from './model.js';

const isReferences = (section: ParsedSection | undefined): section is ParsedSection =>
  section?.role === 'references';

/**
 * Gives a section that is headed "References" and states rules the role `body`, with the sections around it that have their role from the same heading.
 *
 * A bibliography has no requirement keyword in capitals. SAML Core § 5.4.2 "References" is about the references in a signature and has three, and JSON Schema has them under "External references".
 */
export function settleReferences(document: ParsedDocument): ParsedDocument {
  const { sections } = document;
  const byId = new Map(sections.map((section) => [section.id, section]));
  /** The section whose heading gave this one its role. */
  const headOf = (section: ParsedSection): string => {
    let head = section;
    for (;;) {
      const above = head.parent === undefined ? undefined : byId.get(head.parent);
      if (!isReferences(above)) return head.id;
      head = above;
    }
  };
  const hasRule = ({ blocks }: ParsedSection) =>
    blocks.some(({ text }) => findKeywords(text).some(({ upper }) => upper));
  const ruled = new Set(sections.filter(isReferences).filter(hasRule).map(headOf));
  if (ruled.size === 0) return document;
  return {
    ...document,
    sections: sections.map((section) =>
      isReferences(section) && ruled.has(headOf(section)) ? { ...section, role: 'body' } : section,
    ),
  };
}

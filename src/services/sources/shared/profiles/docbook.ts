/**
 * @fileoverview The markup of DocBook's XSL style sheets: UBL, XLIFF 2, and DocBook itself.
 * @module src/services/sources/shared/profiles/docbook
 */

import type { Meaning, Profile } from '../html-reader.js';
import type { HtmlElement } from '../html-walk.js';
import { DATE, numberedSection } from './word-export.js';

const BLOCK: Meaning = { as: 'block' };
const BOX = { as: 'block', region: 'box' } as const;
const NOTE: Meaning = { ...BOX, note: true, informative: true };
/** A box that can hold rules: "Unless specified otherwise, any Merger is deemed to have the same feature-set as the respective Extractor." */
const WARNING: Meaning = { ...BOX, note: true, informative: false, label: 'warning' };
const EXAMPLE: Meaning = { ...BOX, informative: true, label: 'example' };
const CONTENTS: Meaning = { as: 'block', region: 'contents' };
const CONTENTS_LIST: Meaning = { as: 'ul' };
const CONTENTS_LINE: Meaning = { as: 'li' };

function boxOf(element: HtmlElement): Meaning | undefined {
  if (element.has('note') || element.has('tip')) return NOTE;
  if (element.has('warning') || element.has('caution') || element.has('important')) return WARNING;
  if (element.has('example')) return EXAMPLE;
  return element.has('toc') ? CONTENTS : undefined;
}

const isInContents = (element: HtmlElement) =>
  element.closest((around) => around.has('toc')) !== undefined;

function meaningOf(element: HtmlElement): Meaning | undefined {
  switch (element.tag) {
    // An indented paragraph, which can be a rule: UBL's "[IND1] All UBL instance documents MUST validate to a corresponding schema."
    case 'blockquote':
      return BLOCK;
    case 'div':
      return boxOf(element);
    case 'dl':
      return isInContents(element) ? CONTENTS_LIST : undefined;
    case 'dt':
      return isInContents(element) ? CONTENTS_LINE : undefined;
    // Holds the lines below the one before it.
    case 'dd':
      return isInContents(element) ? CONTENTS_LINE : undefined;
    default:
      return;
  }
}

export const docbook: Profile = {
  element: meaningOf,
  heading(printed) {
    const { documentTitle, level, number, region, text } = printed;
    if (region === 'box' || DATE.test(text)) return { as: 'paragraph' };
    if (number === undefined && level === 1 && documentTitle === undefined) return { as: 'title' };
    const section = numberedSection(printed);
    return section.as === 'section' && region === 'contents'
      ? { ...section, level: 1, role: 'toc' }
      : section;
  },
};

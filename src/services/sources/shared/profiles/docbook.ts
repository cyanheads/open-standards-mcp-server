/**
 * @fileoverview The markup of DocBook's XSL style sheets: UBL, XLIFF 2, and DocBook itself.
 * @module src/services/sources/shared/profiles/docbook
 */

import type { Meaning, Profile } from '../html-reader.js';
import type { HtmlElement } from '../html-walk.js';
import { DATE, numberedSection } from './word-export.js';

const NOTE: Meaning = { as: 'block', note: true, informative: true };
/** XLIFF, the one that has them, says that its warnings are information only. */
const WARNING: Meaning = { ...NOTE, label: 'warning' };
const CAUTION: Meaning = { ...WARNING, informative: false };
const EXAMPLE: Meaning = { as: 'block', informative: true, label: 'example' };
const CONTENTS: Meaning = { as: 'block', region: 'contents' };
const CONTENTS_LIST: Meaning = { as: 'ul' };
const CONTENTS_LINE: Meaning = { as: 'li' };

function boxOf(element: HtmlElement): Meaning | undefined {
  if (element.has('note') || element.has('tip')) return NOTE;
  if (element.has('warning')) return WARNING;
  if (element.has('caution') || element.has('important')) return CAUTION;
  if (element.has('example')) return EXAMPLE;
  return element.has('toc') ? CONTENTS : undefined;
}

const isInContents = (element: HtmlElement) =>
  element.closest((around) => around.has('toc')) !== undefined;

function meaningOf(element: HtmlElement): Meaning | undefined {
  switch (element.tag) {
    case 'div':
      return boxOf(element);
    case 'dl':
      return isInContents(element) ? CONTENTS_LIST : undefined;
    case 'dt':
      return isInContents(element) ? CONTENTS_LINE : undefined;
    default:
      return;
  }
}

export const docbook: Profile = {
  element: meaningOf,
  heading(printed) {
    const { documentTitle, level, number, region, text } = printed;
    if (DATE.test(text)) return { as: 'paragraph' };
    if (level === 1 && documentTitle === undefined) return { as: 'title' };
    const section = numberedSection(printed);
    if (section.as !== 'section') return section;
    if (region === 'contents') return { ...section, level: 1, role: 'toc' };
    // The title is the `h1`. The sections of an appendix can be numbered from 1, and the references have no number.
    const own = number?.split('.').length ?? 1;
    return { ...section, level: Math.max(own, level - 1) };
  },
};

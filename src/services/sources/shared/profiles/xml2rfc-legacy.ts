/**
 * @fileoverview The markup of xml2rfc before 2.35: version 1 in the older OpenID specifications and JSON Schema draft-01, and version 2 in others of OpenID and JSON Schema draft-04 to 2019-09.
 * @module src/services/sources/shared/profiles/xml2rfc-legacy
 */

import {
  type HeadingMeaning,
  headingSlug,
  type Meaning,
  type PrintedHeading,
  type Profile,
} from '../html-reader.js';
import { generatorOf, type HtmlElement } from '../html-walk.js';
import { xml2rfc } from './xml2rfc.js';

const SKIP: Meaning = { as: 'skip' };
const BLOCK: Meaning = { as: 'block' };
const TITLE: Meaning = { as: 'heading', level: 1 };
const TERM: Meaning = { as: 'dt' };
const DESCRIPTION: Meaning = { as: 'dd' };
const DEFINITIONS: Meaning = { as: 'dl', holds: 'definitions' };

/** Version 1 lays out its references as a table with a width and no padding, and version 2 as one without attributes. A table of data has a class in both. */
const holdsReferences = ({ attributes }: HtmlElement) =>
  attributes.size === 0 ||
  (attributes.has('width') && !attributes.has('cellpadding') && !attributes.has('class'));

function tableOf(table: HtmlElement): Meaning | undefined {
  // The button that leads back to the table of contents, named `bug` until version 1.31.
  if (table.has('TOCbug') || table.has('bug')) return SKIP;
  const isLayout = table.attributes.get('summary') === 'layout' || table.has('header');
  // Version 1 sets the caption of a table or figure under it, in a table of its own.
  const isCaption = table.attributes.get('align') === 'center' && !table.attributes.has('class');
  if (isLayout || isCaption) return BLOCK;
  return holdsReferences(table) ? DEFINITIONS : undefined;
}

/** In a list of references, a cell with a label or with the reference it stands for. */
function cellOf(cell: HtmlElement): Meaning | undefined {
  const table = cell.closest(({ tag }) => tag === 'table');
  if (table === undefined || !holdsReferences(table)) return undefined;
  return cell.has('reference') || cell.attributes.has('valign') ? TERM : DESCRIPTION;
}

function meaningOf(element: HtmlElement): Meaning | undefined {
  switch (element.tag) {
    case 'span':
      // The style sheet hides every `span` in such a link: a tooltip and the brackets around it.
      if (element.closest(({ tag }) => tag === 'a')?.has('info')) return SKIP;
      if (element.has('hidden')) return SKIP;
      if (element.has('title')) return TITLE;
      return element.has('vcardline') ? BLOCK : undefined;
    case 'table':
      return tableOf(element);
    case 'td':
      return cellOf(element);
    default:
      return undefined;
  }
}

/** Fragments the tool made up. An author's own name for a section stays when its number changes. */
const GENERATED = /^(?:rfc\.|anchor\d+$)/;

/** All sections open at one tag, whatever their depth, so that only the number tells it. */
function sectionOf({ heading, ids, number }: PrintedHeading): HeadingMeaning {
  return {
    as: 'section',
    id: number ?? headingSlug(heading),
    anchor:
      ids.findLast((id) => !GENERATED.test(id)) ??
      ids.find((id) => id.startsWith('rfc.')) ??
      ids[0],
    level: number?.split('.').length ?? 1,
  };
}

/** The title is the only `h1`, and sections open at `h3`. */
const version1: Profile = {
  element: meaningOf,
  heading: (heading) => (heading.level === 1 ? { as: 'title' } : sectionOf(heading)),
};

/** Sections open at `h1`, and the title is a paragraph. */
const version2: Profile = { element: meaningOf, heading: sectionOf };

/** The profile of a page that any version of xml2rfc made. Undefined for a page that names another tool or none. */
export function xml2rfcProfile(html: string): Profile | undefined {
  const tool = generatorOf(html) ?? '';
  if (/^xml2rfc v1\b/.test(tool)) return version1;
  // Version 3 could still write the markup of version 2, and then it names itself this way: `xml2rfc version 3.9.0`.
  if (/^xml2rfc version \d/.test(tool)) return version2;
  return /^xml2rfc \d/.test(tool) ? xml2rfc : undefined;
}

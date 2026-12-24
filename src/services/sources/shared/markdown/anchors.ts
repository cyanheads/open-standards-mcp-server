/**
 * @fileoverview The fragments that two sites give to the headings of a Markdown file, computed from the headings' visible text.
 * @module src/services/sources/shared/markdown/anchors
 */

/** `github` for files that people open on github.com, and `mcp-site` for modelcontextprotocol.io. */
export type AnchorStyle = 'github' | 'mcp-site';

const OPENS = '(^|[\\s([{\\u2014-])';
const OPENING_SINGLE = new RegExp(`${OPENS}'`, 'g');
const OPENING_DOUBLE = new RegExp(`${OPENS}"`, 'g');

/** The site's own typography, which runs before its slugs: curly quotes, an ellipsis, and a dash. */
const typeset = (text: string) =>
  text
    .replace(OPENING_SINGLE, '$1‘')
    .replace(/'/g, '’')
    .replace(OPENING_DOUBLE, '$1“')
    .replace(/"/g, '”')
    .replace(/---?/g, '—')
    .replace(/\.\.\./g, '…');

const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}|\u200D|\uFE0E|\uFE0F/gu;

/** The anchor of a heading on modelcontextprotocol.io, before a repeat gets its number. */
function siteSlug(text: string): string {
  const joined = typeset(text).toLowerCase().trim().replace(/\s+/g, '-').toWellFormed();
  const dashed = encodeURIComponent(joined)
    .replace(/[^A-Za-z0-9%_]+/g, '-')
    .replace(/^-|-$/g, '');
  return decodeURIComponent(dashed)
    .replace(/[?,;:!'"()[\]{}]/g, '')
    .replace(EMOJI, '');
}

/** The anchor of a heading on github.com, before a repeat gets its number. */
export const githubSlug = (text: string): string =>
  text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replace(/ /g, '-');

/** Later uses of a slug in a page add `-2`, `-3`. */
function siteAnchors(): (text: string) => string {
  const uses = new Map<string, number>();
  return (text) => {
    const slug = siteSlug(text);
    const use = (uses.get(slug) ?? 0) + 1;
    uses.set(slug, use);
    return use > 1 ? `${slug}-${use}` : slug;
  };
}

/** Later uses add `-1`, `-2`, and skip a slug that a heading has already taken. */
function githubAnchors(): (text: string) => string {
  const uses = new Map<string, number>();
  return (text) => {
    const slug = githubSlug(text);
    let use = uses.get(slug);
    let anchor = slug;
    while (use !== undefined && uses.has(anchor)) anchor = `${slug}-${++use}`;
    uses.set(slug, use ?? 0);
    if (anchor !== slug) uses.set(anchor, 0);
    return anchor;
  };
}

/** Gives the headings of one page their anchors. Call it once for each heading, in order. */
export const anchorsOf = (style: AnchorStyle): ((heading: string) => string) =>
  style === 'github' ? githubAnchors() : siteAnchors();

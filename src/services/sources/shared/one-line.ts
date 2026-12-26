/**
 * @fileoverview A publisher's words as one line of plain text.
 * @module src/services/sources/shared/one-line
 */

/** Any run of white space becomes one space, and none is left at either end. */
export const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

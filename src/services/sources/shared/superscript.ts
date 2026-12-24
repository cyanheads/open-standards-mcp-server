/**
 * @fileoverview Keeps the meaning of a raised number when a page's markup is dropped: 10³ is `10^3` in plain text, not `103`.
 * @module src/services/sources/shared/superscript
 */

/**
 * What to write for the raised text that follows `before`.
 *
 * Text that starts with a digit, a sign, or a variable of one letter, directly after a letter, digit, or closing bracket, is a power: `^62`, or `^(-57)` when it holds anything besides letters and digits. Any other raised text is returned as it is, as in `1st` and `Bluetooth®`. The operator and its brackets are the only characters a reader adds to a publisher's text.
 *
 * @param operator `**` on ECMAScript's pages, which write it themselves. There, words raised over a number are its exponent too, as in 2 to the power of `bits - 1`.
 */
export function superscript(before: string, raised: string, operator: '^' | '**' = '^'): string {
  const text = raised.trim();
  const isExponent =
    /^[-−+]?(?:\d|[a-z](?![\p{L}\p{N}_]))/iu.test(text) && /[\p{L}\p{N})\]]\p{Cf}*$/u.test(before);
  const isOverNumber =
    operator === '**' && /[\p{L}\p{N}]/u.test(text) && /\p{N}\p{Cf}*$/u.test(before);
  if ((!isExponent && !isOverNumber) || /^(?:st|nd|rd|th)$/i.test(text)) return raised;
  return operator + (/^[\p{L}\p{N}]+$/u.test(text) ? text : `(${text})`);
}

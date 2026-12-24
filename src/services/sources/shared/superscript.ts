/**
 * @fileoverview Keeps the meaning of a raised number when a page's markup is dropped: 10³ is `10^3` in plain text, not `103`.
 * @module src/services/sources/shared/superscript
 */

/** A number that is no part of a name, as `T2` and `RFC2109` are. */
const LONE_NUMBER = /(?:^|[^\p{L}\p{N}_#])(?:0x[\da-f]+|\p{N}+)\p{Cf}*$/iu;

/**
 * What to write for the raised text that follows `before`.
 *
 * Text that starts with a digit, a sign, or a variable of one letter, directly after a letter, digit, or closing bracket, is a power: `^62`, or `^(-57)` when it holds anything besides letters and digits. So are words over a number that stands alone, as in 2 to the power of `bits - 1`. Any other raised text is returned as it is, as in `1st`, `Bluetooth®`, and a mark such as `[4]`. The operator and its brackets are the only characters a reader adds to a publisher's text.
 *
 * @param operator `**` on ECMAScript's pages, which write it themselves.
 */
export function superscript(before: string, raised: string, operator: '^' | '**' = '^'): string {
  const text = raised.trim();
  const isExponent =
    /^[-−+]?(?:\d|[a-z](?![\p{L}\p{N}_]))/iu.test(text) && /[\p{L}\p{N})\]]\p{Cf}*$/u.test(before);
  const isOverNumber = /^[^[]*[\p{L}\p{N}]/u.test(text) && LONE_NUMBER.test(before);
  if ((!isExponent && !isOverNumber) || /^(?:st|nd|rd|th|tm)$/i.test(text)) return raised;
  // A bracket that opens in it can close in the next piece of a printed line.
  return operator + (/^(?:[\p{L}\p{N}]+|\([^()]*\)?)$/u.test(text) ? text : `(${text})`);
}

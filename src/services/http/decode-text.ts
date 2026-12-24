/**
 * @fileoverview Bytes from a publisher to text, by the character set they are really in.
 * @module src/services/http/decode-text
 */

/**
 * Strict UTF-8. When the bytes aren't that: UTF-8 anyway behind a byte order mark, then the first character set that `declarations` name and the runtime knows, then Windows-1252.
 *
 * `declarations` are texts that can hold a `charset=`, in the order they count: a `Content-Type`, the start of an HTML page.
 */
export function decodeText(bytes: Uint8Array, declarations: readonly string[]): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    const isMarked = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
    const decoder = isMarked ? new TextDecoder('utf-8') : declaredDecoder(declarations);
    const text = decoder.decode(bytes);
    return decoder.encoding === 'windows-1252' ? withPunctuation(text) : text;
  }
}

function declaredDecoder(declarations: readonly string[]): TextDecoder {
  for (const declaration of declarations) {
    const charset = /charset\s*=\s*["']?([\w.:-]+)/i.exec(declaration)?.[1];
    if (charset === undefined) continue;
    try {
      return new TextDecoder(charset);
    } catch {
      // Not a name the encoding standard has.
    }
  }
  return new TextDecoder('windows-1252');
}

/** Bytes 0x80 to 0x9F in Windows-1252. The five it leaves unassigned stay control characters. */
const WINDOWS_PUNCTUATION = [
  0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152,
  0x8d, 0x17d, 0x8f, 0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122,
  0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178,
];

/** Node 24.0 decodes Windows-1252 as Latin-1, which turns dashes and quotation marks into control characters. Text that was decoded well has none to replace. */
function withPunctuation(text: string): string {
  return text.replace(/[\x80-\x9f]/g, (control) =>
    String.fromCodePoint(WINDOWS_PUNCTUATION[control.charCodeAt(0) - 0x80] ?? 0xfffd),
  );
}

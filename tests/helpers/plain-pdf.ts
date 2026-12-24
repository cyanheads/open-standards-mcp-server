/**
 * @fileoverview Writes small PDFs without tags, whose text has a size and a font, for limits that no publisher's file shows: how far a number may stand from the edge, or how many lines may be missing.
 * @module tests/helpers/plain-pdf
 */

const FONTS = { bold: 'Helvetica-Bold', code: 'Courier', text: 'Helvetica' } as const;

/** A piece of text on a page of 612 by 792 points. */
export interface PlainText {
  /** Absent: `text`. */
  font?: keyof typeof FONTS;
  /** Absent: 10 points. */
  size?: number;
  text: string;
  /** Absent: 72 points from the left. */
  x?: number;
  y: number;
}

/** The bytes of a file. Text is in the standard fonts, and in Latin-1. */
export function plainPdf(pages: readonly (readonly PlainText[])[]): Uint8Array {
  const fonts = Object.entries(FONTS);
  /** The first page, after the catalog, the list of pages, and the fonts. */
  const first = 3 + fonts.length;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${first + 2 * i} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    ...fonts.map(
      ([, name]) =>
        `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`,
    ),
    ...pages.flatMap((texts, i) => {
      const stream = texts
        .map(({ font = 'text', size = 10, text, x = 72, y }) => {
          const shown = text.replace(/[\\()]/g, '\\$&');
          return `BT /${font} ${size} Tf ${x} ${y} Td (${shown}) Tj ET`;
        })
        .join('\n');
      const resources = fonts.map(([font], at) => `/${font} ${3 + at} 0 R`).join(' ');
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${first + 2 * i + 1} 0 R /Resources << /Font << ${resources} >> >> >>`,
        `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      ];
    }),
  ];
  let file = '%PDF-1.7\n';
  const offsets: number[] = [];
  for (const [i, body] of objects.entries()) {
    offsets.push(file.length);
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
  }
  const start = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) file += `${String(offset).padStart(10, '0')} 00000 n \n`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(file, 'latin1'));
}

/**
 * @fileoverview Which pages have invisible text and no other, as those of a scan do. The pages are made here from the operators of the PDF format, but for one of SP 800-16.
 * @module tests/services/sources/shared/pdf/hidden-text.test
 */

import { getDocumentProxy } from 'unpdf';
import { describe, expect, it } from 'vitest';
import { hasOnlyHiddenText } from '../../../../../src/services/sources/shared/pdf/hidden-text.js';
import { fixtureBytes } from '../../../../helpers/fixtures.js';

/** A file of one page that draws `content`. `/Form` stands for a drawing of its own that draws `form`. */
function pageThatDraws(content: string, form = ''): Uint8Array {
  const stream = (dictionary: string, text: string) =>
    `<< ${dictionary} /Length ${text.length} >>\nstream\n${text}\nendstream`;
  const resources = '/Resources << /Font << /F1 5 0 R >> /XObject << /Form 6 0 R >> >>';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R ${resources} >>`,
    stream('', content),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    stream(`/Type /XObject /Subtype /Form /BBox [0 0 612 792] ${resources}`, form),
  ];
  let file = '%PDF-1.7\n';
  const offsets = objects.map((body, i) => {
    const offset = file.length;
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  const start = file.length;
  file += `xref\n0 7\n0000000000 65535 f \n${offsets.join('')}`;
  file += `trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
  return new TextEncoder().encode(file);
}

/** What the function says of each page of a file. */
async function areHidden(bytes: Uint8Array): Promise<boolean[]> {
  const document = await getDocumentProxy(bytes, { verbosity: 0 });
  const found: boolean[] = [];
  for (let number = 1; number <= document.numPages; number++) {
    found.push(await hasOnlyHiddenText(await document.getPage(number)));
  }
  await document.loadingTask.destroy();
  return found;
}

const isHidden = async (content: string, form?: string) =>
  (await areHidden(pageThatDraws(content, form)))[0];

/** Text drawn in one of the modes of the format. 3 draws nothing. */
const text = (mode: number | undefined, show = '(Some words) Tj') =>
  `BT /F1 12 Tf ${mode === undefined ? '' : `${mode} Tr`} 72 700 Td ${show} ET\n`;

describe('hasOnlyHiddenText', () => {
  it('finds the pages of a scan, and none that is typeset', async () => {
    expect(await areHidden(fixtureBytes('nist/sp800-16.pdf'))).toEqual([true, true]);
    expect(await areHidden(fixtureBytes('pdf/untagged/wss-soap-1.0.pdf'))).toEqual([false]);
  });

  it('knows only the mode that draws nothing', async () => {
    expect(await isHidden(text(3))).toBe(true);
    // Filled, outlined, and used as a mask.
    for (const mode of [undefined, 0, 1, 2, 7]) expect(await isHidden(text(mode))).toBe(false);
  });

  it('knows every way to show a text', async () => {
    const ways = ['[(Some) -250 (words)] TJ', "(Some words) '", '0 0 (Some words) "'];
    for (const way of ways) {
      expect(await isHidden(text(3, way))).toBe(true);
      expect(await isHidden(text(0, way))).toBe(false);
    }
  });

  it('is content with any text that shows, before or after the invisible one', async () => {
    expect(await isHidden(text(3) + text(3))).toBe(true);
    expect(await isHidden(text(3) + text(0))).toBe(false);
    expect(await isHidden(text(0) + text(3))).toBe(false);
  });

  it('is false for a page without text', async () => {
    expect(await isHidden('')).toBe(false);
    expect(await isHidden('72 72 200 200 re f 3 Tr')).toBe(false);
  });

  it('goes back to the mode that was saved', async () => {
    // The mode is that of the text around it, unless the text has its own.
    expect(await isHidden(`q 3 Tr Q ${text(undefined)}`)).toBe(false);
    expect(await isHidden(`3 Tr q 0 Tr Q ${text(undefined)}`)).toBe(true);
    expect(await isHidden(`3 Tr q 0 Tr q 1 Tr Q Q ${text(undefined)}`)).toBe(true);
    expect(await isHidden(`3 Tr q ${text(undefined)} Q`)).toBe(true);
  });

  it('looks into a drawing that the page puts in', async () => {
    expect(await isHidden('/Form Do', text(3))).toBe(true);
    expect(await isHidden('/Form Do', text(0))).toBe(false);
    expect(await isHidden('3 Tr /Form Do', text(undefined))).toBe(true);
  });

  // A drawing's mode ends with it, so the page's own text shows.
  it('goes back to the mode of the page after a drawing', async () => {
    expect(await isHidden(`/Form Do ${text(undefined)}`, text(3))).toBe(false);
    expect(await isHidden(`3 Tr /Form Do ${text(undefined)}`, '0 Tr')).toBe(true);
  });
});

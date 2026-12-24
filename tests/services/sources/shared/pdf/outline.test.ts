/**
 * @fileoverview The outline of small files that hold every kind of place an entry can lead to.
 * @module tests/services/sources/shared/pdf/outline.test
 */

import { getDocumentProxy } from 'unpdf';
import { describe, expect, it } from 'vitest';
import {
  type OutlineEntry,
  readOutline,
} from '../../../../../src/services/sources/shared/pdf/outline.js';
import { type SmallEntry, smallPdf } from '../../../../helpers/small-pdf.js';

const page = [{ tag: 'P', text: 'Hello.', y: 700 }];

async function read(
  outline: readonly SmallEntry[],
  names?: Record<string, string>,
): Promise<OutlineEntry[]> {
  const bytes = smallPdf({ outline, pages: [page, page, page], ...(names && { names }) });
  const document = await getDocumentProxy(bytes, { verbosity: 0 });
  const entries = await readOutline(document);
  await document.loadingTask.destroy();
  return entries;
}

describe('readOutline', () => {
  it('gives the page and the height of a place, whichever way it is written', async () => {
    const entries = await read(
      [
        { dest: '[{2} /XYZ 72 709 0]', title: '1 Purpose' },
        { dest: '[{3} /FitH 636]', title: '2 Authority' },
        { dest: '[{3} /Fit]', title: '3 Introduction' },
        { dest: '[{1} /XYZ null null null]', title: '4 Definitions' },
        { dest: '[1 /XYZ 72 500 0]', title: '5 By index' },
        { dest: '(section.6)', title: '6 By name' },
      ],
      { 'section.6': '[{2} /XYZ 72 138 0]' },
    );
    expect(entries).toEqual([
      { height: 709, page: 2, title: '1 Purpose' },
      { height: 636, page: 3, title: '2 Authority' },
      { page: 3, title: '3 Introduction' },
      { page: 1, title: '4 Definitions' },
      { height: 500, page: 2, title: '5 By index' },
      { height: 138, page: 2, title: '6 By name' },
    ]);
  });

  it('names the enclosing entry by its place in the list, in the order shown', async () => {
    const dest = '[{1} /Fit]';
    const entries = await read([
      {
        dest,
        items: [
          { dest, items: [{ dest, title: '1.1.1' }], title: '1.1' },
          { dest, title: '1.2' },
        ],
        title: '1',
      },
      { dest, items: [{ dest, title: '2.1' }], title: '2' },
    ]);
    expect(entries.map(({ parent, title }) => [title, parent])).toEqual([
      ['1', undefined],
      ['1.1', 0],
      ['1.1.1', 1],
      ['1.2', 0],
      ['2', undefined],
      ['2.1', 4],
    ]);
  });

  it('leaves out an entry that leads nowhere, and gives what is under it to the entry above', async () => {
    const dest = '[{1} /Fit]';
    const entries = await read([
      {
        dest,
        items: [
          { items: [{ dest, title: 'Under a title alone' }], title: 'No place' },
          { dest: '[{9} /Fit]', title: 'A page that was taken out' },
          { dest: '(unknown)', title: 'A name nobody has' },
          { dest, items: [{ dest, title: 'Under no title' }], title: ' ' },
        ],
        title: 'Top',
      },
    ]);
    expect(entries).toEqual([
      { page: 1, title: 'Top' },
      { page: 1, parent: 0, title: 'Under a title alone' },
      { page: 1, parent: 0, title: 'Under no title' },
    ]);
  });

  it('writes a title on one line, without control characters', async () => {
    const title = `4.1\r\n Physical${String.fromCodePoint(0)}\tSecurity `;
    expect(await read([{ dest: '[{1} /Fit]', title }])).toEqual([
      { page: 1, title: '4.1 Physical Security' },
    ]);
  });

  it('is empty for a file without an outline', async () => {
    expect(await read([])).toEqual([]);
  });
});

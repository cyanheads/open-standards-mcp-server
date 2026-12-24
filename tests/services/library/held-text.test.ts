/**
 * @fileoverview Which addresses are settled by a text of which only some pages were read: what is on them, and what can be on another page as well.
 * @module tests/services/library/held-text.test
 */

import { describe, expect, it } from 'vitest';
import type { Locator, ParsedDocument } from '../../../src/domain/model.js';
import { hasAll, hasSome, hold, isComplete } from '../../../src/services/library/held-text.js';
import { at, section, textOf, unnumbered } from '../catalog/catalog-world.js';

const RFC = { id: 'X', published: '2020-01-01' };

const document = (more: Partial<ParsedDocument> = {}) =>
  textOf(RFC, at(0), {
    partial: true,
    sections: [
      section('1', 'One.', { heading: 'Scope', anchor: 'scope' }),
      section('1.1', 'Under one.', {
        heading: 'Terms',
        blocks: [
          {
            kind: 'paragraph',
            text: 'Example 1',
            ids: ['example-1'],
            requirements: [{ id: 'X-1', text: 'Example 1' }],
          },
        ],
      }),
    ],
    ...more,
  });

const number = (value: string): Locator => ({ kind: 'number', value });
const heading = (value: string): Locator => ({ kind: 'text', value });

/** What a held text says of itself. */
const verdict = (addresses: Locator[], more?: Partial<ParsedDocument>) => {
  const held = hold({ document: document(more) }, addresses, undefined);
  return {
    missing: held.missing,
    unsettled: held.unsettled,
    hasAll: hasAll(held),
    hasSome: hasSome(held),
    isComplete: isComplete(held),
  };
};

describe('hold()', () => {
  it('needs nothing more of a whole text, whatever it lacks', () => {
    expect(verdict([number('9')], { partial: false })).toEqual({
      missing: [],
      unsettled: [],
      hasAll: true,
      hasSome: true,
      isComplete: true,
    });
  });

  it('never takes some pages for a whole document that was asked for', () => {
    expect(verdict([])).toEqual({
      missing: [],
      unsettled: [],
      hasAll: false,
      hasSome: false,
      isComplete: false,
    });
  });

  it.each<[Locator]>([
    [number('1.1')],
    [{ kind: 'anchor', value: 'scope' }],
    [{ kind: 'requirement', value: 'X-1' }],
  ])('is settled by an address that names one place: %o', (address) => {
    expect(verdict([address])).toEqual({
      missing: [],
      unsettled: [],
      hasAll: true,
      hasSome: true,
      isComplete: true,
    });
  });

  it('is not settled by a heading, which another page can have too', () => {
    const terms = heading('Terms');
    expect(verdict([number('1'), terms])).toEqual({
      missing: [],
      unsettled: [terms],
      hasAll: true,
      hasSome: true,
      isComplete: false,
    });
  });

  it('names what it lacks, and is still of use for the rest', () => {
    const nine = number('9');
    expect(verdict([number('1'), nine])).toEqual({
      missing: [nine],
      unsettled: [nine],
      hasAll: false,
      hasSome: true,
      isComplete: false,
    });
    expect(verdict([nine]).hasSome).toBe(false);
  });
});

describe('hold() over a document kept as several files', () => {
  const files = {
    sections: [
      unnumbered('server/tools', 'Tools.', { heading: 'Tools' }),
      section('server/tools#names', 'Names.', { heading: 'Tool names', number: '1' }),
    ],
  };

  it('is settled by the name of a file or of a place in it, and not by a number that each file has', () => {
    const file = heading('server/tools');
    const place: Locator = { kind: 'anchor', value: '#server/tools#names' };
    const one = number('1');
    const got = verdict([file, { kind: 'anchor', value: 'server/tools#names' }, one], files);
    expect(got).toMatchObject({ missing: [], unsettled: [one], isComplete: false });
    expect(verdict([place], files).unsettled).toEqual([]);
  });

  it('is settled by a short name when every file of that name was read', () => {
    const page = (id: string) => ({ id, path: `${id}.mdx` });
    const wanted: Locator[] = [heading('tools'), { kind: 'anchor', value: 'tools#names' }];
    const unsettled = (...ids: string[]) =>
      hold({ document: document(files) }, wanted, ids.map(page)).unsettled;
    expect(unsettled('server/tools', 'server/prompts')).toEqual([]);
    expect(unsettled('server/tools', 'client/tools')).toEqual(wanted);
  });

  it('knows a file by a name it had before', () => {
    const former = heading('concepts/tools');
    const pages = [{ id: 'server/tools', path: 'server/tools.mdx', was: ['concepts/tools'] }];
    const text = { document: document(files) };
    expect(hold(text, [former], undefined).missing).toEqual([former]);
    expect(hold(text, [former], pages).missing).toEqual([]);
  });
});

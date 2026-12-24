/**
 * @fileoverview The errata of documents: which publishers' lists are waited for, what is said when one can't be read, and the section that each erratum belongs to.
 * @module tests/services/library/document-errata.test
 */

import '../../mcp-server/tools/tool-env.js';
import { describe, expect, it } from 'vitest';
import { indexAddresses } from '../../../src/domain/address.js';
import type { Erratum } from '../../../src/domain/model.js';
import {
  type DocumentErrata,
  isAccepted,
  placeErrata,
  readErrata,
} from '../../../src/services/library/document-errata.js';
import { getServices } from '../../../src/services/services.js';
import { type FakeLists, listed, section, startTools } from '../../mcp-server/tools/tool-world.js';

const erratum = (entryId: string, id: string, sections: string[] = []): Erratum => ({
  id,
  entryId,
  sections,
  status: 'verified',
  url: `https://errata.test/${id}`,
});

/** Two bodies with errata, and one without. The IETF keeps its list for RFCs alone. */
const LISTS = (): FakeLists => ({
  'ietf-rfc': {
    bodies: ['ietf'],
    ids: /^RFC/,
    entries: [listed('ietf', 'RFC1', 'One'), listed('ietf', 'RFC2', 'Two')],
    errata: {
      ids: /^RFC/,
      // Not in the order of their ids: this is the order they were reported in.
      list: [erratum('RFC1', '30'), erratum('RFC2', '20'), erratum('RFC1', '10')],
    },
  },
  'ietf-draft': {
    bodies: ['ietf'],
    ids: /^draft-/,
    entries: [listed('ietf', 'draft-a-b', 'A Draft')],
  },
  oasis: {
    bodies: ['oasis'],
    entries: [listed('oasis', 'SAML-CORE-2.0', 'SAML Core')],
    errata: { list: [erratum('SAML-CORE-2.0', 'E1')] },
  },
  w3c: { bodies: ['w3c'], entries: [listed('w3c', 'WCAG22', 'WCAG 2.2')] },
});

const caller = (ms = 1000, signal = new AbortController().signal) => ({
  signal,
  deadlineAt: Date.now() + ms,
  priority: 'call' as const,
});

/** The entries of a world whose lists of documents are stored, and its lists of errata are not. */
async function entriesOf(lists: FakeLists, ...ids: string[]) {
  const world = await startTools(lists);
  const { catalog } = getServices();
  await catalog.load({ gives: 'entries' }, caller());
  world.asked.length = 0;
  const entries = ids.map((id) => {
    const entry = catalog.entry(id);
    if (!entry) throw new Error(`No list has ${id}.`);
    return entry;
  });
  return { catalog, entries, world };
}

const idsOf = (found: DocumentErrata) =>
  found.state === 'read' ? found.errata.map(({ id }) => id) : found.state;

describe('readErrata', () => {
  it('gives those of each document, in the order they were reported', async () => {
    const { catalog, entries, world } = await entriesOf(LISTS(), 'RFC2', 'RFC1');
    const of = await readErrata(entries, catalog, caller());
    expect(idsOf(of('RFC1'))).toEqual(['30', '10']);
    expect(idsOf(of('RFC2'))).toEqual(['20']);
    expect(world.asked).toEqual(['list ietf-rfc-errata']);
  });

  it('tells a publisher that keeps none from a list that is empty', async () => {
    const lists = LISTS();
    Object.assign(lists.oasis?.errata ?? {}, { list: [] });
    const { catalog, entries, world } = await entriesOf(
      lists,
      'draft-a-b',
      'WCAG22',
      'SAML-CORE-2.0',
    );
    const of = await readErrata(entries, catalog, caller());
    expect(of('draft-a-b')).toEqual({ state: 'none' });
    expect(of('WCAG22')).toEqual({ state: 'none' });
    expect(of('SAML-CORE-2.0')).toEqual({ state: 'read', errata: [] });
    // No document here has errata in the list of the RFCs, although one is of the same body.
    expect(world.asked).toEqual(['list oasis-errata']);
  });

  it('knows which documents a list is kept for', async () => {
    const lists = LISTS();
    Object.assign(lists['ietf-rfc']?.errata ?? {}, { ids: /^RFC1$/ });
    const { catalog, entries } = await entriesOf(lists, 'RFC1', 'RFC2');
    const of = await readErrata(entries, catalog, caller());
    expect(idsOf(of('RFC1'))).toEqual(['30', '10']);
    expect(of('RFC2')).toEqual({ state: 'none' });
  });

  it('asks nobody when no document can have any', async () => {
    const { catalog, entries, world } = await entriesOf(LISTS(), 'draft-a-b', 'WCAG22');
    const of = await readErrata(entries, catalog, caller());
    expect(of('WCAG22')).toEqual({ state: 'none' });
    expect(world.asked).toEqual([]);
  });

  it('asks once, whatever the number of documents and calls', async () => {
    const { catalog, entries, world } = await entriesOf(LISTS(), 'RFC1', 'RFC2', 'RFC1');
    await readErrata(entries, catalog, caller());
    const of = await readErrata(entries, catalog, caller());
    expect(idsOf(of('RFC1'))).toEqual(['30', '10']);
    expect(world.asked).toEqual(['list ietf-rfc-errata']);
  });

  it('says which documents it could not read them for, and gives those of the others', async () => {
    const lists = LISTS();
    Object.assign(lists['ietf-rfc']?.errata ?? {}, { fails: 'error' });
    const { catalog, entries } = await entriesOf(lists, 'RFC1', 'SAML-CORE-2.0', 'draft-a-b');
    const of = await readErrata(entries, catalog, caller());
    expect(of('RFC1')).toEqual({ state: 'unread' });
    expect(idsOf(of('SAML-CORE-2.0'))).toEqual(['E1']);
    expect(of('draft-a-b')).toEqual({ state: 'none' });
  });

  it('waits until the deadline of the call, and ends with its cancellation', async () => {
    const lists = LISTS();
    Object.assign(lists['ietf-rfc']?.errata ?? {}, { fails: 'hang' });
    const { catalog, entries } = await entriesOf(lists, 'RFC1');
    // The clock stands still, so only a deadline that has passed can end this.
    const late = await readErrata(entries, catalog, caller(0));
    expect(late('RFC1')).toEqual({ state: 'unread' });

    const caught = new AbortController();
    const reading = readErrata(entries, catalog, caller(60_000, caught.signal));
    caught.abort(new Error('The caller left.'));
    await expect(reading).rejects.toThrow('The caller left.');
  });
});

describe('isAccepted', () => {
  it('is what the publisher agreed to, now or for the next version', () => {
    const accepted = (['verified', 'held', 'reported', 'rejected'] as const).filter((status) =>
      isAccepted({ status }),
    );
    expect(accepted).toEqual(['verified', 'held']);
  });
});

describe('placeErrata', () => {
  const index = indexAddresses([
    section('1', 'Introduction', ['a']),
    section('2', 'Terms', []),
    section('2.1', 'Clients', ['b']),
    section('B.3', 'Old Clients', ['c'], { level: 2 }),
  ]);
  const place = (...errata: Erratum[]) => {
    const { bySection, unplaced } = placeErrata(errata, index);
    return {
      placed: [...bySection].map(([id, of]) => [id, of.map((each) => each.id)]),
      unplaced: unplaced.map(({ id }) => id),
    };
  };

  it('puts one with every section it names, and keeps their order in each', () => {
    const got = place(
      erratum('RFC1', '9', ['2.1', '1']),
      erratum('RFC1', '3', ['1']),
      erratum('RFC1', '5', ['Appendix B.3', '2.1']),
    );
    expect(got.placed).toEqual([
      ['2.1', ['9', '5']],
      ['1', ['9', '3']],
      ['B.3', ['5']],
    ]);
    expect(got.unplaced).toEqual([]);
  });

  it('puts one once with a section that it names twice', () => {
    expect(place(erratum('RFC1', '1', ['2.1', '2.1.', 'section-2.1'])).placed).toEqual([
      ['2.1', ['1']],
    ]);
  });

  it('guesses nothing about one that names no section, or none that is there', () => {
    const got = place(
      { ...erratum('RFC1', '1'), sectionText: 'GLOBAL' },
      { ...erratum('RFC1', '2'), sectionText: 'Introduction, second paragraph' },
      erratum('RFC1', '3', ['2.1.4']),
      erratum('RFC1', '4', ['7', '2']),
    );
    // The last is where it can be, and the section it names in vain is not said again.
    expect(got).toEqual({ placed: [['2', ['4']]], unplaced: ['1', '2', '3'] });
  });

  it('has nothing for a document without errata', () => {
    expect(place()).toEqual({ placed: [], unplaced: [] });
  });
});

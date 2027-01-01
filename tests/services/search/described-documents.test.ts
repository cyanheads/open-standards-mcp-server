/**
 * @fileoverview What a search says of the documents it shows, above all of a text that is older than its list.
 * @module tests/services/search/described-documents
 */

import { describe, expect, it } from 'vitest';
import { DescribedDocuments } from '../../../src/services/search/described-documents.js';
import { listed } from '../index/fill-world.js';
import { type SearchWorld, searchWorld, section } from './search-world.js';

const text = [section('1', 'Scope', ['A zebra.'])];
const latest = { title: 'Zebra', published: '2026-12-25' };

const start = async (...ids: string[]) => {
  const world = await searchWorld({
    w3c: {
      bodies: ['w3c'],
      entries: ids.map((id) => listed('w3c', id, { title: 'Zebra', published: '2020-01-01' })),
    },
  });
  await world.list();
  return world;
};
const describer = ({ catalog, clock, documents }: SearchWorld) =>
  new DescribedDocuments({ catalog, clock, documents });

describe('a text that the list has moved past', () => {
  it('retains the indexed OpenTelemetry release’s draft status after a new release', async () => {
    const id = 'OTEL-CONFIGURATION-SDK';
    const entry = listed('opentelemetry', id, { version: '1.40.0', status: 'Development' });
    const world = await searchWorld({
      opentelemetry: { bodies: ['opentelemetry'], entries: [entry] },
    });
    await world.list();
    await world.store(id, text, { status: 'Development' });
    await world.relist('opentelemetry', [{ ...entry, version: '1.64.0', status: 'Stable' }]);
    const { documents } = await world.sections({ query: 'zebra' });
    expect(documents[0]?.currency).toMatchObject({
      status: 'Development',
      isDraft: true,
      isCurrent: false,
      newerInSeries: [{ version: '1.64.0', inForce: true }],
    });
  });
  it('is still searched, as what it is: a version that is no longer current', async () => {
    const world = await start('css');
    await world.store('css', text);
    const before = await world.sections({ query: 'zebra' });
    expect(before.documents[0]?.currency).toEqual(world.entry('css').currency);
    expect(before.documents[0]?.currency.isCurrent).toBe(true);

    // The next day's list has a version of that day.
    await world.relist('w3c', [listed('w3c', 'css', latest)]);

    const { documents, results } = await world.sections({ query: 'zebra' });
    expect(results).toHaveLength(1);
    const [css] = documents;
    expect(css?.entry.currency.isCurrent).toBe(true);
    expect(css?.stored?.version).toBe('2020-01-01');
    expect(css?.currency).toMatchObject({
      isCurrent: false,
      newerInSeries: [{ document: 'css', version: '2026-12-25', inForce: true }],
    });
    // Only a version that a call named is one of its own.
    expect(css).not.toHaveProperty('version');
    expect(world.asked).toEqual([]);

    await world.store('css', text);
    const after = await world.sections({ query: 'zebra' });
    expect(after.documents[0]?.currency.isCurrent).toBe(true);
  });
});

describe('the credit', () => {
  it('has what the text says of itself, and follows it when it changes', async () => {
    const world = await start('css');
    const convention = {
      caseRule: 'upper' as const,
      quote: 'As in BCP 14.',
      url: 'https://u.test/',
    };
    await world.store('css', text, {
      convention,
      copyright: '(c) 2020 W3C.',
      statusText: 'W3C Recommendation 1 January 2020',
    });
    const [first] = (await world.sections({ query: 'zebra' })).documents;
    expect(first?.attribution).toMatchObject({
      credit: 'Zebra. css. (c) 2020 W3C.',
      statusText: 'W3C Recommendation 1 January 2020',
    });
    expect(first?.convention).toEqual(convention);

    await world.store('css', text, {
      licence: { name: 'Its own', url: 'https://own.test/' },
      statusText: 'W3C Note',
    });
    const [second] = (await world.sections({ query: 'zebra' })).documents;
    expect(second?.attribution).toEqual({
      credit: 'Zebra. css.',
      licence: 'Its own',
      licenceUrl: 'https://own.test/',
      statusText: 'W3C Note',
    });
    expect(second).not.toHaveProperty('convention');
  });
});

describe('documents by their row numbers', () => {
  it('come in the order asked for, without those that have left the catalog', async () => {
    const world = await start('a', 'b', 'c', ...Array.from({ length: 10 }, (_, i) => `rest-${i}`));
    for (const id of ['a', 'b', 'c']) await world.store(id, text);
    const rows = ['c', 'a', 'b'].map((id) => world.stored(id)?.rowid ?? 0);
    const entries = ['c', 'a', 'b'].map(world.rowOf);
    const version = { isLatest: false, version: '2019-01-01', url: 'https://w3c.test/a-2019' };
    const versions = new Map([[rows[1] ?? 0, version]]);
    const describing = describer(world);

    const described = describing.describe(rows, versions);
    expect([...described.keys()]).toEqual(rows);
    expect([...described.values()].map(({ entry }) => entry.id)).toEqual(['c', 'a', 'b']);
    expect([...described.values()].map((each) => each.version)).toEqual([
      undefined,
      version,
      undefined,
    ]);
    expect([...described.values()].map(({ currency }) => currency.isCurrent)).toEqual([
      true,
      false,
      true,
    ]);
    expect([...describing.describeEntries(entries).keys()]).toEqual(entries);

    const left = ['b', 'c', ...Array.from({ length: 10 }, (_, i) => `rest-${i}`)];
    await world.relist(
      'w3c',
      left.map((id) => listed('w3c', id, { title: 'Zebra', published: '2020-01-01' })),
    );
    expect([...describing.describe(rows).keys()]).toEqual([rows[0], rows[2]]);
    expect([...describing.describeEntries(entries).keys()]).toEqual([entries[0], entries[2]]);
  });

  it('have the standing of their entry when no text is stored, and no text', async () => {
    const world = await start('a', 'b');
    await world.database.write(() =>
      world.documents.markUnreadable(world.rowOf('b'), {
        why: 'no_text',
        scope: 'index',
        parser: 1,
        at: '2026-12-24T12:00:00Z',
      }),
    );
    const described = describer(world).describeEntries(['a', 'b'].map(world.rowOf));
    expect(described.size).toBe(2);
    for (const each of described.values()) {
      expect(each.currency).toEqual(each.entry.currency);
      expect(each.attribution.credit).toBe(`Zebra. ${each.entry.id}.`);
      expect(each).not.toHaveProperty('stored');
      expect(each).not.toHaveProperty('convention');
    }
  });
});

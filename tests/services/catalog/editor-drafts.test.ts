/**
 * @fileoverview W3C editor addresses through the API reader, stored lists and citation resolver.
 * @module tests/services/catalog/editor-drafts
 */
import { expect, it } from 'vitest';
import { w3cAdapter } from '../../../src/services/sources/w3c.js';
import { fakeHosts } from '../../helpers/fake-hosts.js';
import { specificationPages, specificationRows } from '../../helpers/w3c-api.js';
import { caller, DAY, openWorld, publisher } from './catalog-world.js';

it.each([
  ['WCAG22', 'https://www.w3.org/TR/2024/REC-WCAG22-20241212/'],
  ['css-grid-2', 'https://www.w3.org/TR/css-grid/'],
])('keeps the publication when its address also names an editor draft of %s', async (id, url) => {
  const rows = specificationRows();
  for (const row of rows) {
    if (row.shortname === id) Object.assign(row, { 'editor-draft': url });
  }
  const load = () => w3cAdapter.loadList('w3c', undefined, fakeHosts(specificationPages(rows)).io);
  const world = await openWorld([publisher('w3c', 'w3c', [], { load })]);
  expect(await world.catalog.resolve(url, caller(world.clock).scope)).toMatchObject({
    outcome: 'found',
    entries: [{ id }],
  });
});

it('keeps published specifications with unusable optional editor addresses', async () => {
  const rows = specificationRows();
  for (const row of rows) {
    if (row.shortname === 'WCAG22') Object.assign(row, { 'editor-draft': '' });
    if (row.shortname === 'css-grid-2') Object.assign(row, { 'editor-draft': {} });
  }
  const load = () => w3cAdapter.loadList('w3c', undefined, fakeHosts(specificationPages(rows)).io);
  const world = await openWorld([publisher('w3c', 'w3c', [], { load })]);
  expect(
    await world.catalog.resolve('https://www.w3.org/TR/WCAG22/', caller(world.clock).scope),
  ).toMatchObject({ outcome: 'found', entries: [{ id: 'WCAG22' }] });
});

it('indexes full draft addresses separately, preferring the highest level per series, until refresh', async () => {
  const rows = specificationRows();
  const draft = 'https://gpuweb.github.io/gpuweb/';
  const shared = 'https://w3c.github.io/wcag/elsewhere/';
  const load = () => w3cAdapter.loadList('w3c', undefined, fakeHosts(specificationPages(rows)).io);
  for (const row of rows) {
    if (row.shortname === 'uievents') Object.assign(row, { 'editor-draft': draft });
    if (['openscreen-application', 'openscreen-network'].includes(row.shortname))
      Object.assign(row, { 'editor-draft': shared });
  }
  const world = await openWorld([
    publisher('w3c', 'w3c', [], { load }),
    publisher('w3c-superseded', 'w3c', []),
  ]);
  const resolve = (text: string) => world.catalog.resolve(text, caller(world.clock).scope);
  const miss = (...ids: string[]) => ({ outcome: 'not_found', near: ids.map((id) => ({ id })) });
  expect(await resolve(draft)).toMatchObject(miss('w3c-uievents'));
  expect(await resolve('http://gpuweb.github.io/gpuweb/index.html#part')).toMatchObject(
    miss('w3c-uievents'),
  );
  expect(await resolve(shared)).toMatchObject(miss('openscreen-application', 'openscreen-network'));
  expect(await resolve('https://drafts.csswg.org/css2')).toMatchObject(miss('CSS22'));
  expect(await resolve('https://w3c.github.io/png/')).toMatchObject(miss('png-3'));
  expect(await resolve('https://w3c.github.io/wcag/guidelines/')).toMatchObject(miss('WCAG21'));
  expect(world.asked()).toEqual(['list w3c']);
  expect(await resolve('https://www.w3.org/TR/WCAG2/')).toMatchObject({
    outcome: 'found',
    entries: [{ id: 'WCAG22' }],
  });
  expect(await resolve('https://w3c.github.io/wcag/not-listed/')).toMatchObject(miss('WCAG22'));
  for (const row of rows) Object.assign(row, { 'editor-draft': null });
  world.clock.pass(2 * DAY);
  const stored = world.stored('w3c');
  await resolve(draft);
  await stored;
  expect(await resolve(draft)).toMatchObject(miss());
});

/**
 * @fileoverview The source for the Open Container Initiative: the list of its three specifications with their releases and drafts, the versions of each, and the changes it states. The records of the releases are GitHub's own, of 23 December 2026.
 * @module tests/services/sources/oci
 */

import { describe, expect, it } from 'vitest';
import type { ParsedDocument } from '../../../src/domain/model.js';
import { parseReference } from '../../../src/domain/reference/parse.js';
import { resolveReference } from '../../../src/domain/reference/resolve.js';
import { nameKey } from '../../../src/domain/text.js';
import { ociAdapter } from '../../../src/services/sources/oci.js';
import type { ListedEntry, SourceIo } from '../../../src/services/sources/source-adapter.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureText } from '../../helpers/fixtures.js';
import { catalogEntries, entryIn, listedIn } from '../../helpers/listed-entries.js';
import { commits, json, markdown } from '../../helpers/mcp-repository.js';
import {
  headOf,
  MAIN,
  NAMES,
  page,
  raw,
  releaseRecords,
  releasesText,
  releasesUrl,
  repositories,
  repositoryOf,
  type SpecificationName,
} from '../../helpers/oci-repositories.js';
import { smallCatalog } from '../../helpers/small-catalog.js';

const unavailable = (url: string) => ({
  code: -32000,
  data: { reason: 'source_unavailable', url },
});

function load(changed: Record<string, FakePage> = {}, etag?: string) {
  const { io, requests } = fakeHosts({ ...repositories(), ...changed });
  const have = etag === undefined ? undefined : { etag, readAt: '2026-12-23T00:00:00.000Z' };
  return { list: ociAdapter.loadList('oci', have, io), requests };
}
const entriesOf = async (changed?: Record<string, FakePage>) => listedIn(await load(changed).list);

/** The releases of a specification, changed. */
const releasesOf = (
  name: SpecificationName,
  change: (records: ReturnType<typeof releaseRecords>) => unknown[],
) => ({ [releasesUrl(name)]: json(JSON.stringify(change(releaseRecords(name)))) });

/** GitHub's record of a release, under another tag and at the end of the list, where neither its place nor its date tells how high it is. */
const alsoReleased = (name: SpecificationName, tag: string, like: string, published: string) =>
  releasesOf(name, (records) => {
    const record = records.find(({ tag_name }) => tag_name === like);
    if (record === undefined) throw new Error(`GitHub has no release ${like} of ${name}.`);
    return [...records, { ...record, tag_name: tag, published_at: published }];
  });

const none = undefined;

describe('the list of specifications', () => {
  it('has every release, the highest version first, and then the draft', async () => {
    const entries = await entriesOf();
    expect(
      entries.map(({ editionInForce, id, newerInSeries, published, status }) => [
        id,
        status,
        published,
        newerInSeries,
        editionInForce,
      ]),
    ).toEqual([
      ['OCI-IMAGE-1.1.1', 'Release', '2025-03-03', ['OCI-IMAGE-draft'], none],
      ...[
        ['1.1.0', '2024-02-15'],
        ['1.0.2', '2021-11-17'],
        ['1.0.1', '2017-11-08'],
        ['1.0.0', '2017-07-19'],
      ].map(([version, published]) => [
        ...[`OCI-IMAGE-${version}`, 'Release', published],
        ...[['OCI-IMAGE-1.1.1'], 'OCI-IMAGE-1.1.1'],
      ]),
      ['OCI-IMAGE-draft', 'Draft', none, none, none],
      ['OCI-DISTRIBUTION-1.1.1', 'Release', '2025-01-29', ['OCI-DISTRIBUTION-draft'], none],
      ...[
        ['1.1.0', '2024-02-15'],
        ['1.0.1', '2021-11-17'],
        // Tagged on 26 April.
        ['1.0.0', '2021-05-05'],
      ].map(([version, published]) => [
        ...[`OCI-DISTRIBUTION-${version}`, 'Release', published],
        ...[['OCI-DISTRIBUTION-1.1.1'], 'OCI-DISTRIBUTION-1.1.1'],
      ]),
      ['OCI-DISTRIBUTION-draft', 'Draft', none, none, none],
      ['OCI-RUNTIME-1.3.0', 'Release', '2025-11-04', ['OCI-RUNTIME-draft'], none],
      ...[
        ['1.2.1', '2025-02-27'],
        ['1.2.0', '2024-02-13'],
        ['1.1.0', '2023-07-22'],
        ['1.0.2', '2020-03-27'],
        ['1.0.1', '2017-11-07'],
        ['1.0.0', '2017-07-19'],
      ].map(([version, published]) => [
        ...[`OCI-RUNTIME-${version}`, 'Release', published],
        ...[['OCI-RUNTIME-1.3.0'], 'OCI-RUNTIME-1.3.0'],
      ]),
      ['OCI-RUNTIME-draft', 'Draft', none, none, none],
    ]);
    expect(entries).toHaveLength(19);
  });

  it('names each, reads a release at its tag and a draft at the commit, and shows both where a person would', async () => {
    const entries = await entriesOf();
    const series = 'OCI-DISTRIBUTION';
    const release = (version: string) => ({
      id: `${series}-${version}`,
      body: 'oci',
      series,
      title: `OCI Distribution Specification ${version}`,
      version,
      status: 'Release',
      seriesDefault: false,
      indexable: false,
      newerInSeries: ['OCI-DISTRIBUTION-1.1.1'],
      editionInForce: 'OCI-DISTRIBUTION-1.1.1',
      url: `https://github.com/opencontainers/distribution-spec/blob/v${version}/spec.md`,
      textUrl: `https://raw.githubusercontent.com/opencontainers/distribution-spec/v${version}/spec.md`,
    });
    const { editionInForce: _, ...highest } = release('1.1.1');
    const withoutAliases = entries
      .filter((entry) => entry.series === series)
      .map(({ aliases: __, ...rest }) => rest);
    expect(withoutAliases).toEqual([
      {
        ...highest,
        published: '2025-01-29',
        seriesDefault: true,
        indexable: true,
        newerInSeries: ['OCI-DISTRIBUTION-draft'],
      },
      { ...release('1.1.0'), published: '2024-02-15' },
      { ...release('1.0.1'), published: '2021-11-17' },
      { ...release('1.0.0'), published: '2021-05-05' },
      {
        id: 'OCI-DISTRIBUTION-draft',
        body: 'oci',
        series,
        title: 'OCI Distribution Specification draft',
        status: 'Draft',
        seriesDefault: false,
        indexable: false,
        url: 'https://github.com/opencontainers/distribution-spec/blob/main/spec.md',
        textUrl: `https://raw.githubusercontent.com/opencontainers/distribution-spec/${MAIN.distribution}/spec.md`,
      },
    ]);
    expect(entryIn(catalogEntries(entries), 'OCI-IMAGE-1.0.2')).toMatchObject({
      title: 'OCI Image Format Specification 1.0.2',
      url: page('image', 'spec.md', 'v1.0.2'),
      textUrl: raw('image', 'spec.md', 'v1.0.2'),
    });
    expect(entryIn(catalogEntries(entries), 'OCI-RUNTIME-1.0.2')).toMatchObject({
      title: 'OCI Runtime Specification 1.0.2',
      url: page('runtime', 'spec.md', 'v1.0.2'),
      textUrl: raw('runtime', 'spec.md', 'v1.0.2'),
    });
  });

  it('has the names people use, and a minor version for the newest patch of it alone', async () => {
    const entries = await entriesOf();
    // Names are compared by their keys, without regard to case.
    const keysOf = (id: string) =>
      entries.find((entry) => entry.id === id)?.aliases.map((alias) => nameKey(alias));
    const named = (...names: string[]) => names.map((name) => nameKey(name));
    expect(keysOf('OCI-IMAGE-1.1.1')).toEqual(
      named(
        'OCI image-spec 1.1.1',
        'Open Container Initiative Image Format Specification 1.1.1',
        'OCI Image 1.1',
      ),
    );
    expect(keysOf('OCI-IMAGE-1.1.0')).toEqual(
      named('OCI image-spec 1.1.0', 'Open Container Initiative Image Format Specification 1.1.0'),
    );
    expect(keysOf('OCI-RUNTIME-draft')).toEqual(
      named('OCI runtime-spec draft', 'Open Container Initiative Runtime Specification draft'),
    );
    const minor = entries.flatMap(({ aliases, id }) =>
      aliases.flatMap((alias) => (/ \d+\.\d+$/.test(alias) ? [[nameKey(alias), id]] : [])),
    );
    expect(minor).toEqual(
      [
        ['OCI Image 1.1', 'OCI-IMAGE-1.1.1'],
        ['OCI Image 1.0', 'OCI-IMAGE-1.0.2'],
        ['OCI Distribution 1.1', 'OCI-DISTRIBUTION-1.1.1'],
        ['OCI Distribution 1.0', 'OCI-DISTRIBUTION-1.0.1'],
        ['OCI Runtime 1.3', 'OCI-RUNTIME-1.3.0'],
        ['OCI Runtime 1.2', 'OCI-RUNTIME-1.2.1'],
        ['OCI Runtime 1.1', 'OCI-RUNTIME-1.1.0'],
        ['OCI Runtime 1.0', 'OCI-RUNTIME-1.0.2'],
      ].map(([name = '', id]) => [nameKey(name), id]),
    );
  });

  it.each([
    ['OCI', ['OCI-IMAGE-1.1.1', 'OCI-DISTRIBUTION-1.1.1', 'OCI-RUNTIME-1.3.0']],
    ['OCI Image 1.1', ['OCI-IMAGE-1.1.1']],
    ['image-spec v1.0', ['OCI-IMAGE-1.0.2']],
    ['OCI Distribution Specification 1.0.0', ['OCI-DISTRIBUTION-1.0.0']],
    ['Open Container Initiative Runtime Specification', ['OCI-RUNTIME-1.3.0']],
    ['OCI Runtime draft', ['OCI-RUNTIME-draft']],
  ])('answers to %s', async (text, ids) => {
    const list = await load().list;
    const groups = list.state === 'loaded' ? (list.groups ?? []) : [];
    const catalog = smallCatalog(listedIn(list), {
      groups: Object.fromEntries(groups.map(({ id, members }) => [id, members])),
    });
    const citation = parseReference(text);
    if (citation === undefined) throw new Error(`"${text}" is no citation.`);
    const found = resolveReference(citation, catalog);
    if (found.outcome !== 'found') throw new Error(`"${text}" is ${found.outcome}.`);
    expect(found.entries.map(({ id }) => id)).toEqual(ids);
  });

  it('is current for the highest version of each and for the drafts', async () => {
    const entries = [...catalogEntries(await entriesOf()).values()];
    const idsWhere = (isCurrent: boolean, isDraft: boolean) =>
      entries
        .filter(({ currency }) => currency.isCurrent === isCurrent && currency.isDraft === isDraft)
        .map(({ id }) => id);
    expect(idsWhere(true, false)).toEqual([
      ...['OCI-IMAGE-1.1.1', 'OCI-DISTRIBUTION-1.1.1', 'OCI-RUNTIME-1.3.0'],
    ]);
    expect(idsWhere(true, true)).toEqual([
      ...['OCI-IMAGE-draft', 'OCI-DISTRIBUTION-draft', 'OCI-RUNTIME-draft'],
    ]);
    expect(idsWhere(false, false)).toHaveLength(13);
    expect(entries.flatMap(({ currency }) => currency.supersededBy)).toEqual([]);
    expect(entries.find(({ id }) => id === 'OCI-IMAGE-1.0.0')?.currency.newerInSeries).toEqual([
      expect.objectContaining({ document: 'OCI-IMAGE-1.1.1', version: '1.1.1', inForce: true }),
    ]);
  });

  it('leaves out candidates, one that GitHub does not mark and two for the same text among them', async () => {
    const isMarked = (name: SpecificationName, tag: string) =>
      releaseRecords(name).find(({ tag_name }) => tag_name === tag)?.prerelease;
    expect(isMarked('distribution', 'v1.0.0-rc3')).toBe(false);
    expect([isMarked('image', 'v1.1.0-rc6'), isMarked('image', 'v1.1.0-rc.6')]).toEqual([
      true,
      true,
    ]);
    const entries = await entriesOf();
    expect(entries.filter(({ version = 'draft' }) => !/^(?:draft|[\d.]+)$/.test(version))).toEqual(
      [],
    );
    const count = (tag: string) => releaseRecords('image').filter((each) => each.tag_name === tag);
    expect(count('v0.5.0')).toHaveLength(1);
    expect(entries.some(({ id }) => id === 'OCI-IMAGE-0.5.0')).toBe(false);
  });
});

/** What the repositories could have one day. The records are GitHub's, with another number and date. */
describe('a later state of the repositories', () => {
  const seriesOf = (entries: readonly ListedEntry[], series: string) =>
    entries
      .filter((entry) => entry.series === series)
      .map(({ id, seriesDefault }) => [id.slice(series.length + 1), seriesDefault]);

  it('orders versions by number, and not by date, by text, or as GitHub lists them', async () => {
    const entries = await entriesOf({
      // The latest by date, and between 1.0.1 and 1.0.2 as text.
      ...alsoReleased('image', 'v1.0.10', 'v1.0.2', '2027-02-01T00:00:00Z'),
      // The highest, and the oldest by date. As text it is lower than 1.2.0.
      ...alsoReleased('runtime', 'v1.10.0', 'v1.3.0', '2017-01-01T00:00:00Z'),
    });
    expect(seriesOf(entries, 'OCI-IMAGE')).toEqual([
      ['1.1.1', true],
      ['1.1.0', false],
      ['1.0.10', false],
      ['1.0.2', false],
      ['1.0.1', false],
      ['1.0.0', false],
      ['draft', false],
    ]);
    expect(seriesOf(entries, 'OCI-RUNTIME').slice(0, 3)).toEqual([
      ['1.10.0', true],
      ['1.3.0', false],
      ['1.2.1', false],
    ]);
    const inForce = (id: string) => entries.find((entry) => entry.id === id)?.editionInForce;
    expect(inForce('OCI-IMAGE-1.0.10')).toBe('OCI-IMAGE-1.1.1');
    expect(inForce('OCI-RUNTIME-1.3.0')).toBe('OCI-RUNTIME-1.10.0');
    // Version 1.0 now means the later patch of it.
    const holders = entries.filter(({ aliases }) =>
      aliases.some((alias) => nameKey(alias) === nameKey('OCI Image 1.0')),
    );
    expect(holders.map(({ id }) => id)).toEqual(['OCI-IMAGE-1.0.10']);
  });

  it('is the same list when GitHub gives the releases in another order', async () => {
    const turned = Object.assign(
      {},
      ...NAMES.map((name) => releasesOf(name, (records) => records.toReversed())),
    ) as Record<string, FakePage>;
    expect(await entriesOf(turned)).toEqual(await entriesOf());
  });

  it('takes no candidate for the highest version, marked or not', async () => {
    const unmarked = alsoReleased('distribution', 'v1.2.0-rc1', 'v1.0.0-rc3', READ_AT);
    const marked = alsoReleased('image', 'v1.2.0', 'v1.1.0-rc6', READ_AT);
    const entries = await entriesOf({ ...unmarked, ...marked });
    expect(entries.map(({ id }) => id)).toEqual((await entriesOf()).map(({ id }) => id));
  });
});

/** The addresses of some requests, for those that go out together. */
const addresses = (requests: readonly { url: string }[]) => requests.map(({ url }) => url).sort();
const SIX = NAMES.flatMap((name) => [headOf(name), releasesUrl(name)]).sort();

describe('reading the list', () => {
  it('takes two requests for each specification, and reads no file', async () => {
    const { list, requests } = load();
    expect(await list).toMatchObject({
      state: 'loaded',
      stamp: { readAt: READ_AT, etag: expect.stringMatching(/^"[0-9a-f]{64}"$/) },
      groups: [
        { id: 'OCI', members: ['OCI-IMAGE-1.1.1', 'OCI-DISTRIBUTION-1.1.1', 'OCI-RUNTIME-1.3.0'] },
      ],
    });
    expect(addresses(requests)).toEqual(SIX);
    // GitHub counts a conditional request like any other, so none is sent.
    expect(requests.filter((request) => Object.keys(request).length > 1)).toEqual([]);
  });

  it('is unchanged while every main and every release is the same', async () => {
    const { stamp } = await load().list;
    const { list, requests } = load({}, stamp.etag);
    expect(await list).toEqual({ state: 'unchanged', stamp: { ...stamp, readAt: READ_AT } });
    expect(addresses(requests)).toEqual(SIX);
  });

  it.each(NAMES)(
    'is read again when main of %s has moved, or it has another release',
    async (name) => {
      const { etag } = (await load().list).stamp;
      const moved = MAIN[name].replace(/^./, '0');
      const later = listedIn(await load({ [headOf(name)]: markdown(moved) }, etag).list);
      const series = `OCI-${name.toUpperCase()}`;
      expect(later.find(({ id }) => id === `${series}-draft`)?.textUrl).toBe(
        raw(name, 'spec.md', moved),
      );
      const released = listedIn(
        await load(alsoReleased(name, 'v2.0.0', 'v1.0.1', READ_AT), etag).list,
      );
      expect(released.filter(({ series: each }) => each === series)[0]).toMatchObject({
        id: `${series}-2.0.0`,
        published: '2026-12-24',
        seriesDefault: true,
      });
    },
  );

  it('is read again when a release of the same day has another number', async () => {
    const { etag } = (await load().list).stamp;
    const renamed = releasesOf('image', (records) =>
      records.map((record) =>
        record.tag_name === 'v1.0.2' ? { ...record, tag_name: 'v1.0.3' } : record,
      ),
    );
    const ids = listedIn(await load(renamed, etag).list).map(({ id }) => id);
    expect(ids.slice(2, 4)).toEqual(['OCI-IMAGE-1.0.3', 'OCI-IMAGE-1.0.1']);
  });

  it('was read when the first of its answers was', async () => {
    const { io } = fakeHosts(repositories());
    const times = {
      [headOf('image')]: '2026-12-24T06:00:02.000Z',
      [headOf('distribution')]: '2026-12-24T06:00:01.000Z',
      [headOf('runtime')]: '2026-12-24T06:00:03.000Z',
    };
    const http = {
      ...io.http,
      async text(request, scope) {
        const answer = await io.http.text(request, scope);
        const readAt = times[request.url];
        if (answer.state !== 'ok' || readAt === undefined) throw new Error(`No ${request.url}`);
        return { ...answer, stamp: { ...answer.stamp, readAt } };
      },
    } as SourceIo['http'];
    const { stamp } = await ociAdapter.loadList('oci', undefined, { ...io, http });
    expect(stamp.readAt).toBe('2026-12-24T06:00:01.000Z');
  });

  it.each([
    ['image', 5],
    ['distribution', 4],
    ['runtime', 7],
  ] as const)('needs the releases of %s that there are, which are %i', async (name, least) => {
    const isRelease = ({ tag_name }: { tag_name: string }) => /^v\d+\.\d+\.\d+$/.test(tag_name);
    const unmarked = releaseRecords(name).filter(({ prerelease }) => !prerelease);
    expect(unmarked.filter(isRelease)).toHaveLength(least);
    const fewer = releasesOf(name, (records) =>
      records.filter(({ tag_name }) => tag_name !== 'v1.0.1'),
    );
    await expect(entriesOf(fewer)).rejects.toMatchObject(
      unavailable(`https://github.com/${repositoryOf(name)}/releases`),
    );
  });

  it.each<[string, (url: string) => FakePage]>([
    ['is not there', () => ({ status: 404 })],
    ['is an error page', () => markdown('<!DOCTYPE html>\n<title>Unicorn!</title>\n')],
    ['is empty', () => markdown('')],
    ['is a message', () => json('{"message":"Not Found","status":"404"}')],
    ['is cut short on its way', (url) => ({ fails: unreachable(url) })],
  ])('fails when one of the answers %s', async (_, answer) => {
    for (const url of [headOf('distribution'), releasesUrl('runtime')]) {
      await expect(entriesOf({ [url]: answer(url) })).rejects.toMatchObject(unavailable(url));
    }
  });

  it('ends when the caller goes', async () => {
    const gone = new Error('The caller has gone.');
    const { io } = fakeHosts(repositories(), AbortSignal.abort(gone));
    await expect(ociAdapter.loadList('oci', undefined, io)).rejects.toBe(gone);
  });

  it('is asked for by one name', async () => {
    const { io, requests } = fakeHosts({});
    await expect(ociAdapter.loadList('oci-image', undefined, io)).rejects.toThrow(
      'no list "oci-image"',
    );
    expect(requests).toEqual([]);
    expect(ociAdapter.lists).toEqual([{ id: 'oci', bodies: ['oci'], refreshHours: 24 }]);
  });
});

describe('the versions of a specification', () => {
  const versionsOf = async (id: string, pages: Record<string, FakePage> = {}, until?: string) => {
    const entry = entryIn(catalogEntries(await entriesOf()), id);
    const { io, requests } = fakeHosts(pages);
    const versions =
      until === undefined
        ? await ociAdapter.versions?.(entry, io)
        : await ociAdapter.versionAt?.(entry, until, io);
    return { versions, requests };
  };

  it('are one for a release, in force from its day on', async () => {
    const release = {
      version: '1.1.0',
      published: '2024-02-15',
      isLatest: true,
      url: page('image', 'spec.md', 'v1.1.0'),
      textUrl: raw('image', 'spec.md', 'v1.1.0'),
    };
    expect(await versionsOf('OCI-IMAGE-1.1.0')).toEqual({ versions: [release], requests: [] });
    expect((await versionsOf('OCI-IMAGE-1.1.0', {}, '2024-02-15')).versions).toEqual(release);
    expect((await versionsOf('OCI-IMAGE-1.1.0', {}, '2024-02-14')).versions).toBeUndefined();
  });

  it('are the commits to anything in the repository for a draft', async () => {
    // No path: the files of a specification are at the top.
    const url = commits('', 'per_page=100', repositoryOf('image'));
    const answer = json(fixtureText('github/commits.json'));
    const { requests, versions } = await versionsOf('OCI-IMAGE-draft', { [url]: answer });
    expect(requests).toEqual([{ url }]);
    expect(versions).toHaveLength(3);
    const latest = '76b8bae5ddf58550c02bf3fdae5e5a8c28b16e14';
    expect(Array.isArray(versions) && versions[0]).toEqual({
      version: latest,
      published: '2024-10-13',
      isLatest: true,
      url: page('image', 'spec.md', latest),
      textUrl: raw('image', 'spec.md', latest),
    });
  });

  it('are the last commit of a day for a draft on that day', async () => {
    const rest = 'per_page=1&until=2024-10-13T23%3A59%3A59Z';
    const url = commits('', rest, repositoryOf('runtime'));
    const { requests, versions } = await versionsOf(
      'OCI-RUNTIME-draft',
      { [url]: json('[]') },
      '2024-10-13',
    );
    expect(requests).toEqual([{ url }]);
    expect(versions).toBeUndefined();
  });
});

describe('the changes that the publisher states', () => {
  const changesBetween = async (older: string, newer: string, changed = {}) => {
    const { io, requests } = fakeHosts({ ...repositories(), ...changed });
    const text = (entryId: string) => ({ entryId }) as ParsedDocument;
    const stated = await ociAdapter.statedChanges?.(text(older), text(newer), io);
    return { requests, stated, titles: stated?.changes.map(({ title }) => title) };
  };
  const notes = (name: SpecificationName, tag: string) =>
    `https://github.com/${repositoryOf(name)}/releases/tag/${tag}`;

  it('are the notes of each release after the older one, oldest first', async () => {
    const { requests, stated } = await changesBetween('OCI-RUNTIME-1.1.0', 'OCI-RUNTIME-1.2.1');
    expect(stated).toEqual({
      more: 'https://github.com/opencontainers/runtime-spec/releases',
      changes: [
        {
          title: 'v1.2.0',
          url: notes('runtime', 'v1.2.0'),
          text: [
            'Votes: #1242',
            'Additions',
            '- config: add idmap and ridmap mount options (#1222)',
            '- config.md: allow empty mappings for [r]idmap (#1224)',
            '- features-linux: Expose idmap information (#1219)',
            '- mount: Allow relative mount destinations on Linux (#1225)',
            '- features: add potentiallyUnsafeConfigAnnotations (#1205)',
            '- config: add support for org.opencontainers.image annotations #1197',
            'Minor fixes:',
            '- config: improve bind mount and propagation doc (#1228)',
            'Documentation, CI & Governance:',
            '- fix link to hooks in features (#1226)',
            '- specs-go: add missing deprecation comment for Hooks.Prestart (#1232)',
            '- specs-go: mark LinuxMemory.Kernel as deprecated ()#1233)',
          ].join('\n\n'),
        },
        {
          title: 'v1.2.1',
          url: notes('runtime', 'v1.2.1'),
          text: [
            'This is the first patch release of the v1.2.z series of the Open Container Initative Runtime Specification. It primarily includes a series of minor fixes as well as new support for the specification of the CPU affinity of container processes.',
            'Additions',
            '- zos updates (#1273)',
            '- Add support for windows CPU affinity (#1258)',
            '- specs-go: sync SCMP_ARCH_* constants with libseccomp main (#1229)',
            '- Add CPU affinity to executed processes (#1253, #1261)',
            '- config-linux: describe the format of cpus and mems (#1253)',
            'Minor fixes',
            '- Fix description of errnoRet in Seccomp (#1277)',
            '- config-linux: update for libseccomp v2.6.0 (#1276)',
            '- Correct prestart hook description in summary (#1275)',
            'Documentation, CI & Governance',
            '- ci: Add a github actions workflow for lint (#1257)',
            '- update http links to https (#1269)',
            '- doc: fix the invalid hyperlink naming-a-volume (#1268)',
            '- ci: remove redundunt actions (#1256)',
            '- chore: format JSON file make -C schema fmt (#1255)',
            '- CODEOWNERS: remove vbatts (#1248)',
            '- MAINTAINERS: move vbatts to EMERITUS (#1248)',
            '- Update golangci-lint to v1.56.1 in CI (#1245)',
            '- Add Go v1.21 and v1.22 to GitHub Actions CI matrix (#1245)',
            '- Update GitHub Actions packages to resolve warnings in CI (#1244)',
          ].join('\n\n'),
        },
      ],
    });
    expect(requests).toEqual([{ url: releasesUrl('runtime') }]);
  });

  it('are the lines and links of notes that are not a list, without their pictures', async () => {
    expect(releasesText('distribution')).toContain('![tenor](https://user-images');
    const { stated } = await changesBetween('OCI-DISTRIBUTION-1.0.0', 'OCI-DISTRIBUTION-1.1.0');
    expect(stated?.changes).toEqual([
      {
        title: 'v1.0.1',
        url: notes('distribution', 'v1.0.1'),
        text: [
          'This release was voted on by the maintainers and PASSED (+5 -0 #2), to mitigate the CVE-2021-41190 advisory.',
          'This release is rebased directly on the prior tagged release (not including the commits that have occurred on main). Corresponding commits have been added to main, such that main is ready for a future next release.',
        ].join('\n\n'),
      },
      {
        title: 'v1.1.0',
        url: notes('distribution', 'v1.1.0'),
        text: [
          'v1.1.0',
          'Vote passed [+7 -0 A1]: https://groups.google.com/a/opencontainers.org/g/dev/c/IAU_8SUjzBY PR: https://github.com/opencontainers/distribution-spec/pull/507',
          'Full change set: https://github.com/opencontainers/distribution-spec/compare/v1.0.1...v1.1.0',
          'Associated image-spec release: https://github.com/opencontainers/image-spec/releases/tag/v1.1.0',
        ].join('\n\n'),
      },
    ]);
  });

  it.each([
    ['OCI-IMAGE-1.0.0', 'OCI-IMAGE-1.1.1', ['v1.0.1', 'v1.0.2', 'v1.1.0', 'v1.1.1']],
    ['OCI-IMAGE-1.1.0', 'OCI-IMAGE-draft', ['v1.1.1']],
    // Nothing is stated yet of what comes after the highest version.
    ['OCI-RUNTIME-1.3.0', 'OCI-RUNTIME-draft', []],
    ['OCI-DISTRIBUTION-1.1.1', 'OCI-DISTRIBUTION-1.1.0', []],
  ])('are, from %s to %s, %j', async (older, newer, tags) => {
    const { requests, titles } = await changesBetween(older, newer);
    expect(titles).toEqual(tags);
    expect(requests).toHaveLength(1);
  });

  it('are in the order of the versions, and not of the days', async () => {
    const patch = alsoReleased('image', 'v1.0.10', 'v1.0.2', '2027-02-01T00:00:00Z');
    const { titles } = await changesBetween('OCI-IMAGE-1.0.1', 'OCI-IMAGE-1.1.0', patch);
    expect(titles).toEqual(['v1.0.2', 'v1.0.10', 'v1.1.0']);
  });

  it.each([
    ['another specification', 'OCI-IMAGE-1.0.0', 'OCI-RUNTIME-1.3.0'],
    ['a draft as the older text', 'OCI-IMAGE-draft', 'OCI-IMAGE-1.1.1'],
  ])('are none, and not asked for, with %s', async (_, older, newer) => {
    const { requests, stated } = await changesBetween(older, newer);
    expect(stated).toEqual({ changes: [] });
    expect(requests).toEqual([]);
  });

  it('fail when GitHub has no list of releases', async () => {
    const url = releasesUrl('image');
    await expect(
      changesBetween('OCI-IMAGE-1.0.0', 'OCI-IMAGE-1.1.1', { [url]: { status: 404 } }),
    ).rejects.toMatchObject(unavailable(url));
  });
});

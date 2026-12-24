/**
 * @fileoverview The source for CloudEvents: the documents that its README lists, with their releases and drafts, the text of each, and the changes it states. The tables, the releases, and the texts are the publisher's own, at the commit `main` had on 23 December 2026.
 * @module tests/services/sources/cloudevents
 */

import { describe, expect, it } from 'vitest';
import type { ParsedDocument, ParsedSection } from '../../../src/domain/model.js';
import { cloudeventsAdapter } from '../../../src/services/sources/cloudevents.js';
import type { ListedEntry, ReadRequest } from '../../../src/services/sources/source-adapter.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureText } from '../../helpers/fixtures.js';
import { catalogEntries, entryIn, listedIn } from '../../helpers/listed-entries.js';
import { markdownWords, sectionWords } from '../../helpers/markdown-words.js';
import { commits, head, json, markdown, raw as rawFile } from '../../helpers/mcp-repository.js';
import { replaced } from '../../helpers/nist-site.js';

const REPO = 'cloudevents/spec';
const MAIN = '71ff3feb715c1b4fec8ef2b7e647ae1fa4b13089';
const RELEASES = `https://api.github.com/repos/${REPO}/releases?per_page=100`;
const HEAD = head(REPO);
const raw = (path: string, ref = MAIN) => rawFile(path, ref, REPO);
const page = (path: string, ref = 'main') => `https://github.com/${REPO}/blob/${ref}/${path}`;
const unavailable = (url: string) => ({
  code: -32000,
  data: { reason: 'source_unavailable', url },
});

const README = raw('README.md');
const readmeText = fixtureText('cloudevents/README.main.md');
const releasesText = fixtureText('cloudevents/releases.json');

/** Everything the list is made from. */
const repository = (changed: Record<string, FakePage> = {}): Record<string, FakePage> => ({
  [HEAD]: { body: MAIN, contentType: 'application/vnd.github.sha; charset=utf-8' },
  [RELEASES]: json(releasesText),
  [README]: markdown(readmeText),
  ...Object.fromEntries(
    ['1.0.2', '1.0.1', '1.0'].map((version) => [
      raw('README.md', `ce@v${version}`),
      markdown(fixtureText(`cloudevents/README.${version}.md`)),
    ]),
  ),
  ...changed,
});

function load(changed?: Record<string, FakePage>, etag?: string) {
  const { io, requests } = fakeHosts(repository(changed));
  const have = etag === undefined ? undefined : { etag, readAt: '2026-12-23T00:00:00.000Z' };
  return { list: cloudeventsAdapter.loadList('cloudevents', have, io), requests };
}
const entriesOf = async (changed?: Record<string, FakePage>) => listedIn(await load(changed).list);
/** The list when the README of `main` is another one. */
const entriesWith = (text: string) => entriesOf({ [README]: markdown(text) });

function entryWith(entries: readonly ListedEntry[], id: string): ListedEntry {
  const found = entries.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`The list has no ${id}.`);
  return found;
}

/** The README without the rows that begin with one of these names. */
const without = (...names: string[]) =>
  names.reduce((text, name) => {
    const [row = ''] = new RegExp(`^\\| \\[?${name}.*\\n`, 'm').exec(text) ?? [];
    return replaced(text, row, '');
  }, readmeText);

describe('the list of documents', () => {
  it('has a release, an earlier release, a draft, or one text of each', async () => {
    const byStatus = Map.groupBy(await entriesOf(), ({ status }) => status);
    expect([...byStatus].map(([status, entries]) => [status, entries.map(({ id }) => id)])).toEqual(
      [
        [
          'Latest Release',
          [
            'CLOUDEVENTS-1.0.2',
            'CLOUDEVENTS-AMQP-1.0.2',
            'CLOUDEVENTS-AVRO-1.0.2',
            'CLOUDEVENTS-HTTP-1.0.2',
            'CLOUDEVENTS-JSON-1.0.2',
            'CLOUDEVENTS-KAFKA-1.0.2',
            'CLOUDEVENTS-MQTT-1.0.2',
            'CLOUDEVENTS-NATS-1.0.2',
            'CLOUDEVENTS-PROTOBUF-1.0.2',
            'CLOUDEVENTS-HTTP-WEBHOOK-1.0.2',
            'CLOUDEVENTS-PRIMER-1.0.2',
            // Its row links a tag of its own, and its number is its own as well.
            'CLOUDEVENTS-CESQL-1.0.0',
          ],
        ],
        [
          'Release',
          [
            ...['CLOUDEVENTS-1.0.1', 'CLOUDEVENTS-1.0'],
            ...['CLOUDEVENTS-AMQP-1.0.1', 'CLOUDEVENTS-AMQP-1.0'],
            ...['CLOUDEVENTS-AVRO-1.0.1', 'CLOUDEVENTS-AVRO-1.0'],
            ...['CLOUDEVENTS-HTTP-1.0.1', 'CLOUDEVENTS-HTTP-1.0'],
            ...['CLOUDEVENTS-JSON-1.0.1', 'CLOUDEVENTS-JSON-1.0'],
            ...['CLOUDEVENTS-KAFKA-1.0.1', 'CLOUDEVENTS-KAFKA-1.0'],
            ...['CLOUDEVENTS-MQTT-1.0.1', 'CLOUDEVENTS-MQTT-1.0'],
            ...['CLOUDEVENTS-NATS-1.0.1', 'CLOUDEVENTS-NATS-1.0'],
            ...['CLOUDEVENTS-HTTP-WEBHOOK-1.0.1', 'CLOUDEVENTS-HTTP-WEBHOOK-1.0'],
            ...['CLOUDEVENTS-PRIMER-1.0.1', 'CLOUDEVENTS-PRIMER-1.0'],
          ],
        ],
        [
          'Working Draft',
          [
            'CLOUDEVENTS-draft',
            'CLOUDEVENTS-AMQP-draft',
            'CLOUDEVENTS-AVRO-draft',
            'CLOUDEVENTS-AVRO-COMPACT-draft',
            'CLOUDEVENTS-HTTP-draft',
            'CLOUDEVENTS-JSON-draft',
            'CLOUDEVENTS-KAFKA-draft',
            'CLOUDEVENTS-MQTT-draft',
            'CLOUDEVENTS-NATS-draft',
            'CLOUDEVENTS-WEBSOCKETS-draft',
            'CLOUDEVENTS-PROTOBUF-draft',
            'CLOUDEVENTS-XML-draft',
            'CLOUDEVENTS-HTTP-WEBHOOK-draft',
            'CLOUDEVENTS-PRIMER-draft',
            'CLOUDEVENTS-CESQL-draft',
            'CLOUDEVENTS-SUBSCRIPTIONS-draft',
          ],
        ],
        [
          'Not versioned',
          [
            'CLOUDEVENTS-ADAPTERS',
            'CLOUDEVENTS-SDK',
            'CLOUDEVENTS-EXTENSIONS',
            'CLOUDEVENTS-PROPRIETARY-SPECS',
          ],
        ],
      ],
    );
  });

  it('names each as the document names itself, and as people say it', async () => {
    const entries = await entriesOf();
    const named = [...Map.groupBy(entries, ({ series }) => series)].map(([series, versions]) => {
      expect(new Set(versions.map(({ title }) => title)).size).toBe(1);
      return [series, versions[0]?.title, ...(versions[0]?.aliases ?? [])];
    });
    expect(named).toEqual([
      ['CLOUDEVENTS', 'CloudEvents', 'CloudEvents 1.0.2'],
      [
        ...['CLOUDEVENTS-AMQP', 'AMQP Protocol Binding for CloudEvents'],
        ...['CloudEvents AMQP Protocol Binding 1.0.2', 'CloudEvents AMQP Binding 1.0.2'],
      ],
      [
        ...['CLOUDEVENTS-AVRO', 'Avro Event Format for CloudEvents'],
        ...['CloudEvents AVRO Event Format 1.0.2', 'CloudEvents AVRO Format 1.0.2'],
      ],
      [
        ...['CLOUDEVENTS-AVRO-COMPACT', 'Avro Compact Event Format for CloudEvents'],
        ...['CloudEvents AVRO Compact Event Format draft', 'CloudEvents AVRO Compact Format draft'],
        ...['CloudEvents AVRO Compact Event Format', 'CloudEvents AVRO Compact Format'],
      ],
      [
        ...['CLOUDEVENTS-HTTP', 'HTTP Protocol Binding for CloudEvents'],
        ...['CloudEvents HTTP Protocol Binding 1.0.2', 'CloudEvents HTTP Binding 1.0.2'],
      ],
      [
        ...['CLOUDEVENTS-JSON', 'JSON Event Format for CloudEvents'],
        ...['CloudEvents JSON Event Format 1.0.2', 'CloudEvents JSON Format 1.0.2'],
      ],
      [
        ...['CLOUDEVENTS-KAFKA', 'Kafka Protocol Binding for CloudEvents'],
        ...['CloudEvents Kafka Protocol Binding 1.0.2', 'CloudEvents Kafka Binding 1.0.2'],
      ],
      [
        ...['CLOUDEVENTS-MQTT', 'MQTT Protocol Binding for CloudEvents'],
        ...['CloudEvents MQTT Protocol Binding 1.0.2', 'CloudEvents MQTT Binding 1.0.2'],
      ],
      [
        ...['CLOUDEVENTS-NATS', 'NATS Protocol Binding for CloudEvents'],
        ...['CloudEvents NATS Protocol Binding 1.0.2', 'CloudEvents NATS Binding 1.0.2'],
      ],
      [
        ...['CLOUDEVENTS-WEBSOCKETS', 'WebSockets Protocol Binding for CloudEvents'],
        ...[
          'CloudEvents WebSockets Protocol Binding draft',
          'CloudEvents WebSockets Binding draft',
        ],
        ...['CloudEvents WebSockets Protocol Binding', 'CloudEvents WebSockets Binding'],
      ],
      [
        ...['CLOUDEVENTS-PROTOBUF', 'Protobuf Event Format for CloudEvents'],
        ...['CloudEvents Protobuf Event Format 1.0.2', 'CloudEvents Protobuf Format 1.0.2'],
      ],
      [
        ...['CLOUDEVENTS-XML', 'XML Event Format for CloudEvents'],
        ...['CloudEvents XML Event Format draft', 'CloudEvents XML Format draft'],
        ...['CloudEvents XML Event Format', 'CloudEvents XML Format'],
      ],
      [
        ...['CLOUDEVENTS-HTTP-WEBHOOK', 'HTTP 1.1 Web Hooks for Event Delivery'],
        'CloudEvents Web hook 1.0.2',
      ],
      ['CLOUDEVENTS-PRIMER', 'CloudEvents Primer', 'CloudEvents Primer 1.0.2'],
      ['CLOUDEVENTS-ADAPTERS', 'CloudEvents Adapters', 'CloudEvents Adapters'],
      ['CLOUDEVENTS-SDK', 'CloudEvents SDK Requirements', 'CloudEvents SDK Requirements'],
      [
        ...['CLOUDEVENTS-EXTENSIONS', 'CloudEvents Extension Attributes'],
        'CloudEvents Documented Extensions',
      ],
      [
        'CLOUDEVENTS-PROPRIETARY-SPECS',
        'CloudEvent Specs for Proprietary Protocols and Encodings',
        'CloudEvents Proprietary Specifications',
      ],
      [
        ...['CLOUDEVENTS-CESQL', 'CloudEvents SQL Expression Language'],
        ...['CE SQL 1.0.0', 'CESQL 1.0.0', 'CloudEvents SQL 1.0.0'],
      ],
      [
        ...['CLOUDEVENTS-SUBSCRIPTIONS', 'CloudEvents Subscriptions API'],
        ...['CloudEvents Subscriptions draft', 'CloudEvents Subscriptions'],
      ],
    ]);
  });

  it('reads a release at its tag and a draft at the commit, and shows both where a person would', async () => {
    const entries = await entriesOf();
    const files = (...ids: string[]) =>
      ids.map((id) => {
        const { published, textUrl, url } = entryWith(entries, id);
        return [id, published, url, textUrl];
      });
    const none = undefined;
    const binding = 'cloudevents/bindings/http-protocol-binding.md';
    expect(
      files('CLOUDEVENTS-HTTP-1.0.2', 'CLOUDEVENTS-HTTP-1.0.1', 'CLOUDEVENTS-HTTP-1.0'),
    ).toEqual([
      [
        ...['CLOUDEVENTS-HTTP-1.0.2', '2022-02-06'],
        ...[page(binding, 'ce@v1.0.2'), raw(binding, 'ce@v1.0.2')],
      ],
      // The files were at the root until then.
      [
        ...['CLOUDEVENTS-HTTP-1.0.1', '2020-12-12'],
        ...[
          page('http-protocol-binding.md', 'ce@v1.0.1'),
          raw('http-protocol-binding.md', 'ce@v1.0.1'),
        ],
      ],
      [
        ...['CLOUDEVENTS-HTTP-1.0', '2019-10-24'],
        ...[
          page('http-protocol-binding.md', 'ce@v1.0'),
          raw('http-protocol-binding.md', 'ce@v1.0'),
        ],
      ],
    ]);
    const extensions = 'cloudevents/extensions/README.md';
    const compact = 'cloudevents/working-drafts/avro-compact-format.md';
    expect(
      files('CLOUDEVENTS-HTTP-draft', 'CLOUDEVENTS-AVRO-COMPACT-draft', 'CLOUDEVENTS-EXTENSIONS'),
    ).toEqual([
      ['CLOUDEVENTS-HTTP-draft', none, page(binding), raw(binding)],
      ['CLOUDEVENTS-AVRO-COMPACT-draft', none, page(compact), raw(compact)],
      ['CLOUDEVENTS-EXTENSIONS', none, page(extensions), raw(extensions)],
    ]);
    // The row links the tag alone, and the file is where the draft is.
    expect(files('CLOUDEVENTS-CESQL-1.0.0', 'CLOUDEVENTS-CESQL-draft')).toEqual([
      [
        ...['CLOUDEVENTS-CESQL-1.0.0', '2024-06-17'],
        ...[page('cesql/spec.md', 'cesql@v1.0.0'), raw('cesql/spec.md', 'cesql@v1.0.0')],
      ],
      ['CLOUDEVENTS-CESQL-draft', none, page('cesql/spec.md'), raw('cesql/spec.md')],
    ]);
  });

  it('says of each what stands in its place and what comes after it', async () => {
    const entries = await entriesOf();
    const common = {
      body: 'cloudevents',
      title: 'JSON Event Format for CloudEvents',
      series: 'CLOUDEVENTS-JSON',
    };
    const path = 'cloudevents/formats/json-format.md';
    expect(entries.filter(({ series }) => series === 'CLOUDEVENTS-JSON')).toEqual([
      {
        ...common,
        id: 'CLOUDEVENTS-JSON-1.0.2',
        aliases: ['CloudEvents JSON Event Format 1.0.2', 'CloudEvents JSON Format 1.0.2'],
        version: '1.0.2',
        published: '2022-02-06',
        status: 'Latest Release',
        seriesDefault: true,
        indexable: true,
        url: page(path, 'ce@v1.0.2'),
        textUrl: raw(path, 'ce@v1.0.2'),
        newerInSeries: ['CLOUDEVENTS-JSON-draft'],
      },
      ...[
        ['1.0.1', '2020-12-12'],
        ['1.0', '2019-10-24'],
      ].map(([version, published]) => ({
        ...common,
        id: `CLOUDEVENTS-JSON-${version}`,
        aliases: [`CloudEvents JSON Event Format ${version}`, `CloudEvents JSON Format ${version}`],
        version,
        published,
        status: 'Release',
        seriesDefault: false,
        indexable: false,
        url: page('json-format.md', `ce@v${version}`),
        textUrl: raw('json-format.md', `ce@v${version}`),
        newerInSeries: ['CLOUDEVENTS-JSON-1.0.2'],
        editionInForce: 'CLOUDEVENTS-JSON-1.0.2',
      })),
      {
        ...common,
        id: 'CLOUDEVENTS-JSON-draft',
        aliases: ['CloudEvents JSON Event Format draft', 'CloudEvents JSON Format draft'],
        status: 'Working Draft',
        seriesDefault: false,
        indexable: false,
        url: page(path),
        textUrl: raw(path),
      },
    ]);
  });

  it('has one entry of each document for a citation without a version', async () => {
    const usual = (await entriesOf()).filter(({ seriesDefault }) => seriesDefault);
    expect(new Set(usual.map(({ series }) => series)).size).toBe(20);
    expect(usual).toHaveLength(20);
    // Those that were never released.
    expect(usual.filter(({ version }) => version === undefined).map(({ id }) => id)).toEqual([
      'CLOUDEVENTS-AVRO-COMPACT-draft',
      'CLOUDEVENTS-WEBSOCKETS-draft',
      'CLOUDEVENTS-XML-draft',
      'CLOUDEVENTS-ADAPTERS',
      'CLOUDEVENTS-SDK',
      'CLOUDEVENTS-EXTENSIONS',
      'CLOUDEVENTS-PROPRIETARY-SPECS',
      'CLOUDEVENTS-SUBSCRIPTIONS-draft',
    ]);
  });

  it('puts the newest releases and the two texts about CloudEvents itself into the index', async () => {
    const entries = await entriesOf();
    expect(entries.filter(({ indexable }) => indexable).map(({ id }) => id)).toEqual(
      [
        ...entries.filter(({ status }) => status === 'Latest Release').slice(0, 11),
        ...['CLOUDEVENTS-SDK', 'CLOUDEVENTS-EXTENSIONS', 'CLOUDEVENTS-CESQL-1.0.0'],
      ].map((each) => (typeof each === 'string' ? each : each.id)),
    );
  });

  it('is current unless a later release has taken its place', async () => {
    const entries = [...catalogEntries(await entriesOf()).values()];
    expect(entries).toHaveLength(52);
    const count = (isCurrent: boolean, isDraft: boolean) =>
      entries.filter(
        ({ currency }) => currency.isCurrent === isCurrent && currency.isDraft === isDraft,
      ).length;
    // The 12 releases and the 4 texts without versions, the 16 drafts, and the 20 earlier releases.
    expect([count(true, false), count(true, true), count(false, false)]).toEqual([16, 16, 20]);
    expect(entries.flatMap(({ currency }) => currency.supersededBy)).toEqual([]);
  });

  it('leaves out names from before 1.0, though GitHub has them for releases', async () => {
    const releases = JSON.parse(releasesText) as { prerelease: boolean; tag_name: string }[];
    expect(
      releases.filter(({ prerelease }) => !prerelease).map(({ tag_name }) => tag_name),
    ).toEqual(['ce@v1.0.2', 'ce@v1.0.1', 'ce@v1.0', 'cesql@v1.0.0', 'v1.0-rc1', 'v0.3', 'v0.2']);
    const versions = new Set((await entriesOf()).map(({ version }) => version));
    expect([...versions].sort()).toEqual(['1.0', '1.0.0', '1.0.1', '1.0.2', undefined]);
  });

  it('has no release of the WebSockets binding, which no README says was released', async () => {
    const rows = ['main', '1.0.2', '1.0.1'].map(
      (name) =>
        /^\| WebSockets Protocol Binding *\| *(\S*) *\|/m.exec(
          fixtureText(`cloudevents/README.${name}.md`),
        )?.[1],
    );
    expect(rows).toEqual(['-', '-', '-']);
    // The file at the tag says that it is version 1.0.2.
    expect(fixtureText('cloudevents/websockets-protocol-binding.1.0.2.md')).toMatch(
      /^# WebSockets Protocol Binding for CloudEvents - Version 1\.0\.2$/m,
    );
    const entries = await entriesOf();
    expect(entries.filter(({ id }) => id.includes('WEBSOCKETS')).map(({ id }) => id)).toEqual([
      'CLOUDEVENTS-WEBSOCKETS-draft',
    ]);
  });
});

/** The addresses of some requests, for those that go out together. */
const addresses = (requests: readonly { url: string }[]) => requests.map(({ url }) => url).sort();
/** GitHub's record of a release, under another tag. */
const releaseLike = (tag: string, like: string, published: string) => {
  const releases = JSON.parse(releasesText) as Record<string, unknown>[];
  const record = releases.find(({ tag_name }) => tag_name === like);
  if (record === undefined) throw new Error(`GitHub has no release ${like}.`);
  return json(JSON.stringify([...releases, { ...record, tag_name: tag, published_at: published }]));
};

describe('reading the list', () => {
  it('takes two requests, and then the README of main and of each release', async () => {
    const { list, requests } = load();
    expect(await list).toMatchObject({
      state: 'loaded',
      stamp: { readAt: READ_AT, etag: expect.stringMatching(/^"[0-9a-f]{64}"$/) },
    });
    expect(addresses(requests.slice(0, 2))).toEqual([HEAD, RELEASES].sort());
    expect(addresses(requests.slice(2))).toEqual(
      [
        README,
        raw('README.md', 'ce@v1.0'),
        raw('README.md', 'ce@v1.0.1'),
        raw('README.md', 'ce@v1.0.2'),
      ].sort(),
    );
    // GitHub counts a conditional request like any other, so none is sent.
    expect(requests.filter((request) => Object.keys(request).length > 1)).toEqual([]);
  });

  it('takes no more than those two while main and the releases are the same', async () => {
    const first = await load().list;
    const { list, requests } = load({}, first.stamp.etag);
    expect(await list).toEqual({ state: 'unchanged', stamp: { ...first.stamp, readAt: READ_AT } });
    expect(addresses(requests)).toEqual([HEAD, RELEASES].sort());
  });

  it('starts again when main has moved, or when there is another release', async () => {
    const { etag } = (await load().list).stamp;
    const moved = MAIN.replace('71ff', '82ee');
    const later = load(
      { [HEAD]: markdown(moved), [raw('README.md', moved)]: markdown(readmeText) },
      etag,
    );
    const [first] = listedIn(await later.list);
    expect(first?.id).toBe('CLOUDEVENTS-1.0.2');
    expect(entryWith(listedIn(await later.list), 'CLOUDEVENTS-draft').textUrl).toBe(
      raw('cloudevents/spec.md', moved),
    );
    const released = load(
      { [RELEASES]: releaseLike('cesql@v1.1.0', 'cesql@v1.0.0', '2026-12-24T00:30:00Z') },
      etag,
    );
    expect((await released.list).state).toBe('loaded');
  });

  it('may give 18 documents and no fewer', async () => {
    const entries = await entriesWith(without('XML Event Format', 'Subscriptions'));
    expect(new Set(entries.map(({ series }) => series)).size).toBe(18);
    await expect(
      entriesWith(without('XML Event Format', 'Subscriptions', 'WebSockets')),
    ).rejects.toMatchObject(unavailable(README));
  });

  it('needs three releases of the specification', async () => {
    const releases = JSON.parse(releasesText) as { tag_name: string }[];
    const two = releases.filter(({ tag_name }) => tag_name !== 'ce@v1.0');
    expect(two).toHaveLength(7);
    await expect(entriesOf({ [RELEASES]: json(JSON.stringify(two)) })).rejects.toMatchObject(
      unavailable(README),
    );
  });

  it.each([
    ['empty', ''],
    ['an error page', '<!DOCTYPE html>\n<title>Unicorn! &middot; GitHub</title>\n'],
    ['without its tables', readmeText.replace(/^\|.*\n/gm, '')],
    ['without the names of its columns', replaced(readmeText, 'Latest Release', 'Newest')],
    [
      'without a release of the specification',
      replaced(
        readmeText,
        '[v1.0.2](https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md)',
        '-',
      ),
    ],
    [
      'with a release under a name that moves',
      replaced(readmeText, 'tree/cesql@v1.0.0', 'tree/cesql@stable'),
    ],
    [
      'with a document in another place',
      replaced(readmeText, '(cesql/spec.md)', '(https://example.org/cesql/spec.md)'),
    ],
  ])('fails when the README of main is one %s', async (_, text) => {
    await expect(entriesWith(text)).rejects.toMatchObject(unavailable(README));
  });

  it('fails when one of the answers is missing or is something else', async () => {
    const tagged = raw('README.md', 'ce@v1.0.1');
    await expect(entriesOf({ [tagged]: { status: 404 } })).rejects.toMatchObject(
      unavailable(tagged),
    );
    await expect(entriesOf({ [tagged]: markdown('') })).rejects.toMatchObject(unavailable(tagged));
    await expect(entriesOf({ [HEAD]: markdown('Not Found') })).rejects.toMatchObject(
      unavailable(HEAD),
    );
    await expect(entriesOf({ [RELEASES]: json('{"message":"Not Found"}') })).rejects.toMatchObject(
      unavailable(RELEASES),
    );
    await expect(entriesOf({ [HEAD]: { fails: unreachable(HEAD) } })).rejects.toMatchObject(
      unavailable(HEAD),
    );
  });

  it('ends when the caller goes', async () => {
    const gone = new Error('The caller has gone.');
    const { io } = fakeHosts(repository(), AbortSignal.abort(gone));
    await expect(cloudeventsAdapter.loadList('cloudevents', undefined, io)).rejects.toBe(gone);
  });

  it('is asked for by one name', async () => {
    const { io, requests } = fakeHosts({});
    await expect(cloudeventsAdapter.loadList('ce', undefined, io)).rejects.toThrow('no list "ce"');
    expect(requests).toEqual([]);
    expect(cloudeventsAdapter.lists).toEqual([
      { id: 'cloudevents', bodies: ['cloudevents'], refreshHours: 24 },
    ]);
  });
});

/** What the repository could have one day. The rows and records are the publisher's, with another number. */
describe('a later state of the repository', () => {
  const standing = (entries: readonly ListedEntry[], series: string) =>
    entries
      .filter((entry) => entry.series === series)
      .map(({ editionInForce, id, published, seriesDefault, status }) => [
        id,
        status,
        published,
        seriesDefault,
        editionInForce,
      ]);
  const none = undefined;

  it('has the earlier release of a document with tags of its own, which no README lists', async () => {
    const entries = await entriesOf({
      [RELEASES]: releaseLike('cesql@v1.1.0', 'cesql@v1.0.0', '2026-12-24T00:30:00Z'),
      [README]: markdown(replaced(readmeText, 'cesql@v1.0.0', 'cesql@v1.1.0')),
    });
    const latest = 'CLOUDEVENTS-CESQL-1.1.0';
    expect(standing(entries, 'CLOUDEVENTS-CESQL')).toEqual([
      [latest, 'Latest Release', '2026-12-24', true, none],
      ['CLOUDEVENTS-CESQL-1.0.0', 'Release', '2024-06-17', false, latest],
      ['CLOUDEVENTS-CESQL-draft', 'Working Draft', none, false, none],
    ]);
    expect(entryWith(entries, 'CLOUDEVENTS-CESQL-1.0.0')).toMatchObject({
      version: '1.0.0',
      textUrl: raw('cesql/spec.md', 'cesql@v1.0.0'),
    });
    expect(entries).toHaveLength(53);
  });

  it('orders releases by number, and not as text', async () => {
    const [tag, readme] = ['ce@v1.0.10', fixtureText('cloudevents/README.1.0.2.md')];
    const entries = await entriesOf({
      [RELEASES]: releaseLike(tag, 'ce@v1.0.2', '2027-02-01T00:00:00Z'),
      [README]: markdown(replaced(readmeText, 'v1.0.2', 'v1.0.10')),
      [raw('README.md', tag)]: markdown(replaced(readme, 'v1.0.2', 'v1.0.10')),
    });
    const latest = 'CLOUDEVENTS-HTTP-1.0.10';
    expect(standing(entries, 'CLOUDEVENTS-HTTP')).toEqual([
      [latest, 'Latest Release', '2027-02-01', true, none],
      ['CLOUDEVENTS-HTTP-1.0.2', 'Release', '2022-02-06', false, latest],
      ['CLOUDEVENTS-HTTP-1.0.1', 'Release', '2020-12-12', false, latest],
      ['CLOUDEVENTS-HTTP-1.0', 'Release', '2019-10-24', false, latest],
      ['CLOUDEVENTS-HTTP-draft', 'Working Draft', none, false, none],
    ]);
  });

  it('takes a tag of another family for no release of a document that has none', async () => {
    const tag = releaseLike('subscriptions@v0.1.0', 'cesql@v1.0.0', '2026-12-24T00:30:00Z');
    const entries = await entriesOf({ [RELEASES]: tag });
    expect(entries.map(({ id }) => id)).toEqual((await entriesOf()).map(({ id }) => id));
  });

  it('finds the same file by a link in another form', async () => {
    const link = replaced(
      readmeText,
      '(subscriptions/spec.md)',
      '(./subscriptions/spec.md#abstract)',
    );
    expect(entryWith(await entriesWith(link), 'CLOUDEVENTS-SUBSCRIPTIONS-draft')).toMatchObject({
      url: page('subscriptions/spec.md'),
      textUrl: raw('subscriptions/spec.md'),
    });
  });

  it('keeps the releases of a document that main no longer lists', async () => {
    const entries = await entriesWith(without('NATS Protocol Binding'));
    expect(standing(entries, 'CLOUDEVENTS-NATS')).toEqual([
      ['CLOUDEVENTS-NATS-1.0.2', 'Release', '2022-02-06', true, none],
      ['CLOUDEVENTS-NATS-1.0.1', 'Release', '2020-12-12', false, none],
      ['CLOUDEVENTS-NATS-1.0', 'Release', '2019-10-24', false, none],
    ]);
    expect(entryWith(entries, 'CLOUDEVENTS-NATS-1.0.2').title).toBe(
      'NATS Protocol Binding for CloudEvents',
    );
  });
});

/** The text of a file in `tests/fixtures/cloudevents/`. */
const file = (name: string, etag?: string): FakePage => ({
  ...markdown(fixtureText(`cloudevents/${name}.md`)),
  ...(etag !== undefined && { etag }),
});
const EXTENSIONS = 'cloudevents/extensions/';
const extensions = (names = ['README', 'dataref', 'distributed-tracing', 'partitioning']) =>
  Object.fromEntries(
    names.map((name) => [raw(`${EXTENSIONS}${name}.md`), file(`extensions/${name}`)]),
  );

async function read(
  id: string,
  pages: Record<string, FakePage>,
  request: Omit<ReadRequest, 'entry'> = {},
) {
  const entry = entryIn(catalogEntries(await entriesOf()), id);
  const { io, requests } = fakeHosts(pages);
  return { result: cloudeventsAdapter.read?.({ entry, ...request }, io), requests };
}
async function documentOf(...read_: Parameters<typeof read>): Promise<ParsedDocument> {
  const answer = await (await read(...read_)).result;
  if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
  return answer.document;
}
function sectionIn({ sections }: ParsedDocument, id: string): ParsedSection {
  const found = sections.find((section) => section.id === id);
  if (found === undefined) throw new Error(`There is no section ${id}.`);
  return found;
}
/** The outline of a document as rows. */
const outline = ({ sections }: ParsedDocument) =>
  sections.map(({ heading, id, level, number, parent, role }) => [
    id,
    number,
    heading,
    level,
    parent,
    role,
  ]);

const SPEC = raw('cloudevents/spec.md', 'ce@v1.0.2');
const KEYWORDS =
  '"MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in';

describe('the text of the specification', () => {
  const specification = () => documentOf('CLOUDEVENTS-1.0.2', { [SPEC]: file('spec.1.0.2') });

  it('is one file, read at the tag of the release', async () => {
    const { requests, result } = await read('CLOUDEVENTS-1.0.2', {
      [SPEC]: file('spec.1.0.2', 'W/"spec"'),
    });
    const url = page('cloudevents/spec.md', 'ce@v1.0.2');
    expect(await result).toEqual({
      state: 'read',
      document: {
        entryId: 'CLOUDEVENTS-1.0.2',
        version: '1.0.2',
        isLatest: true,
        partial: false,
        sections: expect.any(Array),
        stamp: { etag: 'W/"spec"', readAt: READ_AT },
        convention: {
          quote: `The key words ${KEYWORDS} RFC 2119.`,
          url: `${url}#notational-conventions`,
          caseRule: 'upper',
        },
      },
    });
    expect(requests).toEqual([{ url: SPEC }]);
  });

  it('has a section for each heading, those at its first level after the title included', async () => {
    const none = undefined;
    const [conventions, attributes] = ['notations-and-terminology', 'context-attributes'];
    expect(outline(await specification())).toEqual([
      ['front', none, 'CloudEvents - Version 1.0.2', 1, none, 'front'],
      ['abstract', none, 'Abstract', 1, none, 'body'],
      ['table-of-contents', none, 'Table of Contents', 1, none, 'toc'],
      [conventions, none, 'Notations and Terminology', 1, none, 'body'],
      ['notational-conventions', none, 'Notational Conventions', 2, conventions, 'body'],
      ['terminology', none, 'Terminology', 2, conventions, 'body'],
      ['occurrence', none, 'Occurrence', 3, 'terminology', 'body'],
      ['event', none, 'Event', 3, 'terminology', 'body'],
      ['protocol-binding', none, 'Protocol Binding', 3, 'terminology', 'body'],
      [attributes, none, 'Context Attributes', 1, none, 'body'],
      ['type-system', none, 'Type System', 2, attributes, 'body'],
      ['required-attributes', none, 'REQUIRED Attributes', 2, attributes, 'body'],
      ['id', none, 'id', 3, 'required-attributes', 'body'],
      ['size-limits', none, 'Size Limits', 1, none, 'body'],
      ['example', none, 'Example', 1, none, 'body'],
    ]);
  });

  it('defines a term in the first paragraph under its heading', async () => {
    const document = await specification();
    const kinds = ['occurrence', 'event', 'protocol-binding', 'id'].map((id) =>
      sectionIn(document, id).blocks.map(({ kind, terms }) => [kind, terms?.join()]),
    );
    const none = undefined;
    expect(kinds.slice(0, 3)).toEqual([
      [['definition', 'Occurrence']],
      [['definition', 'Event']],
      [
        ['definition', 'Protocol Binding'],
        ['paragraph', none],
      ],
    ]);
    expect(kinds[3]?.every(([kind]) => kind === 'list_item')).toBe(true);
  });

  it('keeps how deep an item is, and the exact lines of code', async () => {
    const document = await specification();
    expect(sectionIn(document, 'id').blocks.map(({ depth, text }) => [depth, text])).toEqual([
      [1, 'Type: String'],
      [
        1,
        'Description: Identifies the event. Producers MUST ensure that source + id is unique for each distinct event. If a duplicate event is re-sent (e.g. due to a network error) it MAY have the same id. Consumers MAY assume that Events with identical source and id are duplicates.',
      ],
      [1, 'Constraints:'],
      [2, 'REQUIRED'],
      [2, 'MUST be a non-empty string'],
      [2, 'MUST be unique within the scope of the producer'],
      [1, 'Examples:'],
      [2, 'An event counter maintained by the producer'],
      [2, 'A UUID'],
    ]);
    const [, code] = sectionIn(document, 'example').blocks;
    expect(code).toMatchObject({ kind: 'code' });
    expect(code?.text.split('\n').slice(0, 2)).toEqual(['{', '    "specversion" : "1.0",']);
    expect(code?.text.split('\n').slice(-2)).toEqual(['    "data" : "<much wow=\\"xml\\"/>"', '}']);
  });

  it('is not read again at a tag, which never moves', async () => {
    const have = { readAt: '2026-12-01T00:00:00.000Z' };
    const { requests, result } = await read('CLOUDEVENTS-1.0.2', {}, { have });
    expect(await result).toEqual({ state: 'unchanged' });
    expect(requests).toEqual([]);
  });
});

describe('the text of the other documents', () => {
  it('has the number and the commit of a draft, and leads to main', async () => {
    const path = 'cloudevents/bindings/websockets-protocol-binding.md';
    const document = await documentOf('CLOUDEVENTS-WEBSOCKETS-draft', {
      [raw(path)]: file('websockets-protocol-binding.main'),
    });
    expect(document).toMatchObject({ version: MAIN, isLatest: true });
    const none = undefined;
    const mapping = '3-websocket-message-mapping';
    expect(outline(document)).toEqual([
      [
        ...['front', none, 'WebSockets Protocol Binding for CloudEvents - Version 1.0.3-wip'],
        ...[1, none, 'front'],
      ],
      ['abstract', none, 'Abstract', 1, none, 'body'],
      ['1-introduction', '1', 'Introduction', 1, none, 'body'],
      ['11-conformance', '1.1', 'Conformance', 2, '1-introduction', 'body'],
      [
        '15-cloudevents-subprotocols',
        '1.5',
        'CloudEvents Subprotocols',
        2,
        '1-introduction',
        'body',
      ],
      [
        ...['2-use-of-cloudevents-attributes', '2', 'Use of CloudEvents Attributes', 1],
        ...[none, 'body'],
      ],
      [mapping, '3', 'WebSocket Message Mapping', 1, none, 'body'],
      ['31-event-data-encoding', '3.1', 'Event Data Encoding', 2, mapping, 'body'],
      ['4-references', '4', 'References', 1, none, 'references'],
    ]);
    expect(sectionIn(document, '31-event-data-encoding')).toMatchObject({
      anchor: '31-event-data-encoding',
      url: `${page(path)}#31-event-data-encoding`,
    });
    expect(sectionIn(document, '15-cloudevents-subprotocols').blocks[1]).toEqual({
      kind: 'table',
      headerRows: 1,
      text: [
        'Subprotocol\tEvent format\tFrame Type',
        'cloudevents.json\tJSON event format\tText',
        'cloudevents.avro\tAVRO event format\tBinary',
        'cloudevents.proto\tProtobuf event format\tBinary',
      ].join('\n'),
    });
  });

  it('is that of its own release for the SQL dialect, with its suggestions as information', async () => {
    const document = await documentOf('CLOUDEVENTS-CESQL-1.0.0', {
      [raw('cesql/spec.md', 'cesql@v1.0.0')]: file('cesql.1.0.0'),
    });
    expect(document).toMatchObject({
      version: '1.0.0',
      convention: { quote: `The key words ${KEYWORDS} RFC2119.`, caseRule: 'upper' },
    });
    expect(
      document.sections.filter(({ informative }) => informative).map(({ number }) => number),
    ).toEqual(['4', '4.1']);
    expect(sectionIn(document, '345-in-operator').blocks[0]).toEqual({
      kind: 'table',
      headerRows: 1,
      text: [
        'Definition\tSemantics',
        'x IN (y1, y2, ...): Any x Any^n -> Boolean, n > 0\tReturns true if x is equal to an element in the Set of yN elements',
        'x NOT IN (y1, y2, ...): Any x Any^n -> Boolean, n > 0\tSame as NOT (x IN set)',
      ].join('\n'),
    });
  });

  it('has one text at the commit when the publisher keeps no versions of it', async () => {
    const url = raw('cloudevents/proprietary-specs.md');
    const { requests, result } = await read('CLOUDEVENTS-PROPRIETARY-SPECS', {
      [url]: file('proprietary-specs', 'W/"proprietary"'),
    });
    const answer = await result;
    if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
    expect({ ...answer.document, sections: outline(answer.document) }).toEqual({
      entryId: 'CLOUDEVENTS-PROPRIETARY-SPECS',
      version: MAIN,
      isLatest: true,
      partial: false,
      stamp: { etag: 'W/"proprietary"', readAt: READ_AT },
      sections: [
        [
          ...['front', undefined, 'CloudEvent Specs for Proprietary Protocols and Encodings'],
          ...[1, undefined, 'front'],
        ],
      ],
    });
    expect(requests).toEqual([{ url }]);
  });

  it.each([
    ['CLOUDEVENTS-1.0.2', SPEC, 'spec.1.0.2'],
    [
      'CLOUDEVENTS-WEBSOCKETS-draft',
      raw('cloudevents/bindings/websockets-protocol-binding.md'),
      'websockets-protocol-binding.main',
    ],
    ['CLOUDEVENTS-CESQL-1.0.0', raw('cesql/spec.md', 'cesql@v1.0.0'), 'cesql.1.0.0'],
    ['CLOUDEVENTS-PROPRIETARY-SPECS', raw('cloudevents/proprietary-specs.md'), 'proprietary-specs'],
  ])('has every word of its file, in order: %s', async (id, url, name) => {
    const { sections } = await documentOf(id, { [url]: file(name) });
    const words = sectionWords(sections);
    expect(words).toEqual(markdownWords(fixtureText(`cloudevents/${name}.md`)));
    expect(words.length).toBeGreaterThan(100);
  });
});

describe('the extensions', () => {
  const extensionPage = (name: string, ref = 'main') => page(`${EXTENSIONS}${name}.md`, ref);

  it('are the README and then each page that it lists beside it', async () => {
    const { requests, result } = await read('CLOUDEVENTS-EXTENSIONS', extensions());
    const answer = await result;
    if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
    expect(requests[0]).toEqual({ url: raw(`${EXTENSIONS}README.md`) });
    expect(addresses(requests.slice(1))).toEqual(
      ['dataref', 'distributed-tracing', 'partitioning'].map((name) =>
        raw(`${EXTENSIONS}${name}.md`),
      ),
    );
    // It links files of other folders too, which aren't among them.
    expect(fixtureText('cloudevents/extensions/README.md')).toContain('](../spec.md)');
    const { sections, ...document } = answer.document;
    expect(document).toEqual({
      entryId: 'CLOUDEVENTS-EXTENSIONS',
      version: MAIN,
      isLatest: true,
      partial: false,
      stamp: { etag: `"${MAIN}"`, readAt: READ_AT },
      // The README only limits what the keywords apply to. Every page says how to read them.
      convention: {
        quote: `As with the main CloudEvents specification, the key words ${KEYWORDS} RFC 2119.`,
        url: `${extensionPage('dataref')}#notational-conventions`,
        caseRule: 'upper',
      },
    });
    expect(sections.map(({ id, level, parent = '', url }) => [id, level, parent, url])).toEqual([
      ['front', 1, '', `${extensionPage('README')}#cloudevents-extension-attributes`],
      ['usage', 1, '', `${extensionPage('README')}#usage`],
      ['known-extensions', 1, '', `${extensionPage('README')}#known-extensions`],
      ['dataref', 1, '', `${extensionPage('dataref')}#dataref-claim-check-pattern`],
      [
        ...['dataref#notational-conventions', 2, 'dataref'],
        `${extensionPage('dataref')}#notational-conventions`,
      ],
      ['dataref#attributes', 2, 'dataref', `${extensionPage('dataref')}#attributes`],
      ['dataref#dataref', 3, 'dataref#attributes', `${extensionPage('dataref')}#dataref`],
      ['dataref#examples', 2, 'dataref', `${extensionPage('dataref')}#examples`],
      [
        'distributed-tracing',
        1,
        '',
        `${extensionPage('distributed-tracing')}#distributed-tracing-extension`,
      ],
      [
        ...['distributed-tracing#notational-conventions', 2, 'distributed-tracing'],
        `${extensionPage('distributed-tracing')}#notational-conventions`,
      ],
      [
        ...['distributed-tracing#attributes', 2, 'distributed-tracing'],
        `${extensionPage('distributed-tracing')}#attributes`,
      ],
      [
        ...['distributed-tracing#traceparent', 3, 'distributed-tracing#attributes'],
        `${extensionPage('distributed-tracing')}#traceparent`,
      ],
      [
        ...['distributed-tracing#using-the-distributed-tracing-extension', 2],
        ...[
          'distributed-tracing',
          `${extensionPage('distributed-tracing')}#using-the-distributed-tracing-extension`,
        ],
      ],
      ['partitioning', 1, '', `${extensionPage('partitioning')}#partitioning-extension`],
      [
        ...['partitioning#notational-conventions', 2, 'partitioning'],
        `${extensionPage('partitioning')}#notational-conventions`,
      ],
      ['partitioning#attributes', 2, 'partitioning', `${extensionPage('partitioning')}#attributes`],
      [
        ...['partitioning#partitionkey', 3, 'partitioning#attributes'],
        `${extensionPage('partitioning')}#partitionkey`,
      ],
    ]);
  });

  it('keep a second paragraph and a list inside the item they belong to', async () => {
    const document = await documentOf('CLOUDEVENTS-EXTENSIONS', extensions());
    const { blocks } = sectionIn(document, 'dataref#dataref');
    expect(blocks.map(({ depth, kind, text }) => [kind, depth, text.slice(0, 32)])).toEqual([
      ['list_item', 1, 'Type: URI-reference'],
      ['list_item', 1, 'Description: A reference to a lo'],
      ['paragraph', 1, 'Known as the "Claim Check Patter'],
      ['list_item', 2, 'If the Data is too large to be i'],
      ['list_item', 2, 'If the consumer wants to verify '],
      ['list_item', 2, 'If the Data MUST only be viewed '],
      ['paragraph', 1, 'If this attribute is used, the i'],
      ['list_item', 1, 'Constraints:'],
      ['list_item', 2, 'REQUIRED'],
    ]);
    // The file has a tab before "consumer".
    expect(blocks[5]?.text).toBe(
      'If the Data MUST only be viewed by trusted consumers (e.g. personally identifiable information), only a trusted consumer can retrieve it using this attribute and a pre-shared secret.',
    );
  });

  it('have every word of their files, in order', async () => {
    const names = ['README', 'dataref', 'distributed-tracing', 'partitioning'];
    const { sections } = await documentOf('CLOUDEVENTS-EXTENSIONS', extensions());
    const words = sectionWords(sections);
    expect(words).toEqual(
      names.flatMap((name) => markdownWords(fixtureText(`cloudevents/extensions/${name}.md`))),
    );
    expect(words.length).toBeGreaterThan(700);
  });

  it('are read as the README and one page for an address on that page', async () => {
    const { requests, result } = await read('CLOUDEVENTS-EXTENSIONS', extensions(), {
      addresses: [{ kind: 'text', value: 'partitioning#partitionkey' }],
    });
    expect(await result).toMatchObject({ state: 'read', document: { partial: true } });
    expect(requests).toEqual([
      { url: raw(`${EXTENSIONS}README.md`) },
      { url: raw(`${EXTENSIONS}partitioning.md`) },
    ]);
  });

  it('are the same while the commit is, and a failure when a page is missing', async () => {
    const have = { etag: `"${MAIN}"`, readAt: '2026-12-23T00:00:00.000Z' };
    const held = await read('CLOUDEVENTS-EXTENSIONS', {}, { have });
    expect(await held.result).toEqual({ state: 'unchanged' });
    expect(held.requests).toEqual([]);
    const url = raw(`${EXTENSIONS}dataref.md`);
    const { result } = await read('CLOUDEVENTS-EXTENSIONS', {
      ...extensions(),
      [url]: { status: 404 },
    });
    await expect(result).rejects.toMatchObject(unavailable(url));
  });

  it('are like the adapters, whose README writes its links in another way', async () => {
    const folder = 'cloudevents/adapters/';
    expect(fixtureText('cloudevents/adapters/README.md')).toContain('(./aws-s3.md)');
    const document = await documentOf(
      'CLOUDEVENTS-ADAPTERS',
      Object.fromEntries(
        ['README', 'aws-s3', 'couchdb'].map((name) => [
          raw(`${folder}${name}.md`),
          file(`adapters/${name}`),
        ]),
      ),
    );
    expect(document.sections.map(({ heading, id }) => [id, heading])).toEqual([
      ['front', 'CloudEvents Adapters'],
      ['aws-s3', 'AWS Simple Storage Service CloudEvents Adapter'],
      ['couchdb', 'CouchDB CloudEvents Adapter'],
      ['couchdb#db_changes', '/db/_changes'],
      ['couchdb#update', 'Update'],
    ]);
    expect(document).not.toHaveProperty('convention');
  });
});

describe('a text that is not there', () => {
  it('is a broken link for the version in the list, and no version for another', async () => {
    const missing: FakePage = { ...markdown('404: Not Found'), status: 404 };
    const { requests, result } = await read('CLOUDEVENTS-1.0.2', { [SPEC]: missing });
    expect(await result).toEqual({ state: 'unreadable', why: 'broken_link' });
    expect(requests).toEqual([{ url: SPEC }]);
    const version = { version: '1.0.3', url: page('cloudevents/spec.md'), isLatest: false };
    const other = await read('CLOUDEVENTS-1.0.2', {}, { version });
    expect(await other.result).toEqual({ state: 'no_such_version' });
    expect(other.requests).toEqual([]);
  });

  it.each([
    ['an empty body', ''],
    ['an error page', '<!DOCTYPE html>\n<title>Unicorn! &middot; GitHub</title>\n'],
  ])('is a failure when the host sends %s', async (_, body) => {
    const { result } = await read('CLOUDEVENTS-1.0.2', { [SPEC]: markdown(body) });
    await expect(result).rejects.toMatchObject({
      code: -32000,
      data: { reason: 'source_unavailable' },
    });
  });
});

describe('the versions of a document', () => {
  const versionsOf = async (id: string, pages: Record<string, FakePage> = {}, until?: string) => {
    const entry = entryIn(catalogEntries(await entriesOf()), id);
    const { io, requests } = fakeHosts(pages);
    const versions =
      until === undefined
        ? await cloudeventsAdapter.versions?.(entry, io)
        : await cloudeventsAdapter.versionAt?.(entry, until, io);
    return { versions, requests };
  };
  const answer = json(fixtureText('github/commits.json'));

  it('are one for a release, in force from its day on', async () => {
    const release = {
      version: '1.0.2',
      published: '2022-02-06',
      isLatest: true,
      url: page('cloudevents/spec.md', 'ce@v1.0.2'),
      textUrl: SPEC,
    };
    expect(await versionsOf('CLOUDEVENTS-1.0.2')).toEqual({ versions: [release], requests: [] });
    expect((await versionsOf('CLOUDEVENTS-1.0.2', {}, '2022-02-06')).versions).toEqual(release);
    expect((await versionsOf('CLOUDEVENTS-1.0.2', {}, '2022-02-05')).versions).toBeUndefined();
  });

  it.each([
    // One file, and a folder of them.
    ['CLOUDEVENTS-HTTP-draft', 'cloudevents/bindings/http-protocol-binding.md'],
    ['CLOUDEVENTS-EXTENSIONS', 'cloudevents/extensions'],
    ['CLOUDEVENTS-ADAPTERS', 'cloudevents/adapters'],
    ['CLOUDEVENTS-SDK', 'cloudevents/SDK.md'],
  ])('are the commits to what %s is made of', async (id, path) => {
    const url = commits(path, 'per_page=100', REPO);
    const { requests, versions } = await versionsOf(id, { [url]: answer });
    expect(requests).toEqual([{ url }]);
    expect(versions).toHaveLength(3);
    const day = commits(path, 'per_page=1&until=2024-10-13T23%3A59%3A59Z', REPO);
    const at = await versionsOf(id, { [day]: answer }, '2024-10-13');
    expect(at.requests).toEqual([{ url: day }]);
    expect(at.versions).toMatchObject({ published: '2024-10-13', isLatest: false });
    // A day that isn't over has the text of the list.
    const now = await versionsOf(id, {}, '9999-12-31');
    expect(now.versions).toMatchObject({ version: MAIN, isLatest: true });
    expect(now.requests).toEqual([]);
  });
});

describe('the changes that the publisher states', () => {
  const NOTES = raw('cloudevents/RELEASE_NOTES.md', 'main');
  const CESQL_NOTES = raw('cesql/RELEASE_NOTES.md', 'main');
  const changesBetween = async (older: string, newer: string, changed?: FakePage) => {
    const { io, requests } = fakeHosts({
      [NOTES]: changed ?? file('RELEASE_NOTES'),
      [CESQL_NOTES]: file('RELEASE_NOTES.cesql'),
    });
    const text = (entryId: string) => ({ entryId }) as ParsedDocument;
    const stated = await cloudeventsAdapter.statedChanges?.(text(older), text(newer), io);
    return { changes: stated?.changes ?? [], requests, stated };
  };
  const notes = page('cloudevents/RELEASE_NOTES.md');

  it('are the notes of each release after the older one, oldest first', async () => {
    const { requests, stated } = await changesBetween('CLOUDEVENTS-1.0', 'CLOUDEVENTS-1.0.2');
    expect(stated).toEqual({
      changes: [
        {
          title: 'v1.0.1 - 2020/12/12',
          url: `${notes}#v101---20201212`,
          text: [
            '- Add protobuf format as a sub-protocol (#721)',
            '- Allow JSON values to be null, meaning unset (#713)',
            '- [Primer] Adding a Non-Goal w.r.t Security (#712)',
            '- WebSockets protocol binding (#697)',
            '- Paragraph about nested events to the primer (#567)',
            '- add rules for changing Admins- #564',
          ].join('\n\n'),
        },
        {
          title: 'v1.0.2 - 2022/02/05',
          url: `${notes}#v102---20220205`,
          text: [
            '- Add C# namespace option to proto (#937)',
            '- Tweak SDK requirements wording (#915)',
            '- Re-organized repo directory structure (#904/#905)',
          ].join('\n\n'),
        },
      ],
    });
    expect(requests).toEqual([{ url: NOTES }]);
  });

  it.each([
    ['CLOUDEVENTS-HTTP-1.0.1', 'CLOUDEVENTS-HTTP-1.0.2', ['v1.0.2 - 2022/02/05']],
    ['CLOUDEVENTS-1.0', 'CLOUDEVENTS-1.0.1', ['v1.0.1 - 2020/12/12']],
    // Nothing is stated yet of what comes after the newest release.
    ['CLOUDEVENTS-1.0.2', 'CLOUDEVENTS-draft', []],
    ['CLOUDEVENTS-1.0.1', 'CLOUDEVENTS-draft', ['v1.0.2 - 2022/02/05']],
    ['CLOUDEVENTS-1.0.2', 'CLOUDEVENTS-1.0.1', []],
  ])('are, from %s to %s, %j', async (older, newer, titles) => {
    const { changes, requests } = await changesBetween(older, newer);
    expect(changes.map(({ title }) => title)).toEqual(titles);
    expect(requests).toEqual([{ url: NOTES }]);
  });

  it('are in a file of its own for the SQL dialect', async () => {
    const { changes, requests } = await changesBetween(
      'CLOUDEVENTS-CESQL-0.9',
      'CLOUDEVENTS-CESQL-1.0.0',
    );
    expect(requests).toEqual([{ url: CESQL_NOTES }]);
    expect(changes).toEqual([
      {
        title: 'v1.0.0 - 2024/06/13',
        url: `${page('cesql/RELEASE_NOTES.md')}#v100---20240613`,
        text: [
          'This is the v1 release of the specification! CESQL v1 provides users with the ability to write and execute queries against CloudEvents. This allows for computing values and matchins of CloudEvent attributes against complex expressions that lean on the syntax of Structured Query Language (SQL).',
          'Notable changes between the WIP draft and the v1 specification are:',
          '- Specify error types',
          '- Clarify return values of expressions that encounter errors',
          "- Clarify that missing attributes result in an error and the expression returning it's default value",
        ].join('\n\n'),
      },
    ]);
  });

  it.each([
    ['another document', 'CLOUDEVENTS-1.0.1', 'CLOUDEVENTS-HTTP-1.0.2'],
    ['a draft as the older text', 'CLOUDEVENTS-draft', 'CLOUDEVENTS-1.0.2'],
    ['a document without versions', 'CLOUDEVENTS-EXTENSIONS', 'CLOUDEVENTS-EXTENSIONS'],
  ])('are none, and not asked for, with %s', async (_, older, newer) => {
    expect(await changesBetween(older, newer)).toMatchObject({ changes: [], requests: [] });
  });

  it.each<[string, FakePage]>([
    ['is not there', { status: 404 }],
    [
      'names its releases in another way',
      markdown(fixtureText('cloudevents/RELEASE_NOTES.md').replace(/^## v/gm, '## Release ')),
    ],
  ])('fail when the file %s', async (_, file) => {
    await expect(
      changesBetween('CLOUDEVENTS-1.0', 'CLOUDEVENTS-1.0.2', file),
    ).rejects.toMatchObject(unavailable(NOTES));
  });

  it('are none when the file has none after the older one', async () => {
    const { changes } = await changesBetween('CLOUDEVENTS-1.0.2', 'CLOUDEVENTS-draft');
    expect(changes).toEqual([]);
  });
});

/**
 * @fileoverview The texts of the Open Container Initiative's specifications: which files each is made of, at a release and on `main`, their sections and blocks, and what a read gives when a file is not there. The files are excerpts of the publisher's own.
 * @module tests/services/sources/oci.documents
 */

import { describe, expect, it } from 'vitest';
import type { ParsedDocument, ParsedSection } from '../../../src/domain/model.js';
import { ociAdapter } from '../../../src/services/sources/oci.js';
import type { ReadRequest } from '../../../src/services/sources/source-adapter.js';
import { type FakePage, fakeHosts, READ_AT, unreachable } from '../../helpers/fake-hosts.js';
import { fixtureText } from '../../helpers/fixtures.js';
import { catalogEntries, entryIn, listedIn } from '../../helpers/listed-entries.js';
import { markdownWords, sectionWords } from '../../helpers/markdown-words.js';
import { markdown } from '../../helpers/mcp-repository.js';
import {
  DISTRIBUTION,
  DISTRIBUTION_1_0_1,
  DISTRIBUTION_DRAFT,
  filesAt,
  IMAGE,
  MAIN,
  NAMES,
  page,
  RUNTIME,
  raw,
  repositories,
  type SpecificationName,
} from '../../helpers/oci-repositories.js';

const unavailable = (url: string) => ({
  code: -32000,
  data: { reason: 'source_unavailable', url },
});
const UNAVAILABLE = { code: -32000, data: { reason: 'source_unavailable' } };
const NOT_FOUND: FakePage = { ...markdown('404: Not Found'), status: 404 };
const ERROR_PAGE = markdown('<!DOCTYPE html>\n<title>Unicorn! &middot; GitHub</title>\n');

/** What the raw host has of the newest releases, of one without extensions, and of a draft. */
const IMAGE_1_1_1 = filesAt('image', IMAGE, 'v1.1.1');
const DISTRIBUTION_1_1_1 = filesAt('distribution', DISTRIBUTION, 'v1.1.1');
const RUNTIME_1_3_0 = filesAt('runtime', RUNTIME, 'v1.3.0');
const extensionsAt = (ref: string) =>
  ['extensions/README.md', 'extensions/_oci.md'].map((path) => raw('distribution', path, ref));
const WITHOUT_EXTENSIONS: Record<string, FakePage> = {
  ...filesAt('distribution', DISTRIBUTION_1_0_1, 'v1.0.1'),
  ...Object.fromEntries(extensionsAt('v1.0.1').map((url) => [url, NOT_FOUND])),
};

async function read(
  id: string,
  pages: Record<string, FakePage>,
  request: Omit<ReadRequest, 'entry'> = {},
  signal?: AbortSignal,
) {
  const list = await ociAdapter.loadList('oci', undefined, fakeHosts(repositories()).io);
  const entry = entryIn(catalogEntries(listedIn(list)), id);
  const { io, requests } = fakeHosts(pages, signal);
  return { result: ociAdapter.read?.({ entry, ...request }, io), requests };
}
async function documentOf(...read_: Parameters<typeof read>): Promise<ParsedDocument> {
  const answer = await (await read(...read_)).result;
  if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
  return answer.document;
}
const image = () => documentOf('OCI-IMAGE-1.1.1', IMAGE_1_1_1);
const distribution = () => documentOf('OCI-DISTRIBUTION-1.1.1', DISTRIBUTION_1_1_1);
const runtime = () => documentOf('OCI-RUNTIME-1.3.0', RUNTIME_1_3_0);

function sectionIn({ sections }: ParsedDocument, id: string): ParsedSection {
  const found = sections.find((section) => section.id === id);
  if (found === undefined) throw new Error(`There is no section ${id}.`);
  return found;
}
/** The blocks of a section as rows. */
const rows = (document: ParsedDocument, id: string) =>
  sectionIn(document, id).blocks.map(({ depth, kind, marker, text }) => [
    kind,
    ...(depth === undefined ? [] : [depth]),
    ...(marker === undefined ? [] : [marker]),
    text,
  ]);
/** The terms of a document, each with the section that defines it. */
const termsIn = ({ sections }: ParsedDocument) =>
  sections.flatMap(({ blocks, id }) =>
    blocks.flatMap(({ kind, terms = [] }) => (kind === 'definition' ? [[id, ...terms]] : [])),
  );
/** The outline of a document: the level, id, heading, and parent of each section. */
const outline = ({ sections }: ParsedDocument) =>
  sections.map(({ heading, id, level, parent }) => [level, id, heading, parent]);

/** The addresses of some requests, for those that go out together. */
const addresses = (requests: readonly { url: string }[]) => requests.map(({ url }) => url).sort();

const KEYWORDS =
  'The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" are to be interpreted as described in RFC 2119';
const LONG = `${KEYWORDS} (Bradner, S., "Key words for use in RFCs to Indicate Requirement Levels", BCP 14, RFC 2119, March 1997).`;

/** The highest version of each specification. */
const NEWEST = {
  image: { id: 'OCI-IMAGE-1.1.1', ref: 'v1.1.1', files: IMAGE, pages: IMAGE_1_1_1 },
  distribution: {
    ...{ id: 'OCI-DISTRIBUTION-1.1.1', ref: 'v1.1.1' },
    ...{ files: DISTRIBUTION, pages: DISTRIBUTION_1_1_1 },
  },
  runtime: { id: 'OCI-RUNTIME-1.3.0', ref: 'v1.3.0', files: RUNTIME, pages: RUNTIME_1_3_0 },
};

describe('the text of a specification', () => {
  it.each([
    ['image', 12, LONG],
    ['distribution', 4, LONG],
    ['runtime', 15, `${KEYWORDS}.`],
  ] as const)(
    'is its main file and then all others, at the tag: %s, %i files',
    async (name, count, quote) => {
      const { files, id, pages, ref } = NEWEST[name];
      const { requests, result } = await read(id, pages);
      const answer = await result;
      if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
      const { sections, ...document } = answer.document;
      expect(document).toEqual({
        entryId: id,
        version: ref.slice(1),
        isLatest: true,
        partial: false,
        stamp: { etag: `"${ref}"`, readAt: READ_AT },
        convention: {
          quote,
          url: `${page(name, 'spec.md', ref)}#notational-conventions`,
          caseRule: 'upper',
        },
      });
      expect(requests).toHaveLength(count);
      expect(requests[0]).toEqual({ url: raw(name, 'spec.md', ref) });
      expect(addresses(requests)).toEqual(files.map(([path]) => raw(name, path, ref)).sort());
      // The files in the order of the document, by the address of each section.
      const order = new Set(sections.map(({ url }) => url.split('#')[0]));
      expect([...order]).toEqual(files.map(([path]) => page(name, path, ref)));
    },
  );

  it('has the files in the order of the contents, and then those that only the text links', () => {
    // Written out, since the files of the test are the answer to the one above.
    expect(IMAGE.map(([path]) => path.replace('.md', ''))).toEqual([
      ...['spec', 'media-types', 'descriptor', 'image-layout', 'manifest', 'image-index', 'layer'],
      ...['config', 'annotations', 'conversion', 'considerations', 'artifacts-guidance'],
    ]);
    // The text above its contents names the platforms in another order, and the contents name the main file.
    expect(RUNTIME.map(([path]) => path.replace('.md', ''))).toEqual([
      ...['spec', 'principles', 'bundle', 'runtime', 'runtime-linux', 'config', 'config-freebsd'],
      ...['config-linux', 'config-solaris', 'config-windows', 'config-vm', 'config-zos'],
      ...['features', 'features-linux', 'glossary'],
    ]);
  });

  it.each([
    ...NAMES.map((name) => NEWEST[name]),
    { id: 'OCI-DISTRIBUTION-1.0.1', files: DISTRIBUTION_1_0_1, pages: WITHOUT_EXTENSIONS },
  ])('has every word of its files, in order: $id', async ({ files, id, pages }) => {
    const { sections } = await documentOf(id, pages);
    const words = sectionWords(sections);
    expect(words).toEqual(
      files.flatMap(([path, fixture]) => {
        const text = fixtureText(fixture);
        // A file without a title is headed by its name.
        const name = /^# /m.test(text) ? [] : (path.replace('.md', '').match(/\w+/g) ?? []);
        return [...name, ...markdownWords(text)];
      }),
    );
    expect(words.length).toBeGreaterThan(500);
  });

  it('is all to be followed, but for the front and the contents', async () => {
    for (const document of [await image(), await distribution(), await runtime()]) {
      expect(document.sections.filter(({ informative }) => informative)).toEqual([]);
      expect(
        document.sections.filter(({ role }) => role !== 'body').map(({ id, role }) => [id, role]),
      ).toEqual([
        ['front', 'front'],
        ['table-of-contents', 'toc'],
      ]);
      // Keywords are in capitals, and none is marked up.
      expect(document.sections.flatMap(({ blocks }) => blocks.filter((b) => b.keywords))).toEqual(
        [],
      );
    }
  });
});

const none = undefined;

describe('the Image Format Specification', () => {
  it('has bare names for the sections of its main file, and those of a page after its name', async () => {
    const [format, overview] = ['image-format-specification', 'overview'];
    expect(outline(await image())).toEqual([
      [1, 'front', 'Open Container Initiative', none],
      [1, format, 'Image Format Specification', none],
      [2, 'table-of-contents', 'Table of Contents', format],
      [1, 'notational-conventions', 'Notational Conventions', none],
      [1, overview, 'Overview', none],
      [2, 'understanding-the-specification', 'Understanding the Specification', overview],
      [1, 'media-types', 'OCI Image Media Types', none],
      [1, 'descriptor', 'OCI Content Descriptors', none],
      [2, 'descriptor#properties', 'Properties', 'descriptor'],
      [2, 'descriptor#digests', 'Digests', 'descriptor'],
      [1, 'image-layout', 'OCI Image Layout Specification', none],
      [1, 'manifest', 'OCI Image Manifest Specification', none],
      [1, 'image-index', 'OCI Image Index Specification', none],
      [1, 'layer', 'Image Layer Filesystem Changeset', none],
      [1, 'config', 'OCI Image Configuration', none],
      [2, 'config#terminology', 'Terminology', 'config'],
      [3, 'config#layer', 'Layer', 'config#terminology'],
      [3, 'config#image-json', 'Image JSON', 'config#terminology'],
      [3, 'config#layer-diffid', 'Layer DiffID', 'config#terminology'],
      [3, 'config#layer-chainid', 'Layer ChainID', 'config#terminology'],
      [4, 'config#definition', 'Definition', 'config#layer-chainid'],
      [3, 'config#imageid', 'ImageID', 'config#terminology'],
      [2, 'config#properties', 'Properties', 'config'],
      [1, 'annotations', 'Annotations', none],
      [1, 'conversion', 'Conversion to OCI Runtime Configuration', none],
      [1, 'considerations', 'Considerations', none],
      [2, 'considerations#extensibility', 'Extensibility', 'considerations'],
      [1, 'artifacts-guidance', 'Guidance for Artifacts Authors', none],
    ]);
    expect(sectionIn(await image(), 'descriptor')).toMatchObject({
      anchor: 'oci-content-descriptors',
      url: `${page('image', 'descriptor.md', 'v1.1.1')}#oci-content-descriptors`,
    });
    expect(sectionIn(await image(), 'config#layer-diffid')).toMatchObject({
      anchor: 'layer-diffid',
      url: `${page('image', 'config.md', 'v1.1.1')}#layer-diffid`,
    });
  });

  it('defines five terms, each in the first block under its heading', async () => {
    const document = await image();
    expect(termsIn(document)).toEqual([
      ['config#layer', 'Layer'],
      ['config#image-json', 'Image JSON'],
      ['config#layer-diffid', 'Layer DiffID'],
      ['config#layer-chainid', 'Layer ChainID'],
      ['config#imageid', 'ImageID'],
    ]);
    const [first, second, ...rest] = sectionIn(document, 'config#layer').blocks;
    expect(first).toEqual({
      kind: 'definition',
      depth: 1,
      terms: ['Layer'],
      text: 'Image filesystems are composed of layers.',
    });
    expect(second).toEqual({
      kind: 'list_item',
      depth: 1,
      text: 'Each layer represents a set of filesystem changes in a tar-based layer format, recording files to be added, changed, or deleted relative to its parent layer.',
    });
    expect(rest).toHaveLength(2);
    // Two spaces after the first "=".
    expect(sectionIn(document, 'config#definition').blocks).toEqual([
      {
        kind: 'paragraph',
        text: 'The ChainID of an applied set of layers is defined with the following recursion:',
      },
      {
        kind: 'code',
        language: 'text',
        text: [
          'ChainID(L₀) =  DiffID(L₀)',
          'ChainID(L₀|...|Lₙ₋₁|Lₙ) = Digest(ChainID(L₀|...|Lₙ₋₁) + " " + DiffID(Lₙ))',
        ].join('\n'),
      },
    ]);
  });

  it('has the name of a property and what is required of it as two blocks of one depth', async () => {
    const document = await image();
    expect(rows(document, 'descriptor#properties').slice(2)).toEqual([
      ['list_item', 1, 'mediaType string'],
      [
        ...['paragraph', 1],
        'This REQUIRED property contains the media type of the referenced content. Values MUST comply with RFC 6838, including the naming requirements in its section 4.2.',
      ],
      [
        ...['paragraph', 1],
        'The OCI image specification defines several of its own MIME types for resources defined in the specification.',
      ],
      ['list_item', 1, 'digest string'],
      [
        ...['paragraph', 1],
        'This REQUIRED property is the digest of the targeted content, conforming to the requirements outlined in Digests. Retrieved content SHOULD be verified against this digest when consumed via untrusted sources.',
      ],
    ]);
    expect(rows(document, 'config#properties')).toEqual([
      [
        'paragraph',
        'Note: Any OPTIONAL field MAY also be set to null, which is equivalent to being absent.',
      ],
      ['list_item', 1, 'os.features array of strings, OPTIONAL'],
      [
        ...['paragraph', 1],
        'This OPTIONAL property specifies an array of strings, each specifying a mandatory OS feature. When os is windows, image indexes SHOULD use, and implementations SHOULD understand the following values:',
      ],
      [
        ...['list_item', 2],
        'win32k: image requires win32k.sys on the host (Note: win32k.sys is missing on Nano Server)',
      ],
      ['list_item', 1, 'config object, OPTIONAL'],
      [
        ...['paragraph', 1],
        'The execution parameters which SHOULD be used as a base when running a container using the image. This field can be null, in which case any execution parameters should be specified at creation of the container.',
      ],
      ['list_item', 2, 'ExposedPorts object, OPTIONAL'],
      // One of its lines begins at the margin.
      [
        ...['paragraph', 2],
        'A set of ports to expose from a container running this image. Its keys can be in the format of: port/tcp, port/udp, port with the default protocol being tcp if not specified. These values act as defaults and are merged with any specified when creating a container. NOTE: This JSON structure value is unusual because it is a direct JSON serialization of the Go type map[string]struct{} and is represented in JSON as an object mapping its keys to an empty object.',
      ],
    ]);
  });

  it('keeps the columns of a grammar, and has a row for each digest', async () => {
    const { blocks } = sectionIn(await image(), 'descriptor#digests');
    expect(blocks[3]).toEqual({
      kind: 'code',
      language: 'ebnf',
      text: [
        'digest                ::= algorithm ":" encoded',
        'algorithm             ::= algorithm-component (algorithm-separator algorithm-component)*',
        'algorithm-component   ::= [a-z0-9]+',
        'algorithm-separator   ::= [+._-]',
        'encoded               ::= [a-zA-Z0-9=_-]+',
      ].join('\n'),
    });
    expect(blocks.at(-1)).toEqual({
      kind: 'table',
      headerRows: 1,
      text: [
        'digest\talgorithm\tRegistered',
        'sha256:6c3c624b58dbbcd3c0dd82b4c53f04194d1247c6eebdaab7c610cf7d66709b3b\tSHA-256\tYes',
        'sha512:401b09eab3c013d4ca54922bb802bec8fd5318192b0a75f201d8b372742...\tSHA-512\tYes',
        'sha256+b64u:LCa0a2j_xo_5m0U8HTBBNBNCLXBkg7-g-YpeiGJm564\tSHA-256 with urlsafe base64\tNo',
      ].join('\n'),
    });
  });
});

describe('the Distribution Specification', () => {
  it('ends with two pages about extensions, which no file links', async () => {
    const links = [
      ...fixtureText('oci/distribution/spec.md').matchAll(/\]\(([^)#]*extensions[^)]*)/g),
    ];
    expect(links).toEqual([]);
    const [name, explanation] = ['extensions#name', 'extensions/_oci#reference-explanation'];
    const sections = outline(await distribution());
    expect(sections.slice(sections.findIndex(([, id]) => id === 'content-negotiation'))).toEqual([
      // The file has no title.
      [1, 'content-negotiation', 'content-negotiation', none],
      [
        ...[2, 'content-negotiation#content-negotiation', 'Content Negotiation'],
        'content-negotiation',
      ],
      [1, 'extensions', 'Extensions API for Distribution', none],
      [2, 'extensions#table', 'Table', 'extensions'],
      [2, name, 'Name', 'extensions'],
      [3, 'extensions#registry-level-extensions', 'Registry-Level Extensions', name],
      [3, 'extensions#repository-level-extensions', 'Repository-Level Extensions', name],
      [3, 'extensions#reserved-namespaces', 'Reserved Namespaces', name],
      [3, 'extensions#versioning', 'Versioning', name],
      [2, 'extensions#filename', 'Filename', 'extensions'],
      [2, 'extensions#detail', 'Detail', 'extensions'],
      [2, 'extensions#pagination', 'Pagination', 'extensions'],
      [2, 'extensions#prior-art', 'Prior Art', 'extensions'],
      [1, 'extensions/_oci', '_oci Extension Endpoints', none],
      [2, 'extensions/_oci#summary', 'Summary', 'extensions/_oci'],
      [2, explanation, 'Reference Explanation', 'extensions/_oci'],
      [3, 'extensions/_oci#component-ext', 'Component: ext', explanation],
      [
        ...[4, 'extensions/_oci#module-discover', 'Module: discover'],
        'extensions/_oci#component-ext',
      ],
      [
        ...[3, 'extensions/_oci#extensions-property-descriptions'],
        ...['Extensions Property Descriptions', explanation],
      ],
      [2, 'extensions/_oci#code-representations', 'Code representations', 'extensions/_oci'],
      [2, 'extensions/_oci#error-codes', 'Error Codes', 'extensions/_oci'],
    ]);
    const document = await distribution();
    const at = (path: string) => page('distribution', path, 'v1.1.1');
    expect(sectionIn(document, 'extensions#name').url).toBe(`${at('extensions/README.md')}#name`);
    expect(sectionIn(document, 'extensions/_oci').url).toBe(
      `${at('extensions/_oci.md')}#_oci-extension-endpoints`,
    );
    expect(rows(document, 'extensions/_oci#extensions-property-descriptions').slice(0, 6)).toEqual([
      ['list_item', 1, 'extensions array of extension objects, REQUIRED'],
      ['paragraph', 1, 'This property contains a list of supported extension endpoints.'],
      ['list_item', 2, 'name string, REQUIRED'],
      [
        ...['paragraph', 2],
        "The name of the extension (i.e. '_oci') as it will appear in the URL path.",
      ],
      ['list_item', 2, 'url string, REQUIRED'],
      [
        ...['paragraph', 2],
        'URL link to the documentation defining this extension and its endpoints.',
      ],
    ]);
  });

  it('goes six headings deep in its main file', async () => {
    const sections = outline(await distribution());
    expect(sections.slice(0, 23)).toEqual([
      [1, 'front', 'Open Container Initiative Distribution Specification', none],
      [1, 'table-of-contents', 'Table of Contents', none],
      [1, 'overview', 'Overview', none],
      [2, 'introduction', 'Introduction', 'overview'],
      [2, 'historical-context', 'Historical Context', 'overview'],
      [
        ...[3, 'legacy-docker-support-http-headers', 'Legacy Docker support HTTP headers'],
        'historical-context',
      ],
      [
        ...[3, 'legacy-docker-support-error-codes', 'Legacy Docker support error codes'],
        'historical-context',
      ],
      [2, 'definitions', 'Definitions', 'overview'],
      [1, 'notational-conventions', 'Notational Conventions', none],
      [1, 'conformance', 'Conformance', none],
      [2, 'official-certification', 'Official Certification', 'conformance'],
      [2, 'requirements', 'Requirements', 'conformance'],
      [2, 'workflow-categories', 'Workflow Categories', 'conformance'],
      [3, 'pull', 'Pull', 'workflow-categories'],
      [4, 'pulling-manifests', 'Pulling manifests', 'pull'],
      [2, 'upgrade-procedures', 'Upgrade Procedures', 'conformance'],
      [3, 'enabling-the-referrers-api', 'Enabling the Referrers API', 'upgrade-procedures'],
      [2, 'api', 'API', 'conformance'],
      [3, 'determining-support', 'Determining Support', 'api'],
      [3, 'endpoints', 'Endpoints', 'api'],
      [3, 'error-codes', 'Error Codes', 'api'],
      [3, 'warnings', 'Warnings', 'api'],
      [2, 'appendix', 'Appendix', 'conformance'],
    ]);
  });

  it('defines sixteen terms in a list', async () => {
    const document = await distribution();
    expect(termsIn(document)).toEqual(
      [
        ...['Registry', 'Repository', 'Client', 'Push', 'Pull', 'Blob', 'Manifest', 'Image Index'],
        ...['Image Manifest', 'Config', 'Object', 'Descriptor', 'Digest', 'Tag', 'Subject'],
        'Referrers List',
      ].map((term) => ['definitions', term]),
    );
    // Its line ends with the end of a tag that was closed before.
    expect(sectionIn(document, 'definitions').blocks[7]).toEqual({
      kind: 'definition',
      depth: 1,
      terms: ['Manifest'],
      text: 'Manifest: a JSON document uploaded via the manifests endpoint. A manifest may reference other manifests and blobs in a repository via descriptors. Examples of manifests are defined under the OCI Image Spec apdx-2, such as the image manifest and image index (and legacy manifests).',
    });
  });

  it('takes a raised reference for no power', async () => {
    const document = await distribution();
    expect(fixtureText('oci/distribution/spec.md')).toContain(' <sup>[apdx-1](#appendix)</sup>.');
    expect(rows(document, 'historical-context')[0]).toEqual([
      'paragraph',
      'The spec is based on the specification for the Docker Registry HTTP API V2 protocol apdx-1.',
    ]);
    expect(rows(document, 'pulling-manifests')).toEqual([
      [
        'paragraph',
        'To pull a manifest, perform a GET request to a URL in the following form: /v2/<name>/manifests/<reference> end-3',
      ],
      [
        'paragraph',
        '<name> refers to the namespace of the repository. <reference> MUST be either (a) the digest of the manifest or (b) a tag. The <reference> MUST NOT be in any other format. Throughout this document, <name> MUST match the following regular expression:',
      ],
      ['paragraph', '[a-z0-9]+((\\.|_|__|-+)[a-z0-9]+)*(\\/[a-z0-9]+((\\.|_|__|-+)[a-z0-9]+)*)*'],
      [
        'paragraph',
        'For more information on the use of Accept headers and content negotiation, please see Content Negotiation and RFC7231.',
      ],
    ]);
  });

  it('numbers a list whose items are all written 1., and has its tables and code as they are', async () => {
    const document = await distribution();
    expect(rows(document, 'enabling-the-referrers-api').slice(1)).toEqual([
      [
        ...['list_item', 1, '1.'],
        'Registries MUST include preexisting image manifests that are listed in an image index tagged with the referrers tag schema and have a valid subject field in the referrers API response.',
      ],
      [
        ...['list_item', 1, '2.'],
        'Registries MAY include all preexisting image manifests with a subject field in the referrers API response.',
      ],
      [
        ...['list_item', 1, '3.'],
        'After the referrers API is enabled, Registries MUST include all newly pushed image manifests with a valid subject field in the referrers API response.',
      ],
    ]);
    expect(sectionIn(document, 'endpoints').blocks).toEqual([
      {
        kind: 'table',
        headerRows: 1,
        text: [
          'ID\tMethod\tAPI Endpoint\tSuccess\tFailure',
          'end-1\tGET\t/v2/\t200\t404/401',
          'end-2\tGET / HEAD\t/v2/<name>/blobs/<digest>\t200\t404',
          'end-3\tGET / HEAD\t/v2/<name>/manifests/<reference>\t200\t404',
        ].join('\n'),
      },
    ]);
    // The code is four spaces in between its fences.
    expect(sectionIn(document, 'error-codes').blocks[1]).toEqual({
      kind: 'code',
      language: 'json',
      text: [
        '    {',
        '        "errors": [',
        '            {',
        '                "code": "<error identifier, see below>",',
        '                "message": "<message describing condition>",',
        '                "detail": "<unstructured>"',
        '            },',
        '            ...',
        '        ]',
        '    }',
      ].join('\n'),
    });
  });

  it('is whole without the extensions, which its first releases lack', async () => {
    const { requests, result } = await read('OCI-DISTRIBUTION-1.0.1', WITHOUT_EXTENSIONS);
    const answer = await result;
    if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
    expect(answer.document).toMatchObject({ version: '1.0.1', partial: false });
    expect(requests[0]).toEqual({ url: raw('distribution', 'spec.md', 'v1.0.1') });
    expect(addresses(requests.slice(1))).toEqual(
      [
        raw('distribution', 'content-negotiation.md', 'v1.0.1'),
        raw('distribution', 'detail.md', 'v1.0.1'),
        ...extensionsAt('v1.0.1'),
      ].sort(),
    );
    const sections = outline(answer.document);
    const detail = 'detail#detail';
    expect(sections.slice(-10)).toEqual([
      [1, 'content-negotiation', 'content-negotiation', none],
      [
        ...[2, 'content-negotiation#content-negotiation', 'Content Negotiation'],
        'content-negotiation',
      ],
      [1, 'detail', 'detail', none],
      [2, detail, 'Detail', 'detail'],
      [3, 'detail#base', 'Base', detail],
      [4, 'detail#get-base', 'GET Base', 'detail#base'],
      // An h6 below an h4, and then below an h5.
      [5, 'detail#on-success-ok', 'On Success: OK', 'detail#get-base'],
      [4, 'detail#get-tags', 'GET Tags', 'detail#base'],
      [5, 'detail#tags', 'Tags', 'detail#get-tags'],
      [6, 'detail#on-success-ok-1', 'On Success: OK', 'detail#tags'],
    ]);
    // A quote that isn't one of GitHub's boxes is text like any other.
    expect(rows(answer.document, detail)[0]).toEqual([
      'paragraph',
      'Note: This section is still under construction. Information may be out-of-date or not yet implemented. For the purposes of implementation, if any details below differ from the described request flows above, the section below SHOULD be corrected. When they match, this note SHOULD be removed.',
    ]);
  });
});

describe('the Runtime Specification', () => {
  it('has the name in a heading as a second address of the section', async () => {
    const { sections } = await runtime();
    expect(
      sections.map(({ heading, id, ids = [], level, number = '' }) => [
        level,
        id,
        `${number} ${heading}`.trim(),
        ...ids,
      ]),
    ).toEqual([
      // Every heading of the main file is an h1. The first is its title.
      [
        ...[1, 'front', 'Open Container Initiative Runtime Specification'],
        'openContainerInitiativeRuntimeSpecification',
      ],
      [1, 'abstract', 'Abstract', 'ociRuntimeSpecAbstract'],
      [1, 'platforms', 'Platforms', 'ociRuntimeSpecPlatforms'],
      [1, 'table-of-contents', 'Table of Contents', 'ociRuntimeSpecTOC'],
      [
        ...[1, 'notational-conventions', 'Notational Conventions'],
        'ociRuntimeSpecNotationalConventions',
      ],
      [
        ...[1, 'principles', 'The 5 principles of Standard Containers'],
        'the5PrinciplesOfStandardContainers',
      ],
      [2, 'principles#1-standard-operations', '1 Standard operations', 'standardOperations'],
      [2, 'principles#2-content-agnostic', '2 Content-agnostic', 'contentAgnostic'],
      [1, 'bundle', 'Filesystem Bundle', 'filesystemBundle'],
      [2, 'bundle#container-format', 'Container Format', 'containerFormat'],
      [1, 'runtime', 'Runtime and Lifecycle', 'runtimeAndLifecycle'],
      [2, 'runtime#scope-of-a-container', 'Scope of a Container', 'runtimeScopeContainer'],
      [2, 'runtime#state', 'State', 'runtimeState'],
      [2, 'runtime#lifecycle', 'Lifecycle', 'runtimeLifecycle'],
      [1, 'runtime-linux', 'Linux Runtime', 'linuxRuntime'],
      [2, 'runtime-linux#file-descriptors', 'File descriptors', 'runtimeLinuxFileDescriptors'],
      [
        ...[2, 'runtime-linux#dev-symbolic-links', 'Dev symbolic links'],
        'runtimeLinuxDevSymbolicLinks',
      ],
      [1, 'config', 'Configuration', 'configuration'],
      [2, 'config#specification-version', 'Specification version', 'configSpecificationVersion'],
      [3, 'config#example', 'Example'],
      [2, 'config#mounts', 'Mounts', 'configMounts'],
      [3, 'config#linux-mount-options', 'Linux mount options', 'configLinuxMountOptions'],
      [1, 'config-freebsd', 'FreeBSD Container Configuration', 'FreeBSDContainerConfiguration'],
      [2, 'config-freebsd#devices', 'Devices', 'configFreeBSDDevices'],
      [1, 'config-linux', 'Linux Container Configuration', 'linuxContainerConfiguration'],
      [
        ...[2, 'config-linux#default-filesystems', 'Default Filesystems'],
        'configLinuxDefaultFilesystems',
      ],
      [
        ...[1, 'config-solaris', 'Solaris Application Container Configuration'],
        'solarisApplicationContainerConfiguration',
      ],
      [2, 'config-solaris#milestone', 'milestone', 'configSolarisMilestone'],
      [3, 'config-solaris#example', 'Example'],
      [
        ...[1, 'config-windows', 'Windows-specific Container Configuration'],
        'windowsSpecificContainerConfiguration',
      ],
      [2, 'config-windows#layerfolders', 'LayerFolders', 'configWindowsLayerFolders'],
      [
        ...[1, 'config-vm', 'Virtual-machine-specific Container Configuration'],
        'VirtualMachineSpecificContainerConfiguration',
      ],
      [2, 'config-vm#hypervisor-object', 'Hypervisor Object', 'HypervisorObject'],
      [1, 'config-zos', 'z/OS Container Configuration', 'ZOSContainerConfiguration'],
      [1, 'features', 'Features Structure', 'features'],
      [1, 'features-linux', 'Linux Features Structure', 'linuxFeatures'],
      [2, 'features-linux#namespaces', 'Namespaces', 'linuxFeaturesNamespaces'],
      [1, 'glossary', 'Glossary', 'glossary'],
      [2, 'glossary#bundle', 'Bundle', 'glossaryBundle'],
      [2, 'glossary#configuration', 'Configuration', 'glossaryConfiguration'],
      [2, 'glossary#container', 'Container', 'glossaryContainer'],
      [2, 'glossary#container-namespace', 'Container namespace', 'glossaryContainerNamespace'],
      [2, 'glossary#features-structure', 'Features Structure', 'glossaryFeaturesDocument'],
      [2, 'glossary#json', 'JSON', 'glossaryJson'],
      [2, 'glossary#runtime', 'Runtime', 'glossaryRuntime'],
      [2, 'glossary#runtime-caller', 'Runtime caller', 'glossaryRuntimeCaller'],
      [2, 'glossary#runtime-namespace', 'Runtime namespace', 'glossaryRuntimeNamespace'],
    ]);
    expect(sectionIn(await runtime(), 'config#linux-mount-options')).toMatchObject({
      anchor: 'linux-mount-options',
      parent: 'config#mounts',
      url: `${page('runtime', 'config.md', 'v1.3.0')}#linux-mount-options`,
    });
  });

  it('defines nine terms in its glossary', async () => {
    const document = await runtime();
    expect(termsIn(document)).toEqual([
      ['glossary#bundle', 'Bundle'],
      ['glossary#configuration', 'Configuration'],
      ['glossary#container', 'Container'],
      ['glossary#container-namespace', 'Container namespace'],
      ['glossary#features-structure', 'Features Structure'],
      ['glossary#json', 'JSON'],
      ['glossary#runtime', 'Runtime'],
      ['glossary#runtime-caller', 'Runtime caller'],
      ['glossary#runtime-namespace', 'Runtime namespace'],
    ]);
    expect(sectionIn(document, 'glossary#json').blocks).toEqual([
      {
        kind: 'definition',
        terms: ['JSON'],
        text: 'All configuration JSON MUST be encoded in UTF-8. JSON objects MUST NOT include duplicate names. The order of entries in JSON objects is not significant.',
      },
    ]);
  });

  it('has the options for a mount as a table, and its three footnotes as paragraphs', async () => {
    const { blocks } = sectionIn(await runtime(), 'config#linux-mount-options');
    const table = [
      ['Option name', 'Requirement', 'Description'],
      ['async', 'MUST', '[^1]'],
      ['bind', 'MUST', 'Bind mount [^2]'],
      ['mand', 'MAY', '[^1] (Deprecated in kernel 5.15, util-linux 2.38)'],
      ['nosymfollow', 'SHOULD', '[^1] (Introduced in kernel 5.10, util-linux 2.38)'],
      ['ratime', 'SHOULD', 'Recursive atime [^3]'],
      // Two spaces after it, inside the code.
      ['rrelatime', 'SHOULD', 'Recursive relatime [^3]'],
      ['symfollow', 'SHOULD', 'Opposite of nosymfollow'],
      ['tmpcopyup', 'MAY', 'copy up the contents to a tmpfs'],
      [
        ...['idmap', 'SHOULD'],
        "Indicates that the mount MUST have an idmapping applied. This option SHOULD NOT be passed to the underlying mount(2) call. If uidMappings or gidMappings are specified for the mount, the runtime MUST use those values for the mount's mapping. If they are not specified, the runtime MAY use the container's user namespace mapping, otherwise an error MUST be returned. If there are no uidMappings and gidMappings specified and the container isn't using user namespaces, an error MUST be returned. This SHOULD be implemented using mount_setattr(MOUNT_ATTR_IDMAP), available since Linux 5.12.",
      ],
    ];
    expect(blocks).toEqual([
      {
        kind: 'paragraph',
        text: 'Runtimes MUST/SHOULD/MAY implement the following option strings for Linux:',
      },
      { kind: 'table', headerRows: 1, text: table.map((row) => row.join('\t')).join('\n') },
      ...[
        '[^1]: Corresponds to mount(8) (filesystem-independent).',
        '[^2]: Corresponds to bind mounts and shared subtrees.',
        '[^3]: These AT_RECURSIVE options need kernel 5.12 or later. See mount_setattr(2)',
        'The "MUST" options correspond to mount(8).',
        'Runtimes MAY also implement custom option strings that are not listed in the table above. If a custom option string is already recognized by mount(8), the runtime SHOULD follow the behavior of mount(8).',
      ].map((text) => ({ kind: 'paragraph', text })),
    ]);
  });

  it('has a property and its keyword in one item, and what follows a list inside it at the depth of the item', async () => {
    const document = await runtime();
    expect(rows(document, 'runtime#state')).toEqual([
      ['paragraph', 'The state of a container includes the following properties:'],
      [
        ...['list_item', 1],
        'ociVersion (string, REQUIRED) is version of the Open Container Initiative Runtime Specification with which the state complies.',
      ],
      [
        ...['list_item', 1],
        "id (string, REQUIRED) is the container's ID. This MUST be unique across all containers on this host. There is no requirement that it be unique across hosts.",
      ],
      [
        ...['list_item', 1],
        'status (string, REQUIRED) is the runtime state of the container. The value MAY be one of:',
      ],
      ['list_item', 2, 'creating: the container is being created (step 2 in the lifecycle)'],
      [
        ...['list_item', 2],
        'created: the runtime has finished the create operation (after step 2 in the lifecycle), and the container process has neither exited nor executed the user-specified program',
      ],
      [
        ...['list_item', 2],
        'running: the container process has executed the user-specified program but has not exited (after step 8 in the lifecycle)',
      ],
      ['list_item', 2, 'stopped: the container process has exited (step 10 in the lifecycle)'],
      [
        ...['paragraph', 1],
        'Additional values MAY be defined by the runtime, however, they MUST be used to represent new runtime states not defined above.',
      ],
    ]);
  });

  it('keeps the names in the items of a list', async () => {
    const { blocks } = sectionIn(await runtime(), 'bundle#container-format');
    expect(blocks.slice(3, 5)).toEqual([
      {
        ...{ kind: 'list_item', depth: 1, marker: '1.', ids: ['containerFormat01'] },
        text: 'config.json: contains configuration data. This REQUIRED file MUST reside in the root of the bundle directory and MUST be named config.json. See config.json for more details.',
      },
      {
        ...{ kind: 'list_item', depth: 1, marker: '2.', ids: ['containerFormat02'] },
        text: "container's root filesystem: the directory referenced by root.path, if that property is set in config.json.",
      },
    ]);
  });
});

describe('a part of a specification', () => {
  const text = (value: string) => ({ kind: 'text' as const, value });

  it.each([
    ['runtime', 'config#linux-mount-options', 'config.md'],
    ['image', 'layer', 'layer.md'],
    ['distribution', 'extensions#name', 'extensions/README.md'],
    ['distribution', 'extensions/_oci#module-discover', 'extensions/_oci.md'],
  ] as const)(
    'of the %s specification for %s is the main file and %s',
    async (name, address, path) => {
      const { id, pages, ref } = NEWEST[name];
      const { requests, result } = await read(id, pages, { addresses: [text(address)] });
      const answer = await result;
      if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
      expect(requests).toEqual([{ url: raw(name, 'spec.md', ref) }, { url: raw(name, path, ref) }]);
      const { convention, partial, sections } = answer.document;
      expect(partial).toBe(true);
      expect(convention?.url).toBe(`${page(name, 'spec.md', ref)}#notational-conventions`);
      expect(sections.map(({ id: each }) => each)).toContain(address);
      expect(new Set(sections.map(({ url }) => url.split('#')[0]))).toEqual(
        new Set([page(name, 'spec.md', ref), page(name, path, ref)]),
      );
    },
  );

  it('is everything for an address that names no page', async () => {
    const { requests, result } = await read('OCI-DISTRIBUTION-1.1.1', DISTRIBUTION_1_1_1, {
      addresses: [text('pulling-manifests')],
    });
    expect(await result).toMatchObject({ state: 'read', document: { partial: false } });
    expect(requests).toHaveLength(4);
  });

  it('is the main file alone when a release has no extensions', async () => {
    const { requests, result } = await read('OCI-DISTRIBUTION-1.0.1', WITHOUT_EXTENSIONS, {
      addresses: [text('extensions#name')],
    });
    const answer = await result;
    if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
    expect(answer.document.partial).toBe(true);
    expect(answer.document.sections.at(-1)?.id).toBe('appendix');
    expect(requests).toEqual([
      { url: raw('distribution', 'spec.md', 'v1.0.1') },
      { url: raw('distribution', 'extensions/README.md', 'v1.0.1') },
    ]);
  });
});

describe('a draft', () => {
  const id = 'OCI-DISTRIBUTION-draft';
  const files = filesAt('distribution', DISTRIBUTION_DRAFT, MAIN.distribution);

  it('is read at the commit that main had, and its links lead to main', async () => {
    const { requests, result } = await read(id, files);
    const answer = await result;
    if (answer?.state !== 'read') throw new Error(`The text is ${answer?.state}.`);
    const { sections, ...document } = answer.document;
    expect(document).toEqual({
      entryId: id,
      version: MAIN.distribution,
      isLatest: true,
      partial: false,
      stamp: { etag: `"${MAIN.distribution}"`, readAt: READ_AT },
      convention: {
        quote: LONG,
        url: `${page('distribution', 'spec.md')}#notational-conventions`,
        caseRule: 'upper',
      },
    });
    expect(addresses(requests)).toEqual(Object.keys(files).sort());
    const order = new Set(sections.map(({ url }) => url.split('#')[0]));
    expect([...order]).toEqual(DISTRIBUTION_DRAFT.map(([path]) => page('distribution', path)));
    expect(rows(answer.document, 'extensions#table').at(-1)).toEqual([
      'table',
      [
        'Extension\tSummary',
        '_oci\tExtensions discovering extensions on registry server',
        '_catalog\tReserved prior extension',
        '_chainguard\tUsed by Chainguard',
        '_docker\tUsed by Docker Hub',
      ].join('\n'),
    ]);
  });

  it('is the same while main is, and so is a release for ever', async () => {
    const readAt = '2026-12-23T00:00:00.000Z';
    const draft = await read(id, {}, { have: { etag: `"${MAIN.distribution}"`, readAt } });
    expect(await draft.result).toEqual({ state: 'unchanged' });
    const release = await read('OCI-IMAGE-1.1.1', {}, { have: { readAt } });
    expect(await release.result).toEqual({ state: 'unchanged' });
    expect([...draft.requests, ...release.requests]).toEqual([]);
  });

  it('can be of an earlier commit, and of nothing that is no commit', async () => {
    const commit = 'd77f1f5ef8c6d1711f4adef8ad5c564ec4551499';
    const at = (version: string) => ({ version: { version, isLatest: false, url: '' } });
    const pages = filesAt('distribution', DISTRIBUTION_DRAFT, commit);
    const document = await documentOf(id, pages, at(commit));
    expect(document).toMatchObject({ version: commit, isLatest: false });
    expect(sectionIn(document, 'overview').url).toBe(
      `${page('distribution', 'spec.md', commit)}#overview`,
    );
    const url = raw('distribution', 'spec.md', commit);
    const before = await read(id, { [url]: NOT_FOUND }, at(commit));
    expect(await before.result).toEqual({ state: 'no_such_version' });
    const release = await read(id, {}, at('1.1.1'));
    expect(await release.result).toEqual({ state: 'no_such_version' });
    expect(release.requests).toEqual([]);
  });
});

describe('a text that is not there', () => {
  const layer = raw('image', 'layer.md', 'v1.1.1');

  it('is a broken link when a tag has no main file, and no version for another number', async () => {
    const url = raw('image', 'spec.md', 'v1.1.1');
    const { requests, result } = await read('OCI-IMAGE-1.1.1', { [url]: NOT_FOUND });
    expect(await result).toEqual({ state: 'unreadable', why: 'broken_link' });
    expect(requests).toEqual([{ url }]);
    const version = { version: '1.1.0', url: page('image', 'spec.md'), isLatest: false };
    const other = await read('OCI-IMAGE-1.1.1', {}, { version });
    expect(await other.result).toEqual({ state: 'no_such_version' });
    expect(other.requests).toEqual([]);
  });

  it.each<[string, Record<string, FakePage>, string]>([
    ['OCI-IMAGE-1.1.1', IMAGE_1_1_1, layer],
    // Only the extensions can be missing.
    [
      ...(['OCI-DISTRIBUTION-1.0.1', WITHOUT_EXTENSIONS] as const),
      raw('distribution', 'detail.md', 'v1.0.1'),
    ],
    ['OCI-RUNTIME-1.3.0', RUNTIME_1_3_0, raw('runtime', 'glossary.md', 'v1.3.0')],
  ])('is a failure for a file that %s links', async (id, pages, url) => {
    const { result } = await read(id, { ...pages, [url]: NOT_FOUND });
    await expect(result).rejects.toMatchObject(unavailable(url));
  });

  it('is a failure for the extensions too when the host gives no answer about them', async () => {
    for (const url of extensionsAt('v1.0.1')) {
      for (const page_ of [{ status: 500 }, { fails: unreachable(url) }]) {
        const { result } = await read('OCI-DISTRIBUTION-1.0.1', {
          ...WITHOUT_EXTENSIONS,
          [url]: page_,
        });
        await expect(result).rejects.toMatchObject(unavailable(url));
      }
    }
  });

  it.each<[string, FakePage]>([
    ['empty', markdown('')],
    ['an error page', ERROR_PAGE],
    ['cut short on its way', { fails: unreachable(raw('image', 'spec.md', 'v1.1.1')) }],
  ])('is a failure when the main file is %s', async (_, file) => {
    for (const name of NAMES) {
      const { id, pages, ref } = NEWEST[name];
      const { result } = await read(id, { ...pages, [raw(name, 'spec.md', ref)]: file });
      await expect(result).rejects.toMatchObject(UNAVAILABLE);
    }
  });

  it.each<[string, FakePage]>([
    ['empty', markdown('')],
    ['cut short on its way', { fails: unreachable(layer) }],
  ])('is a failure when another file is %s', async (_, file) => {
    const { result } = await read('OCI-IMAGE-1.1.1', { ...IMAGE_1_1_1, [layer]: file });
    await expect(result).rejects.toMatchObject(UNAVAILABLE);
  });

  // Every file of a specification has a heading.
  it('is a failure when another file is an error page with status 200', async () => {
    const { result } = await read('OCI-IMAGE-1.1.1', { ...IMAGE_1_1_1, [layer]: ERROR_PAGE });
    await expect(result).rejects.toMatchObject(UNAVAILABLE);
  });

  const readMoved = async (name: SpecificationName) => {
    const { id, pages, ref } = NEWEST[name];
    const url = raw(name, 'spec.md', ref);
    const moved = markdown('# Open Container Initiative\n\nThis file has moved.\n');
    return { url, ...(await read(id, { ...pages, [url]: moved })) };
  };

  it.each(['image', 'runtime'] as const)(
    'is a failure when the main file of the %s specification links no other',
    async (name) => {
      const { result, url } = await readMoved(name);
      await expect(result).rejects.toMatchObject(unavailable(url));
    },
  );

  // The extensions are asked for in any case, and must not hide that the main file links nothing.
  it('is a failure when that of the distribution specification links no other', async () => {
    const { result, url } = await readMoved('distribution');
    await expect(result).rejects.toMatchObject(unavailable(url));
  });

  it('is too large above 2 MB, for the main file and for any other', async () => {
    const large = markdown('a'.repeat(2 * 1024 * 1024 + 1));
    for (const path of ['spec.md', 'layer.md']) {
      const pages = { ...IMAGE_1_1_1, [raw('image', path, 'v1.1.1')]: large };
      expect(await (await read('OCI-IMAGE-1.1.1', pages)).result).toEqual({
        state: 'unreadable',
        why: 'too_large',
      });
    }
  });

  it("ends with the caller's own error when the caller goes", async () => {
    const gone = new Error('The caller has gone.');
    const { result } = await read('OCI-IMAGE-1.1.1', IMAGE_1_1_1, {}, AbortSignal.abort(gone));
    await expect(result).rejects.toBe(gone);
  });
});

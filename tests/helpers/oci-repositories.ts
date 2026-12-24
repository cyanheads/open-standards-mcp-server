/**
 * @fileoverview The three repositories of the Open Container Initiative as GitHub answers for them: the commit of `main`, the releases, and the files of a specification at a release or a commit. The texts are the excerpts in `tests/fixtures/oci/`, and whole files that the tests of the shared readers have.
 * @module tests/helpers/oci-repositories
 */

import type { FakePage } from './fake-hosts.js';
import { fixtureText } from './fixtures.js';
import { json, markdown, raw as rawFile } from './mcp-repository.js';

export type SpecificationName = 'distribution' | 'image' | 'runtime';
/** In the order of the list. */
export const NAMES = ['image', 'distribution', 'runtime'] as const satisfies SpecificationName[];

export const repositoryOf = (name: SpecificationName): string => `opencontainers/${name}-spec`;

/** Where `main` is. The first two are commits of those repositories, and the third is made up. */
export const MAIN = {
  image: '4feed4a6674e59d301b9294f187ac46acb2de99f',
  distribution: 'ef28f81727c3b5e98ab941ae050098ea664c0960',
  runtime: '3a1c5f0e9b7d2486c0fe13579bdf02468ace1357',
} as const satisfies Record<SpecificationName, string>;

export const headOf = (name: SpecificationName): string =>
  `https://api.github.com/repos/${repositoryOf(name)}/commits/main`;
export const releasesUrl = (name: SpecificationName): string =>
  `https://api.github.com/repos/${repositoryOf(name)}/releases?per_page=100`;
/** Where the text of a file is read. */
export const raw = (name: SpecificationName, path: string, ref: string): string =>
  rawFile(path, ref, repositoryOf(name));
/** Where a person reads it. */
export const page = (name: SpecificationName, path: string, ref = 'main'): string =>
  `https://github.com/${repositoryOf(name)}/blob/${ref}/${path}`;

export const releasesText = (name: SpecificationName): string =>
  fixtureText(`oci/${name}-releases.json`);

/** GitHub's records of the releases of a specification, newest first. */
export const releaseRecords = (name: SpecificationName) =>
  JSON.parse(releasesText(name)) as {
    prerelease: boolean;
    published_at: string;
    tag_name: string;
  }[];

/** What the list `oci` is read from. */
export const repositories = (): Record<string, FakePage> =>
  Object.fromEntries(
    NAMES.flatMap((name) => [
      [
        headOf(name),
        { body: MAIN[name], contentType: 'application/vnd.github.sha; charset=utf-8' },
      ],
      [releasesUrl(name), json(releasesText(name))],
    ]),
  );

/** The files of a specification in the order of its document: the path in the repository, and the fixture that is its text. */
export type Files = readonly (readonly [path: string, fixture: string])[];

const from = (folder: string, ...ids: string[]): Files =>
  ids.map((id) => [`${id}.md`, `${folder}/${id}.md`]);

export const IMAGE: Files = [
  ...from('github/image-spec', 'spec', 'media-types'),
  ...from('oci/image', 'descriptor'),
  ...from('github/image-spec', 'image-layout', 'manifest', 'image-index', 'layer'),
  ...from('oci/image', 'config'),
  ...from('github/image-spec', 'annotations', 'conversion', 'considerations', 'artifacts-guidance'),
];

const CONTENT_NEGOTIATION = [
  'content-negotiation.md',
  'markdown/distribution-content-negotiation.md',
] as const;
export const DISTRIBUTION: Files = [
  ...from('oci/distribution', 'spec'),
  CONTENT_NEGOTIATION,
  ...from('oci/distribution', 'extensions/README', 'extensions/_oci'),
];
/** Its extensions came later. */
export const DISTRIBUTION_1_0_1: Files = from(
  'oci/distribution-1.0.1',
  ...['spec', 'content-negotiation', 'detail'],
);
/** On `main`, where two of the files are the same as at the last release. */
export const DISTRIBUTION_DRAFT: Files = [
  ...from('oci/distribution-main', 'spec'),
  CONTENT_NEGOTIATION,
  ...from('oci/distribution-main', 'extensions/README'),
  ...from('oci/distribution', 'extensions/_oci'),
];

export const RUNTIME: Files = [
  ...from('github/runtime-spec', 'spec'),
  ...from('oci/runtime', 'principles', 'bundle', 'runtime', 'runtime-linux', 'config'),
  ...from('oci/runtime', 'config-freebsd', 'config-linux', 'config-solaris', 'config-windows'),
  ...from('oci/runtime', 'config-vm', 'config-zos', 'features', 'features-linux'),
  ['glossary.md', 'markdown/runtime-glossary.md'],
];

/** What the raw host has of a specification at a tag or a commit. */
export const filesAt = (
  name: SpecificationName,
  files: Files,
  ref: string,
): Record<string, FakePage> =>
  Object.fromEntries(
    files.map(([path, fixture]) => [raw(name, path, ref), markdown(fixtureText(fixture))]),
  );

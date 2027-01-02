/**
 * @fileoverview Reads a publisher's address into the document it names, its version, and the place inside it. Addresses are only compared: nothing here or behind it fetches one that a caller gave.
 * @module src/domain/reference/urls
 */

import type { BodyId, Locator, ParsedReference, ReferenceTarget } from '../model.js';
import { outsideConventions } from '../semantic-conventions.js';
import { readOasisFile } from './oasis-files.js';
import { matchIdentifier, nistFirstEdition } from './patterns.js';
import { isoDate, versionName } from './versions.js';

/** Percent-escapes decoded once. Text with a malformed escape stays as it is. */
export function decodeEscapes(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** An address taken apart. */
interface Address {
  /** Without `www.`, and with a port that isn't the scheme's own. */
  host: string;
  /** Decoded, in lower case, without empty ones and without a final index page. */
  path: string[];
}

const PAGE_EXTENSION = /\.html?$/;

function takeApart(url: URL): Address {
  const host = url.host.replace(/^www\./, '');
  const path = url.pathname
    .split('/')
    .map((part) => decodeEscapes(part).toLowerCase())
    .filter((part) => part !== '');
  const last = path.at(-1);
  // On opentelemetry.io, `/docs/specs/otel/overview/` is a page of its own, not a W3C directory index.
  if (
    last !== undefined &&
    (host === 'opentelemetry.io'
      ? /^index(?:\.html?)?$/.test(last)
      : /^(?:index|overview)(?:\.html?)?$/.test(last))
  ) {
    path.pop();
  }
  // CloudEvents names one release `v1.0.2` in its links and `ce@v1.0.2` in its tags.
  return {
    host,
    path: path.map((part) => part.replace(/^ce@(?=v\d)/, '')),
  };
}

const spell = ({ host, path }: Address) =>
  [host, ...path.with(-1, (path.at(-1) ?? '').replace(PAGE_EXTENSION, ''))].join('/');

const spellAddress = (address: Address) =>
  address.path.length === 0 ? address.host : spell(address);

/**
 * The form addresses are compared in, and the key of the `urls` table: host and path in lower case, without the scheme, `www.`, the query, the fragment, a final slash, an index page, or `.html`. Undefined for text that isn't an address.
 *
 * Store it for an entry's `url` and for its `textUrl`.
 */
export function canonicalUrl(url: string): string | undefined {
  const parsed = URL.parse(url);
  return parsed && /^https?:$/.test(parsed.protocol) ? spellAddress(takeApart(parsed)) : undefined;
}

/** Keep editor candidates separate so an exact publication at the same address wins. */
export const editorDraftKey = (canonical: string) => `w3c-editor:${canonical}`;

type Reader = (path: readonly string[], address: Address) => ReferenceTarget | undefined;

/** The last part of a path that is an RFC, a set of them, or a draft: `/doc/html/rfc9110`, `/info/bcp14`, `/doc/draft-ietf-tls-esni/18/`. */
const ietf: Reader = (path) => {
  for (const [i, part] of [...path.entries()].reverse()) {
    if (!/^(?:rfc|bcp|std|fyi)\d|^draft-/.test(part)) continue;
    const target = matchIdentifier(part.replace(/(?:\.(?:txt|html|pdf|ps|xml|json))+$/, ''));
    const revision = path[i + 1];
    return target?.kind === 'id' && target.version === undefined && /^\d\d$/.test(revision ?? '')
      ? { ...target, version: revision ?? '' }
      : target;
  }
  return;
};

/**
 * The id of a W3C specification: its short name, `css-grid-2`, with `w3c-` before one that has only letters, `w3c-encoding`.
 *
 * A bare word is what people write for the standard they know, which for `encoding`, `dom`, and `html` is WHATWG's, so an id that was one would not lead back to its own entry.
 */
export const w3cId = (shortName: string): string =>
  /^\p{L}+$/u.test(shortName) ? `w3c-${shortName}` : shortName;

/** `/TR/2018/REC-WCAG21-20180605/` names WCAG21 as it was on that day. */
const DATED_TR = /^[a-z]+-(.+)-(\d{4})(\d{2})(\d{2})$/;

const w3c: Reader = ([root, year, name], address) => {
  if (root === 'tr' && address.path.length === 2 && year === 'wcag2') {
    return { kind: 'series', body: 'w3c', series: 'wcag', version: '2' };
  }
  const [, , y, m, d] =
    (root === 'tr' && /^\d{4}$/.test(year ?? '') && DATED_TR.exec(name ?? '')) || [];
  const version = y === undefined ? undefined : isoDate(`${y}-${m}-${d}`);
  return { kind: 'url', url: spellAddress(address), ...(version !== undefined && { version }) };
};

const whatwg = (spec: string): Reader => {
  const target = { kind: 'id', body: 'whatwg', id: `whatwg-${spec}` } as const;
  return ([first, second]) => {
    if (first === undefined || first === 'multipage' || first === 'dev') return target;
    const version =
      (first === 'commit-snapshots' && /^[0-9a-f]{7,40}$/.exec(second ?? '')) ||
      (first === 'review-drafts' && /^\d{4}-\d{2}$/.exec(second ?? ''));
    return version ? { ...target, version: version[0] } : undefined;
  };
};

const edition = (series: string, printed?: string): ReferenceTarget | undefined => {
  if (printed === undefined) return { kind: 'series', body: 'ecma', series };
  const version = /^\d+(?:\.\d)?$/.test(printed) && versionName('ecma', series, printed);
  return version ? { kind: 'series', body: 'ecma', series, version } : undefined;
};

/** The text at `tc39.es` is the draft, but for the published year copies beside it. */
const tc39: Reader = ([spec, year]) => {
  const number = spec === 'source-map' ? '426' : /^ecma(262|402|426)$/.exec(spec ?? '')?.[1];
  if (number === undefined) return;
  const series = `ECMA${number}`;
  return /^20\d\d$/.test(year ?? '')
    ? edition(series, year)
    : { kind: 'series', body: 'ecma', series, version: 'draft' };
};

const ecmaInternational: Reader = (path) => {
  const at = path.findIndex((part) => /^ecma-(?:262|402|426)$/.test(part));
  const series = path[at]?.toUpperCase().replace('-', '');
  return series === undefined ? undefined : edition(series, path[at + 1]);
};

/** `-final`, `-ID3`, `-errata2`, and `-03` name a version of the page without them. */
const openid: Reader = ([root, file]) => {
  if (root !== 'specs' || file === undefined) return;
  const [, id = '', version] =
    /^(.+?)(?:-(final|id\d+|errata\d+|\d\d))?$/.exec(file.replace(PAGE_EXTENSION, '')) ?? [];
  return { kind: 'id', body: 'openid', id, ...(version !== undefined && { version }) };
};

const openapi: Reader = ([family = '', file, ...rest]) => {
  if (!/^(?:oas|arazzo|overlay)$/.test(family) || rest.length > 0) return;
  const series = family === 'oas' ? 'OPENAPI' : family.toUpperCase();
  const version = /^v?(\d+(?:\.\d+){1,2})(?:\.html)?$/.exec(file ?? '')?.[1];
  if (version !== undefined) return { kind: 'series', body: 'openapi', series, version };
  return file === undefined || /^latest(?:\.html)?$/.test(file)
    ? { kind: 'series', body: 'openapi', series }
    : undefined;
};

/** `$schema` names a release and not one of its documents: `/draft/2020-12/schema`, `/draft-07/schema`. */
const jsonSchema: Reader = (path) => {
  const release = /^(?:draft\/(\d{4}-\d{2})|(draft-\d{2}))\/schema$/.exec(path.join('/'));
  if (release) return { kind: 'group', id: `JSONSCHEMA-${release[1] ?? release[2]}` };
  return path.join('/') === 'specification' ? { kind: 'group', id: 'JSONSCHEMA' } : undefined;
};

const graphql: Reader = (path) => {
  const release = path.find((part) => part !== 'graphql-spec' && part !== 'graphql');
  if (release === undefined) return { kind: 'series', body: 'graphql', series: 'GRAPHQL' };
  const version = release === 'draft' ? release : isoDate(release);
  return version === undefined || path.at(-1) !== release
    ? undefined
    : { kind: 'series', body: 'graphql', series: 'GRAPHQL', version };
};

/** The last part of a path that says which printing of a finished publication it is, and no stage of a draft. */
const PRINTING = /^(?:upd\d+|final(?:-\(\d+\))?)$/;

/**
 * The id of a NIST publication from the path of its page, or undefined for another page: `/pubs/sp/800/53/r5/upd1/final` is `SP800-53r5`. Its series is what comes before the revision.
 *
 * A single letter, a part, a volume, and a supplement belong to the series. An update and `final` add nothing, and any other last part is a draft's stage.
 */
export function nistPublication(
  path: readonly string[],
): { id: string; series: string; version?: string } | undefined {
  const [root, kind, ...parts] = path;
  if (root !== 'pubs') return undefined;
  if (kind === 'fips') {
    const [printed = '', stage = 'final'] = parts;
    const [, number, version] = /^(\d+)(?:-(\d+))?$/.exec(printed) ?? [];
    if (number === undefined) return undefined;
    const id = `FIPS${printed}${PRINTING.test(stage) ? '' : `-${stage}`}`;
    return { id, series: `FIPS${number}`, ...(version !== undefined && { version }) };
  }
  const [family, number, ...rest] = parts;
  if (kind !== 'sp' || !/^\d+$/.test(family ?? '') || !/^\d+$/.test(number ?? '')) return undefined;
  let series = `SP${family}-${number}`;
  let suffix = '';
  let version: string | undefined;
  for (const part of rest) {
    const revision = /^(?:r|ver)?(\d+)$/.exec(part)?.[1];
    if (revision !== undefined) {
      suffix += part === revision ? `-${part}` : part;
      version = revision;
    } else if (/^[a-z]$/.test(part)) series += part.toUpperCase();
    else if (/^(?:pt|v)\d+$/.test(part)) series += part;
    else if (part === 'sup') series += '-sup';
    else if (!PRINTING.test(part)) suffix += `-${part}`;
  }
  return { id: `${series}${suffix}`, series, ...(version !== undefined && { version }) };
}

/** The base identifier prefix and trailing segments of a pre-2024 CSRC `/publications/detail/` path. */
function legacyCsrc(
  path: readonly string[],
): { base: string; rest: readonly string[] } | undefined {
  const [root, detail, kind, number = '', ...rest] = path;
  if (
    root !== 'publications' ||
    detail !== 'detail' ||
    (kind !== 'sp' && kind !== 'fips') ||
    number === ''
  ) {
    return undefined;
  }
  return { base: `${kind} ${number.replaceAll(/-(?=part|vol)|(?<=part|vol)-/g, ' ')}`, rest };
}

const csrc: Reader = (path) => {
  const publication = nistPublication(path);
  if (publication) return { kind: 'id', body: 'nist', id: publication.id };
  // The addresses from before 2024: `/publications/detail/sp/800-53/rev-5/final`, `/publications/detail/sp/800-63/3/final`, `/publications/detail/fips/140/3/final`.
  const legacy = legacyCsrc(path);
  if (!legacy) return;
  const { base, rest } = legacy;
  // Keep all qualifiers together so an unrecognized one cannot silently select the first edition.
  const archive = rest.indexOf('archive');
  const tail = archive === -1 ? rest.at(-1) : undefined;
  const isDraft = tail === 'draft';
  const end = archive !== -1 ? archive : tail === 'final' || isDraft ? -1 : rest.length;
  const qualifier = rest.slice(0, end).join('-');
  const joined =
    qualifier === ''
      ? ''
      : /^\d+$/.test(qualifier)
        ? `-${qualifier}`
        : ` ${qualifier.replaceAll('-', ' ')}`;
  return nistFirstEdition(matchIdentifier(`${base}${joined}${isDraft ? ' ipd' : ''}`.trim()));
};

/** File names hold the printed identifier: `NIST.SP.800-53r5.pdf`, `nistspecialpublication800-38d.pdf`, `fipspub186.pdf`. */
const nistFile: Reader = (path) => {
  const file = (path.at(-1) ?? '').replace(/\.(?:pdf|html?)$/, '');
  return nistFirstEdition(
    matchIdentifier(
      file.replace(/^nistspecialpublication/, 'sp ').replace(/^fipspub(?=\d)/, 'fips '),
    ),
  );
};

/** `pages.nist.gov/800-63-4/sp800-63b.html` is SP 800-63B-4. */
const nistPages: Reader = ([release, file]) => {
  const revision = /^800-63-(\d)$/.exec(release ?? '')?.[1];
  if (revision === undefined) return;
  const letter = /^sp800-63([a-c])\.html$/.exec(file ?? '')?.[1] ?? '';
  return matchIdentifier(`SP 800-63${letter}-${revision}`);
};

const mcp = ([root, second, third]: readonly string[]): ReferenceTarget | undefined => {
  if (root === 'seps') return sep(second);
  if (root === 'community' && second === 'seps') return sep(third);
  if (root !== 'specification') return undefined;
  const version = /^(?:\d{4}-\d{2}-\d{2}|draft)$/.exec(second ?? '')?.[0];
  return { kind: 'series', body: 'mcp', series: 'MCP', ...(version !== undefined && { version }) };
};

function sep(file: string | undefined): ReferenceTarget | undefined {
  const number = /^0*(\d+)(?:-|\.|$)/.exec(file ?? '')?.[1];
  return number === undefined ? undefined : { kind: 'id', body: 'mcp', id: `SEP-${number}` };
}

/** The version a branch or tag stands for, or nothing for a repository's home page. */
function atRef(ref: string | undefined): { version?: string } | undefined {
  if (ref === undefined) return {};
  if (ref === 'main' || ref === 'master') return { version: 'draft' };
  const version = /^v?(\d+(?:\.\d+)+)$/.exec(ref)?.[1];
  return version === undefined ? undefined : { version };
}

/** Extensions under `specification/` that are assets or schemas rather than specification documents. */
const NON_DOC_EXTENSION = /\.(?:png|jpe?g|gif|svg|webp|pdf|proto|ya?ml|json)$/i;

/** The id of an OpenTelemetry specification document from the segments under `specification/` or `/docs/specs/otel/`. */
function otelSpecId(segments: readonly string[], prefix = 'OTEL'): string | undefined {
  const parts = segments.map((part, i) =>
    i === segments.length - 1 ? part.replace(/\.(?:md|html?)$/, '') : part,
  );
  if (parts.some((part) => NON_DOC_EXTENSION.test(part))) return undefined;
  const trimmed = parts.at(-1) === 'readme' ? parts.slice(0, -1) : parts;
  if (trimmed.length === 0) return prefix;
  if (prefix === 'OTEL' && trimmed.join('/') === 'protocol/otlp') return 'OTLP';
  return `${prefix}-${trimmed
    .map((part) => part.replaceAll('_', '-'))
    .join('-')
    .toUpperCase()}`;
}

/** The release version of an OpenTelemetry GitHub ref: none for `main`/`master` or the repository root, semver for a release tag. */
function otelRef(ref: string | undefined): { version?: string } | undefined {
  if (ref === undefined || ref === 'main' || ref === 'master') return {};
  const version = /^v?(\d+(?:\.\d+)+)$/.exec(ref)?.[1];
  return version === undefined ? undefined : { version };
}

function conventions(parts: readonly string[], ref?: string): ReferenceTarget | undefined {
  if (outsideConventions(parts[0]))
    return { kind: 'uncovered', body: `OpenTelemetry Semantic Conventions ${parts[0]}` };
  const at = otelRef(ref);
  const id = otelSpecId(parts, 'SEMCONV');
  if (at && id) return { kind: 'id', body: 'opentelemetry', id, ...at };
  return undefined;
}

const opentelemetry: Reader = ([docs, specs, section, ...rest]) => {
  if (docs !== 'docs' || specs !== 'specs') return;
  if (section === 'semconv') return conventions(rest);
  if (section === 'otlp') {
    return rest.length === 0 ? { kind: 'id', body: 'opentelemetry', id: 'OTLP' } : undefined;
  }
  if (section !== 'otel') return;
  const id = otelSpecId(rest);
  return id === undefined ? undefined : { kind: 'id', body: 'opentelemetry', id };
};

/** A repository is a specification when its publisher keeps the text there. */
const repository = ([owner, repo, ref, ...file]: readonly string[]):
  | ReferenceTarget
  | undefined => {
  const name = `${owner}/${repo}`;
  const oci = /^opencontainers\/(image|distribution|runtime)-spec$/.exec(name)?.[1];
  if (oci !== undefined) {
    const at = atRef(ref);
    return at && { kind: 'series', body: 'oci', series: `OCI-${oci.toUpperCase()}`, ...at };
  }
  // Every extension and every adapter is a page of one document.
  const folder =
    name === 'cloudevents/spec'
      ? /^cloudevents\/(extensions|adapters)\//.exec(file.join('/'))
      : null;
  if (folder?.[1] !== undefined) {
    return {
      kind: 'id',
      body: 'cloudevents',
      id: `CLOUDEVENTS-${folder[1].toUpperCase()}`,
      ...(ref !== undefined && /^[0-9a-f]{40}$/.test(ref) && { version: ref }),
    };
  }
  if (
    name === 'cloudevents/spec' &&
    (file.length === 0 || file.join('/') === 'cloudevents/spec.md')
  ) {
    const at = atRef(ref);
    return at && { kind: 'series', body: 'cloudevents', series: 'CLOUDEVENTS', ...at };
  }
  if (name === 'oai/openapi-specification') {
    const version = /^versions\/(\d+\.\d+(?:\.\d+)?)\.md$/.exec(file.join('/'))?.[1];
    return version === undefined
      ? undefined
      : { kind: 'series', body: 'openapi', series: 'OPENAPI', version };
  }
  if (/^modelcontextprotocol\/(?:modelcontextprotocol|specification)$/.test(name)) {
    const [root, folder = '', ...rest] = file;
    if (root === 'docs') return mcp([folder, ...rest]);
    if (root === 'schema') return mcp(['specification', folder]);
  }
  if (name === 'open-telemetry/semantic-conventions' && (file.length === 0 || file[0] === 'docs')) {
    return conventions(file.slice(1), ref);
  }
  if (name === 'open-telemetry/opentelemetry-specification') {
    const at = otelRef(ref);
    if (!at) return undefined;
    if (file.length === 0) return { kind: 'id', body: 'opentelemetry', id: 'OTEL', ...at };
    if (file[0] !== 'specification') return undefined;
    const id = otelSpecId(file.slice(1));
    if (id === undefined) return undefined;
    // `specification/protocol/otlp.md` redirects to OTLP, whose release tags belong to `opentelemetry-proto`.
    return id === 'OTLP'
      ? { kind: 'id', body: 'opentelemetry', id }
      : { kind: 'id', body: 'opentelemetry', id, ...at };
  }
  if (
    name === 'open-telemetry/opentelemetry-proto' &&
    (file.length === 0 || file.join('/') === 'docs/specification.md')
  ) {
    const at = otelRef(ref);
    return at && { kind: 'id', body: 'opentelemetry', id: 'OTLP', ...at };
  }
  return undefined;
};

const FILE_VIEW = /^(?:blob|tree|raw|blame)$/;

/** `/{owner}/{repo}/blob/{ref}/{file}`, `/tree/{ref}`, and `/releases/tag/{ref}`. */
const github: Reader = ([owner = '', repo = '', view, ...rest]) => {
  if (view === 'releases') {
    return rest[0] === 'tag' ? repository([owner, repo, rest[1] ?? '']) : undefined;
  }
  if (view !== undefined && !FILE_VIEW.test(view)) return;
  return repository([owner, repo, ...rest]);
};

const commonmark: Reader = ([version, ...rest]) => {
  if (rest.length > 0) return;
  const series = { kind: 'series', body: 'commonmark', series: 'COMMONMARK' } as const;
  if (version === undefined || version === 'current') return series;
  return /^\d+(?:\.\d+)+$/.test(version) ? { ...series, version } : undefined;
};

/** A DOI names an RFC or a NIST publication by its printed identifier. */
const doi: Reader = (path) => matchIdentifier(path.join('/'));

const unread: Reader = () => undefined;

/** Hosts by exact name. An address on any other host is not a publisher's, however close the name looks. */
const HOSTS: ReadonlyMap<string, { body?: BodyId; read: Reader }> = new Map<
  string,
  { body?: BodyId; read: Reader }
>([
  ['rfc-editor.org', { body: 'ietf', read: ietf }],
  ['errata.rfc-editor.org', { body: 'ietf', read: unread }],
  ['datatracker.ietf.org', { body: 'ietf', read: ietf }],
  ['tools.ietf.org', { body: 'ietf', read: ietf }],
  ['ietf.org', { body: 'ietf', read: ietf }],
  ['httpwg.org', { body: 'ietf', read: ietf }],
  ['w3.org', { body: 'w3c', read: w3c }],
  [
    'whatwg.org',
    {
      body: 'whatwg',
      read: (path, address) =>
        path[0] === 'html' || path[1] === 'web-apps' ? whatwg('html')([], address) : undefined,
    },
  ],
  [
    '262.ecma-international.org',
    { body: 'ecma', read: ([version]) => edition('ECMA262', version) },
  ],
  [
    '402.ecma-international.org',
    { body: 'ecma', read: ([version]) => edition('ECMA402', version) },
  ],
  [
    '426.ecma-international.org',
    { body: 'ecma', read: ([version]) => edition('ECMA426', version) },
  ],
  ['ecma-international.org', { body: 'ecma', read: ecmaInternational }],
  ['tc39.es', { body: 'ecma', read: tc39 }],
  ['openid.net', { body: 'openid', read: openid }],
  ['spec.openapis.org', { body: 'openapi', read: openapi }],
  ['json-schema.org', { body: 'json-schema', read: jsonSchema }],
  ['spec.graphql.org', { body: 'graphql', read: graphql }],
  ['graphql.github.io', { body: 'graphql', read: graphql }],
  [
    'facebook.github.io',
    {
      body: 'graphql',
      read: (path, address) => (path[0] === 'graphql' ? graphql(path, address) : undefined),
    },
  ],
  ['csrc.nist.gov', { body: 'nist', read: csrc }],
  ['nvlpubs.nist.gov', { body: 'nist', read: nistFile }],
  ['pages.nist.gov', { body: 'nist', read: nistPages }],
  ['docs.oasis-open.org', { body: 'oasis', read: unread }],
  ['docs.oasis-open-projects.org', { body: 'oasis', read: unread }],
  ['modelcontextprotocol.io', { body: 'mcp', read: mcp }],
  ['spec.modelcontextprotocol.io', { body: 'mcp', read: mcp }],
  ['spec.commonmark.org', { body: 'commonmark', read: commonmark }],
  ['opentelemetry.io', { body: 'opentelemetry', read: opentelemetry }],
  ['github.com', { read: github }],
  ['raw.githubusercontent.com', { read: repository }],
  ['doi.org', { read: doi }],
  ['dx.doi.org', { read: doi }],
]);

const WHATWG_HOST = /^([a-z0-9-]+)\.spec\.whatwg\.org$/;

function hostRow(host: string): { body?: BodyId; read: Reader } | undefined {
  const spec = WHATWG_HOST.exec(host)?.[1];
  return spec === undefined ? HOSTS.get(host) : { body: 'whatwg', read: whatwg(spec) };
}

const GITHUB_OWNERS: ReadonlyMap<string, BodyId> = new Map([
  ['opencontainers', 'oci'],
  ['cloudevents', 'cloudevents'],
  ['modelcontextprotocol', 'mcp'],
  ['open-telemetry', 'opentelemetry'],
]);

/** The publisher whose list can hold a target of kind `url`. Undefined when any or none could. */
export function urlBody(canonical: string): BodyId | undefined {
  const [host = '', owner = ''] = canonical.split('/');
  if (host === 'github.com') return GITHUB_OWNERS.get(owner);
  return hostRow(host)?.body;
}

/** The page of a document kept as several files that an address opens: `server/tools`, `manifest`. */
function pageOf({ host, path }: Address): string | undefined {
  const file = (parts: readonly string[]) =>
    parts
      .join('/')
      .replace(/\.(?:mdx?|html?)$/, '')
      .replace(/(?:^|\/)(?:index|readme)$/, '');
  if (host === 'modelcontextprotocol.io' || host === 'spec.modelcontextprotocol.io') {
    if (path[0] !== 'specification') return undefined;
    const isVersioned = /^(?:\d{4}-\d{2}-\d{2}|draft|latest)$/.test(path[1] ?? '');
    return file(path.slice(isVersioned ? 2 : 1));
  }
  const raw = host === 'raw.githubusercontent.com';
  if (!raw && host !== 'github.com') return undefined;
  const [owner, , ...rest] = path;
  if (!raw && !FILE_VIEW.test(rest[0] ?? '')) return undefined;
  const inRepository = rest.slice(raw ? 1 : 2);
  if (owner === 'opencontainers') return file(inRepository).replace(/^spec$/, '');
  if (owner === 'cloudevents') {
    const isPage = /^(?:extensions|adapters)$/.test(inRepository[1] ?? '');
    return isPage ? file(inRepository.slice(2)) : undefined;
  }
  if (owner !== 'modelcontextprotocol') return undefined;
  if (inRepository[0] === 'schema') return 'schema';
  return inRepository[1] === 'specification' ? file(inRepository.slice(3)) : undefined;
}

/** The place a fragment names: a page of a PDF or a paged RFC, or an anchor, inside `page` when the document is kept as several. */
export function fragmentLocator(fragment: string, page?: string): Locator | undefined {
  const anchor = decodeEscapes(fragment);
  if (page !== undefined && page !== '') {
    return anchor === ''
      ? { kind: 'text', value: page }
      : { kind: 'anchor', value: `${page}#${anchor}` };
  }
  if (anchor === '') return undefined;
  const number = /^page[-=](\d+)$/.exec(anchor)?.[1];
  return number === undefined ? { kind: 'anchor', value: anchor } : { kind: 'page', value: number };
}

/** An address as pasted: with its scheme, without one on a publisher's host, or starting `//`. Undefined for other text. */
function parseAddress(text: string): URL | undefined {
  if (/\s/.test(text)) return undefined;
  if (/^https?:\/\//i.test(text)) return URL.parse(text) ?? undefined;
  const bare = text.replace(/^\/\//, '');
  const host = /^[a-z0-9.-]+/i
    .exec(bare)?.[0]
    .toLowerCase()
    .replace(/^www\./, '');
  if (host === undefined || !hostRow(host) || !/^[a-z0-9.-]+(?:[/#?]|$)/i.test(bare))
    return undefined;
  return URL.parse(`https://${bare}`) ?? undefined;
}

/**
 * The document and the place an address names. Undefined when the text isn't an address.
 *
 * An address no rule here reads is a target of kind `url`, whose `url` is its canonical form: the catalog may hold it, and `urlGuesses()` has what else it could be.
 */
export function readUrl(text: string): ParsedReference | undefined {
  const url = parseAddress(text);
  if (!url) return undefined;
  const address = takeApart(url);
  const report = erratumId(url, address.host);
  if (report !== undefined) return { target: { kind: 'erratum', id: report } };
  const target = hostRow(address.host)?.read(address.path, address) ?? {
    kind: 'url' as const,
    url: spellAddress(address),
  };
  const locator = fragmentLocator(url.hash.slice(1), pageOf(address));
  return { target, ...(locator && { locator }) };
}

/** The RFC Editor's original report links and the addresses they now redirect to. */
function erratumId(url: URL, host: string): string | undefined {
  const current = host === 'errata.rfc-editor.org';
  if (!current && host !== 'rfc-editor.org') return;
  const path = url.pathname.toLowerCase();
  const direct = (current ? /^\/eid(\d+)\/?$/ : /^\/errata\/eid(\d+)\/?$/).exec(path)?.[1];
  const query = current ? 'errata_id' : 'eid';
  const search = current ? /^\/search\/?$/.test(path) : path === '/errata_search.php';
  const id = direct ?? (search ? url.searchParams.get(query) : undefined);
  if (!id || !/^\d+$/.test(id)) return;
  for (const [key, value] of url.searchParams)
    if ((key === 'eid' || key === 'errata_id') && value !== id) return;
  return id.replace(/^0+(?=\d)/, '');
}

/** What an address could mean when the catalog doesn't hold it. */
export interface UrlGuess {
  /** False for another text of the same specification, such as an editor's draft: a candidate and never the answer. */
  isSame: boolean;
  target: ReferenceTarget;
}

/** The document and the stage of a path on OASIS's server: the version folder, `/mqtt/mqtt/v5.0/os/`, or a file. */
function oasisTarget(path: string): ReferenceTarget | undefined {
  const { folderStage, id, merged, stage } = readOasisFile(
    `/${path}`.replace(/\.(?:pdf|docx?|odt|zip|md)$/, ''),
  );
  const version = merged ?? stage ?? folderStage;
  return id === ''
    ? undefined
    : { kind: 'id', body: 'oasis', id, ...(version !== undefined && { version }) };
}

/** The targets to try, in order, for an address the catalog doesn't hold as it stands. */
export function urlGuesses({ url }: Extract<ReferenceTarget, { kind: 'url' }>): UrlGuess[] {
  const [host = '', ...path] = url.split('/');
  const last = path.at(-1) ?? '';
  const inW3c = (name: string, isSame: boolean): UrlGuess[] => [
    { isSame, target: { kind: 'id', body: 'w3c', id: w3cId(name) } },
    { isSame, target: { kind: 'series', body: 'w3c', series: name } },
  ];
  if (host === 'w3.org' && path[0] === 'tr' && path[1] !== undefined) {
    const [, second = '', third = ''] = path;
    const isDated = /^\d{4}$/.test(second);
    const name = isDated ? (DATED_TR.exec(third)?.[1] ?? third) : second;
    // Before 2000, an address without a date had a stage too: `/TR/REC-xml`.
    const short = name.replace(/^(?:rec|per|pr|cr|wd)-(?=.)/, '');
    const own = isDated ? inW3c(name, true) : inW3c(name, true).reverse();
    // A specification's id isn't always the short name in its address: `did-1.0` is at `/TR/did-core/`.
    const address: UrlGuess = { isSame: true, target: { kind: 'url', url: `w3.org/tr/${short}` } };
    if (short !== name) {
      return [...own, address, ...(isDated ? inW3c(short, true) : inW3c(short, true).reverse())];
    }
    return isDated ? [...own, address] : own;
  }
  // Pages about WCAG: `/WAI/WCAG22/Understanding/non-text-contrast`.
  if (host === 'w3.org' && path[0] === 'wai' && path[1]) return inW3c(path[1], false);
  if (/^(?:w3c\.github\.io|drafts\.(?:csswg|fxtf|css-houdini)\.org)$/.test(host) && path[0]) {
    return inW3c(path[0], false);
  }
  if (host.startsWith('docs.oasis-open')) {
    const target = oasisTarget(path.join('/'));
    return target ? [{ isSame: true, target }] : [];
  }
  const release = /^(?:draft\/(\d{4}-\d{2})|(draft-\d{2}))\//.exec(path.join('/'));
  if (host === 'json-schema.org' && release && last !== 'relative-json-pointer') {
    const part = /validation/.test(last)
      ? 'VALIDATION'
      : /hyper-?schema/.test(last)
        ? 'HYPERSCHEMA'
        : 'CORE';
    const id = `JSONSCHEMA-${part}-${release[1] ?? release[2]}`;
    return [
      {
        isSame: /json-(?:hyper-)?schema/.test(last),
        target: {
          kind: 'id',
          body: 'json-schema',
          id,
          // A corrected printing takes the place of one with a lower number.
          ...(/^draft-.+-\d\d$/.test(last) && { version: last }),
        },
      },
    ];
  }
  if (host === 'csrc.nist.gov') {
    const legacy = legacyCsrc(path);
    const base = legacy && matchIdentifier(legacy.base);
    return base?.kind === 'series'
      ? [{ isSame: false, target: { kind: 'series', body: 'nist', series: base.series } }]
      : [];
  }
  const spec = WHATWG_HOST.exec(host)?.[1];
  if (spec !== undefined) {
    return [{ isSame: false, target: { kind: 'id', body: 'whatwg', id: `whatwg-${spec}` } }];
  }
  return [];
}

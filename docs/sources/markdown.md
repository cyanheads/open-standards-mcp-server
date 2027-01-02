# Markdown sources

How the server lists, dates, fetches, and parses the Model Context Protocol, CloudEvents, OCI, and OpenTelemetry. Their specifications are Markdown files in GitHub repositories. The reader they share comes first, then each body.

Types are in `src/domain/model.ts` and `src/services/sources/source-adapter.ts`.

| List | Holds | Refresh | Requests: API, raw |
|:--|:--|:--|:--|
| `mcp` | protocol versions and proposals | 24 h | 1, 2 |
| `mcp-extensions` | extensions | 24 h | one per repository, one file and one more per extension that no table names |
| `cloudevents` | documents | 24 h | 2, and the README of `main` and of each release when one of them changed |
| `oci` | the three specifications | 24 h | 6, 0 |
| `opentelemetry` | core specification and OTLP | 24 h | 2 release checks, then a core ZIP and the OTLP Markdown file on change |
| `opentelemetry-semconv` | Semantic Conventions | 24 h | 1 release check, then a ZIP on change |

## Markdown reader

`src/services/sources/shared/markdown-reader.ts` turns one file's text into sections and blocks. It walks the tokens of `markdown-it` and never renders HTML. Two block rules are the server's own (`markdown/parser.ts`): one for components, one for footnotes. A file named `.mdx` has no indented code. MDX itself is never evaluated, since some `.mdx` files here aren't strict MDX.

Front matter is not read as YAML. Every value in these files is on one line, and only `title` counts.

### Components

A component is a tag at the start of a line whose name begins with a capital letter or is `div`, `details`, or `summary`. A line that starts with `:::` is one too. What stands between its tags is Markdown like any other, with or without blank lines around it.

| Written | Becomes |
|:--|:--|
| `<Note>`, `<Info>`, `<Tip>`, `<Check>` | `note` blocks |
| `<Warning>`, `<Danger>` | `note` blocks with `label: 'warning'` |
| `::: tip Note` … `:::` (Tasks) | `note`. `warning`, `danger`, and `caution` add the label |
| `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`; `[!WARNING]`, `[!CAUTION]` | the same two, without the marker line. Any other block quote is transparent |
| `<Badge>` at the start of a line | left out: in a proposal it repeats the table below it. In a cell its text is kept |
| `<div id="enable-section-numbers" />` | turns on numbers on modelcontextprotocol.io |
| any other component | a paragraph with its `title`, if it has one, then its children |

**A note can hold requirements, so `informative` stays unset on it.** `basic/patterns/mrtr` of MCP 2026-07-28 opens with a `<Note>` that says "Servers **MUST** send server-to-client requests…".

### Blocks

- **Footnotes.** `[^1]` stays where it is used, and each `[^1]: …` line is a paragraph. Without the rule for it, a footnote that is only a link would be read as a link's definition and lost (SEP-2567).
- **Definitions** come from a section headed exactly `Terminology`, `Definitions`, or `Glossary`. Either each subsection is a term (CloudEvents, OCI Runtime), or each list item that starts with a bold term and a colon is (OCI Distribution, MCP). For a single-file glossary the title itself supplies that context. A category such as `User Roles` can hold term headings one level deeper without being a term itself.
- **Struck text keeps its `~~`.** Without them withdrawn text reads as live.
- **A link gives its text, not its target.** Images and their alternative text are left out, except the label of a Shields badge (`img.shields.io/badge/…`), which holds the value of a status line or a stability cell.
- **Superscripts** follow [`web.md`](web.md) § From tags to blocks: `2<sup>53</sup>` is `2^53`. `<sup>[end-2](#endpoints)</sup>` in OCI is a reference mark, and plain text.
- **Anchors** written as `<a name="…">` go to the `ids` of the block, or of the section when they stand in a heading.
- **`Block.keywords` is never set.** `**MUST**` is styling, and the documents' convention is capitals. A few keywords are not bold.

### Sections and ids

Every heading is a section, under the nearest earlier heading of a lower number.

| File | Top of the file | `id` of a section |
|:--|:--|:--|
| Main file: a proposal, an extension, a CloudEvents document, `spec.md` of OCI | the title is no section. Text before the next heading is the section `front` | the slug: `terminology` |
| Any other file, and every MCP page | one section with the page's title, whose `id` is the page's | page id, `#`, slug: `server/tools#tool-names` |

- **A page id is its path** without the version folder and the extension. `basic/index` is `basic`, and the root page is `index`.
- **The slug is the anchor of the page a person opens**, computed by the rules of that site (`markdown/anchors.ts`). The MCP site curls quotes and percent-encodes before it makes the slug, so "What's Disallowed" is `what’s-disallowed`, and a second `Overview` is `overview-2`. GitHub adds `-1`. Both functions gave the live anchors for every heading compared (645 on the MCP site, 321 on GitHub).
- **Two ids that differ only in case** count as one here (`markdownIds()`), and the second gets a number. The HTML, PDF, and printed-text readers keep both (`uniqueIds()`).
- **An MCP page at another commit than the listed one** is opened on GitHub. Its sections keep their ids, and `anchor` and `url` take GitHub's slug.
- **The MCP site has no anchor for `h5` and `h6`.** Those sections link to their nearest parent that has one.
- **A page without any heading or title** is no page of a specification but some message, and fails.

**Numbers** have two sources:

1. The MCP site numbers the headings of a page with the switch above by its style sheet, so they are counted the same way: `server/tools#calling-tools` is 3.2. Numbers restart on every page, so `MCP 2026-07-28 § 3.2` without a page is several sections.
2. A file whose `h2` headings are numbered in order from 1, at least two of them, has printed numbers: the CloudEvents bindings and formats, Enterprise-Managed Authorization. The number is taken from the heading after the slug is made: `3131-http-header-names`, number `3.1.3.1`.

Anywhere else a leading number belongs to the heading: SEP-2260 "1. Add Warning Blocks to Feature Documentation".

**Roles** come from `section-roles.ts`, by the whole heading. Four headings that name such a part elsewhere are subjects here and stay `body`: `Acknowledgment` in the singular, a message of MCP, and `Contributors`, `Licensing`, and `Summary of changes` in its proposals.

**`informative`** follows [`web.md` § Informative](web.md#informative). A document whose first blocks begin "This non-normative document" is informative as a whole (the CloudEvents Primer).

### Limits

| Limit | Value | Past it |
|:--|:--|:--|
| One file | 2 MB | `too_large` |
| One component tag | 4,096 characters | the line is text |
| Nesting | 99 levels, below the 100 at which `markdown-it` drops text. The deepest real page has 11 | the read fails |

## Fetching from GitHub

- **Files one by one from `raw.githubusercontent.com`, not archives.** The MCP repository is 85 MB as an archive, for 0.4 MB of text.
- **A branch is resolved to its commit, and every file is read at that commit**, so that the pages of one read belong together and `version` says what was read. A tag is fixed, and text read at one is never revalidated.
- **`api.github.com` allows 60 requests an hour without `GITHUB_TOKEN`.** A 304 counts too. So lists made of several answers send no conditional requests, and compare a hash of the commit and the releases instead. A refresh of all five lists takes about 17 requests.
- **When the quota is used up**, no API request goes out until `x-ratelimit-reset`, and lists stay as they are. Reads go on, because they need only the raw host and a stored commit.
- **The raw host's `ETag` follows the file, not the commit.** A stored tag sent to the same path at a newer commit answers 304 when the file didn't change. A text made of several files has the commit as its stamp.
- **A commit's date is when it was made, not when it was merged.** The version on a date can be a few weeks ahead of what `main` had that day.

### Licences

| Source | Licence |
|:--|:--|
| MCP versions and proposals, `ext-apps` | Apache-2.0; contributions whose authors haven't agreed to the change stay under MIT |
| `ext-tasks`, `ext-skills`, `ext-events` | Apache-2.0 |
| `ext-auth` | MIT |
| CloudEvents, OCI, OpenTelemetry | Apache-2.0 |

No document has a copyright line.

## Model Context Protocol

### Catalog

| Read | Gives |
|:--|:--|
| `docs/docs.json` | versions and their pages, in the tab `Specification`. The tab `Documentation` lists the same version names |
| `docs/seps/index.mdx` | proposals: the table under "All SEPs" |
| `docs/extensions/overview.mdx` | the extension repositories, and the stage of each extension |
| the file tree of each extension repository | extensions: `specification/[{stage}/][{folder}/][{version}/]{name}.{md,mdx}` |

- **An entry** is a protocol version with its `schema.ts`, an extension at a version, or a proposal: `MCP-2025-11-25`, `MCP-TASKS-2026-07-28`, `SEP-2663`.
- **The current version** is the one with `default: true`. The label in the file also ends in ` (latest)`. The repository's tags aren't the list of versions (`2024-10-07`, `2024-11-05-final`).
- **`published` is the name of the version**, the date of its last incompatible change. The release can be later: 2024-11-05 was tagged on 2025-01-17.
- **Extension identifiers** such as `io.modelcontextprotocol/ui` for MCP Apps are written by hand in `mcp/extensions.ts`, since no file gives all of them in one form.
- **Of two files that differ only in the extension**, the `.mdx` is read. `skills.md` only includes `skills.mdx`.
- **Earlier page names** come from `redirects` in `docs.json`: `basic/lifecycle` is `basic/versioning` in 2026-07-28.
- **Page names** are unique by their last segment in every version, so `MCP tools` is `server/tools`.
- **`ext-server-card`** has no `specification/` folder and no entry. SEP-2127 holds the design.
- **Row check:** at least 6 versions, exactly one of them the default, and 46 proposals; at least 5 extension files from 3 repositories.

### Currency

| The publisher prints | `status` | `isCurrent` | `isDraft` |
|:--|:--|:--|:--|
| Version with `default: true` | `Current` | true | false |
| Any other dated version | `Final` | false, through `editionInForce` | false |
| Version `Draft`; an extension file under `draft/` | `Draft` | true | true |
| Extension stage | as printed: `Stable`, `Beta, to Core`, `Experimental` | true | false for `Stable` alone |
| An extension without a stage in a table or a folder | `Stage not stated` | unknown | unknown |
| Proposal `Draft`, `In-Review`, `Accepted` | as printed | true | true |
| Proposal `Final`, `Superseded`, `Rejected`, `Withdrawn`, `Dormant` | as printed | false | false |

- **`Current` and `Final` are the publisher's words for versions**, from the site's page on versioning. `docs.json` holds only the default mark.
- **A Final proposal is a record, not the rule.** Each opens by saying so and refers to the current specification. It names no document in its place, so `supersededBy` is empty, and `publisherNote` holds those sentences.
- **An extension's stage comes from the tables of `overview.mdx`**, which call themselves the reference for it. The folder decides only for a file that no table has. A README can call a revision stable while the extension is in Beta (`ext-tasks`).
- A proposal that isn't merged exists only as a pull request and is not listed.

### Fetch

- **`main` is the text.** The publisher corrects dated versions there, and the site shows them. So `ParsedDocument.version` is a commit.
- **One page takes two requests:** the page, and `index` for the keyword convention that covers all of them. A whole version is 19 to 31 files.
- **`versionAt()`** asks for the last commit to the version's folder up to that day. For today it is the text the list has, and nothing is asked. `versions()` gives the last 100 commits.
- **Another commit has its own pages.** The navigation lists versions only since the second half of 2025, so for an older commit they are the files of the version's folder.
- **The site's own Markdown copies** (`modelcontextprotocol.io/….md`) hold text that isn't in the specification, and are not used.

### `schema.ts`

`shared/typescript-types.ts` reads the types in one pass that knows comments, strings, and brackets, without the TypeScript compiler. Every `export` is a section, `schema#` and the name in lowercase, under its `@category`.

- **Members' comments are blocks of their own**, because they hold requirements and `code` is never searched for keywords: under `isError` of `CallToolResult`, errors "SHOULD be reported inside the result object".
- **Internal types and constants without a comment** aren't on the publisher's schema page, so their sections have no `anchor`.
- **2024-11-05 and 2025-03-26 have no schema page.** Their types link to the file on GitHub.
- **A plain comment right above an `export` describes it.** One followed by a blank line heads a group and is left out.
- **Some type names are also headings of a page** (`Tool`, `Resource`, `Prompt`), and a lookup gives both.

### Changes, keywords, and definitions

- **`statedChanges()`** reads the page `changelog` of every version after the older one, up to the newer one. Extensions and proposals have none.
- **The convention** is on `index`, in capitals only. Extensions and proposals declare none.
- **Definitions:** `basic/versioning#terminology` since 2026-07-28, and `basic/utilities/tasks#definitions` in 2025-11-25.
- **`deprecated`**, since 2026-07-28, is a table of features with their migration path and earliest removal.

## CloudEvents

### Catalog

**The README of the repository is the list.** Its tables have a name, a "Latest Release" column, and a "Working Draft" column. Each document has its own conformance section and is released, or not, by itself, so each row is a document. The README of each release's tag gives the documents and paths of that release.

| The row has | Entry |
|:--|:--|
| a release | `CLOUDEVENTS-{PART}-1.0.2`, read at the tag |
| a draft, `[WIP](cloudevents/…)` | `CLOUDEVENTS-{PART}-draft`, read at the commit of `main` |
| `Not versioned` | `CLOUDEVENTS-{PART}`, read at the commit of `main` |

- `{PART}` is the file name in capitals without `-protocol-binding` or `-format`. The core has none: `CLOUDEVENTS-1.0.2`.
- **Tags.** `ce@v1.0.2` is the commit of `v1.0.2`, and the SQL dialect has its own, `cesql@v1.0.0`. `ce@stable` and `cesql@stable` move. `v1.0-rc1`, `v0.3`, and `v0.2` aren't marked as pre-releases, and the tag pattern leaves them out.
- **A file at a tag isn't necessarily released.** WebSockets says "Version 1.0.2" in its title and has `-` under "Latest Release".
- **Paths moved.** 1.0 and 1.0.1 keep their files at the root.
- **The extensions are one entry**: the README of their folder, then the files it lists. So are the adapters.
- **Indexed:** the newest release of each document, the extensions, and the SDK requirements.
- **Row check:** at least 18 documents, a release of the core, and 3 `ce@` releases.

### Currency

| The README prints | `status` | `isCurrent` | `isDraft` |
|:--|:--|:--|:--|
| "Latest Release" | `Latest Release` | true | false |
| nothing: an earlier release | `Release` | false, through `editionInForce` | false |
| "Working Draft" | `Working Draft` | true | true |
| "Not versioned" | `Not versioned` | true | false |

A document that `main` no longer lists keeps the releases it has, without `editionInForce`.

### Parse

- **`statedChanges()`** reads `RELEASE_NOTES.md` on `main`, because the releases have it in another folder or not at all. One file covers every document but the SQL dialect, which has its own.
- **Convention:** each document declares it for itself, in capitals. The extensions' README speaks of "RFC 2199 keywords", the publisher's slip, and each of their pages declares it again. The primer, the SDK requirements, and the adapters declare none.
- **Four spaces before `*` make a code block**, backticks included, as on GitHub (HTTP binding `3131-http-header-names`).
- **The Protobuf format's numbers don't run in order** ("2.1 Type System" stands at the level of "2. Attributes"), so they stay in its headings.
- `cloudevents/translated/` holds older text in Chinese and is in no table.

## OCI

### Catalog

A specification at a release is one entry with all its files: `OCI-IMAGE-1.1.1`, `OCI-DISTRIBUTION-1.1.1`, `OCI-RUNTIME-1.3.0`, and a draft of each from `main`. Only the highest version is indexed. The group `OCI` holds the three.

- **A release is a tag that is exactly `v{x}.{y}.{z}`** and no pre-release. Candidates aren't always marked (Distribution `v1.0.0-rc3`), and one can be tagged twice (Image `v1.1.0-rc6` and `v1.1.0-rc.6`).
- **Versions are compared by number.** A patch of an older version can be the later one by date.
- **Pages** come from `spec.md`: the files linked under "Table of Contents", then the others it links in its own folder. The Makefile's list leaves out platforms of Runtime that the table of contents has. Distribution also has `extensions/README.md` and `extensions/_oci.md`, which nothing links and older releases lack.
- **`image-spec` alone** is read by a pattern in `src/domain/reference/`, because as an alias its key would be `image`.
- **Row check:** at least 5 releases of Image, 4 of Distribution, and 7 of Runtime. Releases are never taken back.

### Currency

A release is `Release`, GitHub's word, since the specifications name no status. The highest version is current, and the others name it in `editionInForce`. `Draft` for `main` is the server's word for unreleased work.

### Parse

- **`spec.md` is the main file**, with bare slugs as ids: `pulling-manifests`. Other pages carry theirs: `manifest#image-manifest-property-descriptions`. A read of one page also reads `spec.md`, which has the keyword convention.
- **Runtime's headings carry a second name**: `## <a name="configRoot" />Root`. The slug is the `anchor`, and the name goes in `ids`.
- **A property's name and its requirement can be two blocks**: a list item "mediaType string", then a paragraph of the same `depth`, "This REQUIRED property contains…" (Image `descriptor#properties`). Runtime has the keyword on the property's own line.
- **A table can have the requirement in one column and its subject in another** (Runtime `config#linux-mount-options`).
- **`statedChanges()`** gives the notes of the releases between the two. Those of Image and Distribution mostly link the vote. E-mail addresses in the notes are left out.

## OpenTelemetry

### Catalog

Specification documents come from `open-telemetry/opentelemetry-specification` (`specification/**/*.md`), and OTLP from `open-telemetry/opentelemetry-proto` (`docs/specification.md`), each listed at its repository's latest numeric release tag (`v{x}.{y}.{z}`, or early `{x}.{y}` tags such as `0.3`, excluding pre-releases and non-numeric candidates). Every listed entry is indexed.

- **Discovery.** The core and OTLP list checks both repositories’ latest releases. Semantic Conventions has an independent list from `open-telemetry/semantic-conventions`. The tags and publication dates determine whether to read the content again. A single tagged archive per Markdown tree from `codeload.github.com` avoids one request per document. Only `api.github.com` receives credentials.
- **Dynamic filtering.** Files whose leading HTML comments hold Hugo front matter declaring `redirect:` (`isRedirectStub()`, such as `specification/protocol/otlp.md` and `specification/common/attribute-naming.md`) are skipped so redirect stubs never collide with live entries such as `OTLP`. Directory-index `README.md` shells that parse to zero blocks across all sections (such as `specification/baggage/README.md`) are skipped too.
- **Semantic Conventions.** Use `docs/` and the `SEMCONV` prefix. Skip `registry/`, `non-normative/`, `how-to-write-conventions/`, redirects and pages that only announce a move. `docs/http/http-spans.md` becomes `SEMCONV-HTTP-HTTP-SPANS`. Read the attribute table for both the requirement level and the stability badge. The core page `OTEL-SEMANTIC-CONVENTIONS` has a different release history.
- **Ids, titles, and groups.** `specEntryId()` strips `specification/`, `.md`, and a trailing `README`, uppercases, and replaces `/` and `_` with `-`: `specification/README.md` is `OTEL`, `specification/common/README.md` is `OTEL-COMMON`, and `specification/trace/sdk_exporters/stdout.md` is `OTEL-TRACE-SDK-EXPORTERS-STDOUT`. OTLP is `OTLP` (alias `OTLP Specification`). Nested files take their top-level folder under `specification/` as `group` (`trace`, `metrics`). Duplicate titles across folders (such as `Supplementary Guidelines`) are prefixed with their capitalised folder name, titles without `OpenTelemetry` get `OpenTelemetry `, and each document gets a path-word alias (such as `OpenTelemetry trace sdk`) when distinct from its id and title.
- **Row check:** `specification/README.md` must exist, OTLP must have text, at least 10 substantive specification documents must remain, every file must have a heading, and no two files may share an id.

### Currency

`statusIn()` reads only the front section (`role === 'front'`), leaving section-level `**Status**:` lines in their sections. It unwraps undefined Markdown reference links (`[Stable][]`) and stops before `,`, `.`, or `except`. Documents with no front-section `Status:` line or an empty one (`OTEL`, and `OTLP`, which lists status per signal) get `Not stated`. Any unrecognised explicit status word is preserved verbatim so `isCurrent` stays unknown.

An older file supplies its own status on read. Until that happens its status is `Unknown`, with no draft flag. A file that was read and states no overall status is `Not stated`. Release lists cover the repository. A metadata lookup can show `live` for a path that the release lacks. A request for the text then reports `link_only` and names the missing path’s version.

| Front-section `Status:` | `status` | `isCurrent` | `isDraft` |
|:--|:--|:--|:--|
| `Stable`, `Mixed`, `Release Candidate` | as printed | true | false |
| `Development`, `Alpha` | as printed | true | true |
| `Deprecated` | `Deprecated` | false | false |
| absent or empty (including `OTLP`) | `Not stated` | true | false |

### Fetch and parse

- **Release tags are immutable.** Reading the listed release with a stored `have` stamp returns `unchanged` without requests. Older release tags are read on demand (`v{version}`, falling back to bare `{version}` for early `{x}.{y}` tags such as `0.3`). A 404 on a non-listed release tag returns `no_such_version` (for documents added in later releases); a 404 on the listed tag returns `broken_link`, and files over 2 MB return `too_large`.
- **Release history.** Version lookups and release notes reuse validated pages for five minutes per repository. A refresh checks the latest release independently. A changed head invalidates earlier pages. Version listings continue to the last page, while comparisons can stop at the older tag. A date lookup selects by publication date.
- **`statedChanges()`** returns GitHub release notes for every release after `older.version` up to `newer.version`, oldest first, with `more` pointing to the repository's releases page.
- **Convention.** `specification/README.md` (`OTEL`) declares BCP 14 in all capitals (`caseRule: 'upper'`). When another document declares no convention of its own, `read()` loads `specification/README.md` at the same ref — or `main` for OTLP and Semantic Conventions — so every specification document, OTLP and Semantic Conventions file inherits the uppercase-only convention.
- **Licence.** All three repositories carry Apache-2.0 (`src/domain/bodies.ts`).

## Counts to check against

After a change to the reader, parse a few of these and compare. *Files* counts `schema.ts`. The publisher corrects MCP versions in place, so counts and test excerpts hold for a commit or a tag:

| Repository | Read at |
|:--|:--|
| `modelcontextprotocol/modelcontextprotocol` | `fb2bcf7ed6be7c262d60b4323690b08d08b8c1ad` |
| `ext-tasks`, `ext-apps`, `ext-auth`, `ext-skills`, `ext-events` | `09781e8`, `28501ce`, `7b5b697`, `1556add`, `537c03d` |
| `cloudevents/spec` | tags `ce@v1.0.2` and `cesql@v1.0.0`; the extensions and drafts at `71ff3fe` |
| `opencontainers/{image,distribution,runtime}-spec` | tags `v1.1.1`, `v1.1.1`, `v1.3.0` |

| Document | Files | Sections | Blocks | paragraph | list_item | definition | note | code | table | Types |
|:--|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| MCP 2024-11-05 | 19 | 260 | 968 | 348 | 349 | 91 | 4 | 171 | 5 | 86 |
| MCP 2025-03-26 | 20 | 311 | 1,183 | 406 | 472 | 107 | 6 | 186 | 6 | 90 |
| MCP 2025-06-18 | 21 | 363 | 1,344 | 476 | 510 | 127 | 14 | 212 | 5 | 98 |
| MCP 2025-11-25 | 22 | 531 | 2,183 | 763 | 842 | 214 | 32 | 322 | 10 | 153 |
| MCP 2026-07-28 | 31 | 568 | 2,396 | 957 | 832 | 190 | 69 | 327 | 21 | 165 |
| MCP Tasks 2026-07-28 | 2 | 54 | 218 | 97 | 37 | 20 | 5 | 59 | 0 | 20 |
| MCP Apps 2026-01-26 | 1 | 70 | 334 | 132 | 156 | 0 | 0 | 45 | 1 | — |
| CloudEvents 1.0.2 | 1 | 38 | 160 | 52 | 95 | 12 | 0 | 1 | 0 | — |
| HTTP Binding 1.0.2 | 1 | 30 | 107 | 63 | 35 | 0 | 0 | 9 | 0 | — |
| Protobuf Format 1.0.2 | 1 | 19 | 47 | 21 | 18 | 0 | 0 | 7 | 1 | — |
| Primer 1.0.2 | 1 | 41 | 171 | 113 | 51 | 0 | 0 | 7 | 0 | — |
| CloudEvents SQL 1.0.0 | 1 | 31 | 175 | 76 | 72 | 0 | 0 | 17 | 10 | — |
| CloudEvents extensions | 15 | 123 | 392 | 149 | 227 | 0 | 0 | 16 | 0 | — |
| OCI Image 1.1.1 | 12 | 97 | 641 | 271 | 305 | 5 | 0 | 52 | 8 | — |
| OCI Distribution 1.1.1 | 4 | 70 | 307 | 192 | 58 | 16 | 0 | 34 | 7 | — |
| OCI Runtime 1.3.0 | 15 | 221 | 844 | 279 | 471 | 9 | 0 | 78 | 7 | — |

## Decisions

- **`markdown-it`, not a scanner of the server's own.** Emphasis beside punctuation, nested lists, and lines that continue a paragraph decide which characters are text, and a maintained CommonMark parser settles them. `mdast-util-from-markdown` with its table and JSX extensions installs 61 packages instead of 7, and takes only strict MDX.
- **Read at a commit, not at `main`.** The pages of one answer belong together, and that text can be opened again.
- **An MCP version is one entry with its types.** They share a convention and a changelog. An extension has its own version and stage, so it is its own entry.
- **Each CloudEvents document is an entry, and an OCI specification is one.** CloudEvents documents declare their own conformance and are released one by one. OCI's files share one convention and one table of contents.
- **Each OpenTelemetry specification file is an entry at the latest release tag, with older release tags loaded on demand.** Each document carries its own maturity status (`Stable`, `Mixed`, `Development`, `Deprecated`), and loading older tags on demand keeps the catalog compact while preserving versioned reads and comparisons.
- **The publishers' own lists decide what exists**: `docs.json`, the proposal index, the extension overview, the README, the table of contents. The folders also hold stubs, translations, and unreleased files.
- **Types from `schema.ts`, not from the schema page.** The page is 735 KB of generated HTML for 99 KB of source, and leaves out the internal types and the error codes.
- **Anchors are computed.** Reading them from the rendered page would double the requests, and the two rules are short enough to test.
- **A Final proposal is not current.** The publisher says so in its first paragraph: where the two differ, the specification governs.

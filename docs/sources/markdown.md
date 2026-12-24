# Markdown sources

How the server lists, dates, fetches, and parses the Model Context Protocol, CloudEvents, and OCI. Their specifications are Markdown files in GitHub repositories. The reader they share comes first, then each body on its own.

Types are the ones in [`../design.md`](../design.md) § Shared Model and § Source adapter. Facts and counts were taken on 2026-12-23, at these commits and tags:

| Source | Read at |
|:--|:--|
| `modelcontextprotocol/modelcontextprotocol` | `fb2bcf7ed6be7c262d60b4323690b08d08b8c1ad` |
| `ext-tasks`, `ext-apps`, `ext-auth` | `09781e8`, `28501ce`, `7b5b697` |
| `ext-skills`, `ext-events` | `1556add`, `537c03d` |
| `cloudevents/spec` | tag `ce@v1.0.2`; `main` at `71ff3fe`; tag `cesql@v1.0.0` |
| `opencontainers/{image,distribution,runtime}-spec` | tags `v1.1.1`, `v1.1.1`, `v1.3.0` |

| List | Bodies | Refresh | Requests: API, raw |
|:--|:--|:--|:--|
| `mcp` | mcp: versions and proposals | 24 h | 1, 2 |
| `mcp-extensions` | mcp | 24 h | 6, 3 |
| `cloudevents` | cloudevents | 24 h | 2, 1 |
| `oci` | oci | 24 h | 6, 0 |

## Markdown reader

`src/services/sources/shared/markdown-reader.ts`: one file's text in, sections and blocks out.

### Library

**`markdown-it` 15 (`^15.2.1`), with one block rule of the server's own for components.** The reader walks its tokens. It never renders HTML.

| | `markdown-it` 15.2 | `mdast-util-from-markdown` with table and JSX extensions | Own line scanner |
|:--|:--|:--|:--|
| Packages installed | 7 | 61 | 0 |
| CPU in proportion to page size, on 48 synthetic patterns | 48 | 35 | by construction |
| MDX | components as below; nothing evaluated | strict MDX, which not every `.mdx` file here is | as the first |
| Emphasis, nested lists, reference links, tables | CommonMark and GitHub tables | the same | all to be written |

- The packages are `markdown-it`, `argparse` (for its command line), `entities`, `linkify-it`, `mdurl`, `punycode.js`, and `uc.micro`: 3.1 MB unpacked, two thirds of it `markdown-it` with its source maps and browser builds.
- All pages of all bodies, 3.4 million characters, take under 0.5 s of CPU on Node. The 30 pages of MCP 2026-07-28 take 19 ms on Node and 16 ms on Bun; the largest page, the MCP Apps draft (121 KB), 9 and 5 ms.
- Node 26 and Bun 1.4 give the same sections and blocks for every document in § Counts to check against.
- **On 293 of 297 files the characters kept, whitespace aside, are the ones a second parser finds.** The other four differ by the `^` in `2^53`. What both sides leave out is in § Left out of the text.

```ts
import MarkdownIt from 'markdown-it';

function parser(mdx: boolean): MarkdownIt {
  const md = new MarkdownIt({ html: true });         // linkify and typographer stay off
  md.block.ruler.before('html_block', 'component', componentRule, {
    alt: ['paragraph', 'reference', 'blockquote', 'list', 'table'],
  });
  md.block.ruler.before('reference', 'footnote', footnoteRule, { alt: ['paragraph', 'reference'] });
  if (mdx) md.disable('code');                       // MDX has no indented code
  return md;
}
```

Build both parsers once, at module load. `mdx` is true for a file named `.mdx`.

### Before the parser

1. Decode as strict UTF-8. Drop a leading U+FEFF. Replace CR LF and CR with LF.
2. **Front matter**: when the first line is `---`, everything to the next line `---`. Read `key: value` lines; a value that starts with `"` is a JSON string. Every value in these files is on one line, so there is no YAML parser. `title` is used and the rest is left out.

### Components

A component is a tag at the start of a line, after indentation, whose name starts with a capital letter or is `div`, `details`, or `summary`. A line that starts with `:::` is one too.

**The block rule emits each tag as a token of its own, `component_open` or `component_close`, and leaves the lines between to the parser.** The inside of a component is Markdown like any other, with or without blank lines around it.

- A tag may run over several lines (`<Card` on the MCP `index` page). It ends at the first `>` outside quotes and braces. A `<` before that means it isn't a tag, and the line is text.
- `name="…"`, `name='…'`, and `name={…}` are read as strings. The first of two attributes with one name wins.
- Text on the tag's own line is a paragraph: `<Info>**Protocol Revision**: 2026-07-28</Info>`.
- The rule ends an open paragraph, so `</Note>` right after a line of text closes the note.

| Written | Becomes |
|:--|:--|
| `<Note>`, `<Info>`, `<Tip>`, `<Check>` | `note` blocks |
| `<Warning>`, `<Danger>` | `note` blocks with `label: 'warning'` |
| `::: tip Note` … `:::` (Tasks) | `note`; `warning`, `danger`, and `caution` add `label: 'warning'`. A word after the kind that only names the box is left out |
| `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`; `[!WARNING]`, `[!CAUTION]` | the same two, without the marker line. Any other block quote is transparent |
| `<Card title="…">`, `<CardGroup>` | a paragraph with the title, then the children |
| `<details>`, `<summary>` | transparent: the summary is a paragraph and the content follows. The site shows the content on a click |
| `<div>` | transparent. `<div id="enable-section-numbers" />` turns on numbers (§ Sections and ids) |
| `<Badge>` at the start of a line | left out: in a proposal it repeats the status and type of the table below it. In a table cell its text is kept |
| any other component | a paragraph with its `title`, if it has one, then its children. `<Tabs>` and `<Tab>` take this path; no page read uses them |
| `import`, `export`, `{expression}` | kept as written. No page read has one. Nothing is ever evaluated |

**A note can hold requirements, so `informative` stays unset on it.** 40 of the 686 keywords in the pages of MCP 2026-07-28 are inside a component: `basic/patterns/mrtr` opens with a `<Note>` that says "Servers **MUST** send server-to-client requests…".

Lists, code, and tables inside a note keep their kind. Blocks inside a warning, code apart, take `label: 'warning'`.

### From tokens to blocks

| Token | Block |
|:--|:--|
| `inline` in a paragraph | `paragraph`, or `note` inside a note |
| first text of a list item | `list_item`, with `depth` and, in an ordered list, `marker` |
| later paragraphs of the item | `paragraph` with the item's `depth` |
| `fence`, `code_block` | `code`: `content` without its last newline, otherwise exact, tabs included |
| `table_open` … `table_close` | `table`: cells by tab, rows by newline, `headerRows: 1`. `<br>` and `<li>` in a cell are spaces. A header row with only empty cells is dropped, and `headerRows` is 0 |
| `html_block` | its text without comments and tags, as a paragraph. Nothing when no text is left |
| `hr` | nothing |

- **`marker`** is `${start + index}` and the delimiter: `3.`. Bullets have none.
- **Diagrams are `code`**: 141 Mermaid blocks in the MCP versions, as source.
- **Footnotes**: `[^1]` stays where it is used, and each `[^1]: …` line is a paragraph of its own, `[^1]:` included. A block rule makes it one: without it, a footnote that is only a link is read as a link's definition and lost (SEP-2567).
- **`definition`** blocks come from terminology sections: a heading that is exactly `Terminology`, `Definitions`, or `Glossary`. Terms take one of two shapes:
  - a subsection per term (CloudEvents § Terminology, OCI Runtime `glossary`): its first block, unless that is code or a table, is the `definition`, and `terms` is the heading. The text does not repeat the heading;
  - a list whose items start with a bold term and a colon (OCI Distribution § Definitions, MCP `basic/versioning#terminology`): each item is a `definition` with that term in `terms`. The text stays whole.

### Inline text

The visible text of the children, in order. Collect the parts in an array and join them once.

- `text`, `text_special`, and `code_inline` give their content. Emphasis, bold, and backticks are dropped. Escapes and entities arrive decoded: `\<date\>` is `<date>`.
- A soft break is a space. `<br>` and a hard break are a newline, or a space in a cell. Runs of whitespace become one space.
- **A link gives its text, not its target.** An address written out is its own text.
- **`~~struck~~` keeps its tildes.** They are the only Markdown marks kept: without them withdrawn text reads as live.
- **Superscripts** follow [`web.md`](web.md) § From tags to blocks: `2<sup>53</sup>` is `2^53`. `<sup>[end-2](#endpoints)</sup>` in OCI is plain text.
- `<a name="…">` and any `id` go to `ids` of the block, or of the section when the tag is in a heading. An anchor on a line of its own goes to the next block.
- A tag whose name is neither an HTML element nor capitalised is text.

### Sections and ids

- **Every heading is a section.** Its parent is the nearest earlier heading of a lower number in the same file, and `level` is the parent's plus one. MCP 2025-03-26 `basic/authorization#best-practices` goes from `h2` to `h4`; the `h4` sections are level 3.
- **A document has one main file or none.**

| File | Top of the file | `id` of a section |
|:--|:--|:--|
| Main file: a proposal, an extension, a CloudEvents document, `spec.md` of OCI | the title is not a section. Text before the next heading goes to a section `front`, role `front`, with the title as its heading | the slug: `terminology` |
| Any other file, and every MCP page | one level-1 section with the page's title, whose `id` is the page's | page id, `#`, slug: `server/tools#tool-names` |

- The title is the front matter's `title`, else the `h1` when it is the first heading. An `h1` equal to the title is the title. Any other `h1` is a section.
- A further page without a title is headed by its id (OCI Distribution `content-negotiation`). One without any heading either is no page of a specification but some message, and fails as `source_unavailable`.
- **A page id is its path** without the version folder and extension. `basic/index` is `basic`, the root page is `index`, `extensions/README` is `extensions`.
- **The slug is the anchor of the page a person opens.** Both functions take the heading's visible text. An MCP page or proposal at another commit than the listed one is opened on GitHub: its sections keep their ids, and `anchor` and `url` take GitHub's slug (127 of 2,586 headings differ).

```ts
/** modelcontextprotocol.io, h1 to h4. Later uses of a slug in a page add -2, -3. */
function siteSlug(text: string): string {
  const typographic = curlQuotes(text);  // ' → ’   "…" → “…”   ... → …   -- → —
  const encoded = encodeURIComponent(typographic.toLowerCase().trim().replace(/\s+/g, '-'));
  const dashed = encoded.replace(/[^A-Za-z0-9%_]+/g, '-').replace(/^-|-$/g, '');
  return decodeURIComponent(dashed)
    .replace(/[?,;:!'"()[\]{}]/g, '')
    .replace(/\p{Emoji_Presentation}|\p{Extended_Pictographic}|[\u200D\uFE0E\uFE0F]/gu, '');
}

/** github.com, every level. Later uses add -1, -2, and skip a slug already taken. */
function githubSlug(text: string): string {
  return text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replace(/ /g, '-');
}
```

| Heading | Anchor on the MCP site |
|:--|:--|
| `https://` (`server/resources`) | `https//` |
| `` `$ref` Resolution `` (`basic`) | `$ref-resolution` |
| `Default dialect (2020-12):` (`basic`) | `default-dialect-2020-12-` |
| `Local clients as Public OAuth 2.1 Clients` (2025-03-26 `basic/authorization`) | `local-clients-as-public-oauth-2-1-clients` |
| `Security and Trust & Safety` (2024-11-05 `index`) | `security-and-trust-&-safety` |
| `What's Disallowed` (SEP-2260) | `what’s-disallowed` |
| the second `Overview` (2025-03-26 `basic/authorization`) | `overview-2` |

The computed anchors equal the live ones for all 477 headings of 22 MCP pages, the 168 of one schema page, and all 321 headings of nine files as GitHub renders them.

- **`h5` and `h6` have no anchor on the MCP site.** The section takes its id from `githubSlug`, has no `anchor`, and its `url` is the nearest parent's: `basic#resulttype`.
- An id that still repeats takes `~2`. None does in the files read.
- **`number`** has two sources:
  1. **A page of modelcontextprotocol.io with `<div id="enable-section-numbers" />`** shows numbers that its style sheet counts. Count the same way, `h2` to `h6`: a heading resets the counters below it, and a skipped level counts 0. `server/tools#calling-tools` is 3.2. 96 of the 101 pages since 2025-06-18 have the switch, schema pages aside.
  2. **A file with at least two numbered `h2` headings, in order from 1**, has printed numbers, whatever other `h2` it has: the CloudEvents bindings and formats, Enterprise-Managed Authorization. The heading loses the number after the slug is made: `3131-http-header-names`, number `3.1.3.1`.
- Anywhere else a leading number is part of the heading: SEP-2260 "1. Add Warning Blocks to Feature Documentation".
- **Numbers restart on every page.** `MCP 2026-07-28 § 3.2` with no page is several sections.

### Roles

By the whole heading, without its number or a final `.` or `:`, in any case. Subsections take the parent's role.

| Role | Heading |
|:--|:--|
| `front` | text before the first section of a main file |
| `toc` | `Table of Contents`, `Contents` |
| `references` | `References`, also after `Normative`, `Informative`, or `Other` |
| `acknowledgements` | `Acknowledg(e)ments`, plural only. `Contributors`, `Licensing`, and `Summary of changes` are subjects in MCP's proposals, and stay `body` |
| `changes` | `Changes`, `Changelog`, `Change Log`, `Revision History`; the whole MCP page `changelog` |
| `body` | everything else |

`informative` is true for a section, and its subsections, when one of its first three blocks says so, in the words of [`web.md` § Informative](web.md#informative): MCP `server/tools#stateful-tools`. It is true for the whole document when one of the first three blocks begins "This non-normative document": the CloudEvents Primer.

### Left out of the text

| Left out | Example |
|:--|:--|
| Front matter, its `title` aside | `weight: 30` |
| HTML comments | `<!-- no verify-specs -->` in CloudEvents |
| Images, alternative text included | `spec.md` of OCI Image |
| Link and image targets, reference definitions | `[rfc2119]: https://…` |
| Component names, and attributes other than `title` | `icon="sitemap"`, `href` |
| `<Badge>` at the start of a line | proposals |
| Alert markers and the box name after `:::` | `[!NOTE]`, `Note` in `::: tip Note` |
| The info string of a code block | `json,title=Manifest&mediatype=…` in OCI Image |

### Limits

| Limit | Value | Past it |
|:--|:--|:--|
| One file | 2 MB | `unreadable`, `too_large` |
| One component tag | 4,096 characters | the line is text |
| Nesting | 100 levels, `markdown-it`'s own `maxNesting`; the deepest real page has 11 | a page that reaches level 99 is `source_unavailable` |
| One `{@link …}` in `schema.ts` | 512 characters | kept as written |
| The words of a declaration in `schema.ts`, up to its name | 400 characters | the declaration gets no section |

Comments and tags in HTML blocks are removed in one forward scan.

### How two shared fields are filled

| Field | Used for |
|:--|:--|
| `CatalogEntry.pages` | the files of a document in order, and the names a page had before. A read needs the list before it can fetch, and the last segment of an address resolves against it |
| `Block.language` | the first word of a code block's info string: `json`, `typescript`, `mermaid` |

Without `pages`, a read of an MCP version starts with one more request, for `docs.json`.

## Fetching from GitHub

| Host | Used for | Limit |
|:--|:--|:--|
| `raw.githubusercontent.com` | every file: lists, pages, `schema.ts` | none published. The default pace |
| `api.github.com` | the commit of a branch, the files of an extension repository, releases | 60 requests an hour without `GITHUB_TOKEN`. A refresh of all four lists takes 15 |
| `codeload.github.com` | nothing | |
| `github.com` | links in answers. Its `robots.txt` disallows `/tree/`, `/raw/`, `/archive/`, `/commits/`, and `.atom`, and points programs to the API | |

`raw.githubusercontent.com`, `api.github.com`, and `codeload.github.com` have no `robots.txt`.

- **Files one by one, not archives.** The MCP repository is 85 MB as an archive, and a version is 19 to 31 files, 0.4 MB for 2026-07-28. CloudEvents is 28 MB for 28 files. No response here comes near the 32 MB default.
- **Resolve a branch to its commit, then read every file at that commit**: `https://raw.githubusercontent.com/{owner}/{repo}/{commit}/{path}`. The pages of one read then belong together, and `version` says what was read.
  - `GET /repos/{owner}/{repo}/commits/main` with `Accept: application/vnd.github.sha` returns the 40 characters and nothing else.
  - `GET /repos/{owner}/{repo}/git/trees/main?recursive=1` returns the commit in `sha`, and every path. `truncated: true` is a failed read.
- **The raw host's `ETag` follows the file, not the commit.** A stored tag, sent to the same path at a newer commit, answers 304 when the file didn't change.
- **A 304 from the API counts against the limit** without a token.
- **403 or 429 with `x-ratelimit-remaining: 0`**: no API request until `x-ratelimit-reset`, in Unix seconds. Lists stay as they are. Reads go on, because they need only the raw host and a stored commit. A list that has never been read fails as `source_unavailable`.
- **404 from the raw host** (body `404: Not Found`): no such file at that commit or tag. For a page in the stored list, the link is broken. For a tag, there is no such release.
- **A tag is fixed.** Text read at one is not revalidated.

A commit's date is when it was committed. One that was made on a branch and merged later is in GitHub's list for a day on which it wasn't on `main` yet, so the version on a date can be a few weeks ahead.

### Attribution

| Source | Licence | Address |
|:--|:--|:--|
| MCP versions, proposals, `ext-apps` | Apache-2.0; contributions whose authors haven't agreed to the change stay under MIT | `https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/LICENSE` |
| `ext-tasks`, `ext-skills`, `ext-events` | Apache-2.0 | `https://github.com/modelcontextprotocol/{repo}/blob/main/LICENSE` |
| `ext-auth` | MIT | `https://github.com/modelcontextprotocol/ext-auth/blob/main/LICENSE` |
| CloudEvents, OCI | Apache-2.0 | `https://www.apache.org/licenses/LICENSE-2.0.html` |

No document has a copyright line. `ext-auth`'s licence file has "Copyright (c) 2025 Model Context Protocol". `authors` is absent.

## Model Context Protocol

### Catalog

**List `mcp`.** One API request for the commit of `main`. When it is the stored one, the list is unchanged. Otherwise two files at that commit:

| File | Gives |
|:--|:--|
| `docs/docs.json` | versions and pages: in `navigation.tabs`, the one whose `tab` is `Specification`, its `versions` |
| `docs/seps/index.mdx` | proposals: the table under "All SEPs", with number, title, status, type, and creation date |

**List `mcp-extensions`.** `docs/extensions/overview.mdx` at `main` names the repositories (`<Card title="modelcontextprotocol/ext-…">`), each followed by a table of its extensions with their stage. Then one tree request for each repository, six today, and the file of each extension that no table names, for its title: two. The list takes no stamp, since a repository can change while the overview doesn't.

**One entry is:**

- **A protocol version**: its pages and its `schema.ts` together. `version` in `docs.json` reads `Version 2026-07-28 (latest)`, `Version 2025-11-25`, or `Draft`. The pages are the strings in `pages`, depth first, in order, without `specification/{version}/`. `schema/{version}/schema.ts` takes the place of the `schema` page, and comes last in the two versions that have no such page.
- **An extension at a version.** Files that match `specification/[{stage}/][{folder}/][{version}/]{name}.{md,mdx}`, where a stage is `stable`, `beta`, or `experimental` and a version is a date or `draft`. Of two files that differ only in the extension, take `.mdx`. When the repository has `schema/{version or stage}/schema.ts`, that is the entry's second file.
- **A proposal**: `docs/seps/{number}-….mdx`, with the path from the link in the table.

| | Version | Extension | Proposal |
|:--|:--|:--|:--|
| `id` | `MCP-2025-11-25`, `MCP-draft` | `MCP-{NAME}-{version}`: `MCP-TASKS-2026-07-28`, `MCP-OAUTH-CLIENT-CREDENTIALS-draft`. `MCP-SKILLS` when the file has no version | `SEP-2663` |
| `series` | `MCP` | the id without its version | none |
| `seriesDefault` | the one with `default: true` | the newest date, else the file without a version | — |
| `title` | `Model Context Protocol 2025-11-25` | the name in the stage table, else the file's title | `SEP-2663: Tasks Extension` |
| `published` | the version, which is a date | the version | `Created` |
| `aliases` | `MCP 2025-11-25`, `MCP spec 2025-11-25`, `Model Context Protocol 2025-11-25` | `MCP Tasks 2026-07-28`, `Tasks extension`, `MCP Tasks extension`, `io.modelcontextprotocol/tasks` | `SEP 2663`, `SEP2663`, `MCP SEP-2663` |
| `group` | none | the repository: `ext-auth` | the type: `Standards Track`, `Extensions Track`, `Process` |
| `indexable` | every dated version | every one but the drafts | false |
| `url` | `https://modelcontextprotocol.io/specification/{version}` | `https://github.com/modelcontextprotocol/{repo}/blob/main/{path}` | `https://modelcontextprotocol.io/seps/{file name}` |
| `textUrl` | `index.mdx` on the raw host, at the commit | the file, at its repository's commit | the file, at the commit |

- **`published` for a version is its name**, the date of its last incompatible change. The release can be later: 2024-11-05 was tagged on 2025-01-17.
- **Extension identifiers are written by hand** in the adapter, since the file name doesn't give them: under `io.modelcontextprotocol/`, `tasks`, `ui` (MCP Apps), `skills`, `events`, `oauth-client-credentials`, and `enterprise-managed-authorization`.
- **Group** `MCP-AUTH`: the default entries of `ext-auth`.
- **`pages[].was`**: `redirects` in `docs.json` from one page of a version to another. `basic/lifecycle` of 2026-07-28 is now `basic/versioning`, and `basic/utilities/progress` is `basic/patterns/progress`.
- **Addresses.** The last segment of a page is unique in every version, so `MCP tools` is `server/tools` and `MCP streamable-http` is `basic/transports/streamable-http`. `modelcontextprotocol.io/specification/latest/…` is the default version, and `/seps/2663` is `SEP-2663`.

**Row check**, beside the 90% rule. `mcp`: at least 6 versions, exactly one with `default: true`, every page inside its version, at least 46 proposals. `mcp-extensions`: at least 5 files from at least 3 repositories. A failed check or request keeps the stored list.

### Currency

| The publisher prints | `status` | `isCurrent` | `isDraft` |
|:--|:--|:--|:--|
| Version with `default: true` | `Current` | true | false |
| Any other dated version | `Final` | false | false |
| Version `Draft`; an extension file under `draft/` | `Draft` | true | true |
| Extension stage `Stable` | `Stable` | true | false |
| Extension stage `Beta`, with what follows a comma | as printed: `Beta, to Core` | true | true |
| Extension stage `Experimental` | `Experimental` | true | true |
| Proposal `Draft`, `In-Review`, `Accepted` | as printed | true | true |
| Proposal `Final` | `Final` | false | false |
| Proposal `Superseded`, `Rejected`, `Withdrawn`, `Dormant` | as printed | false | false |

`statusRule` matches a stage on its first word.

- **`Draft`, `Current`, and `Final` are the publisher's words for versions**: "**Current**: the current protocol version, which is ready for use and may continue to receive backwards compatible changes. **Final**: past, complete specifications that will not be changed." `docs.json` holds only the default mark; the words are on the site's versioning page.
- **An older version** has `editionInForce: 'MCP-2026-07-28'`, the same id in `newerInSeries`, and no `supersededBy`. An older dated folder of an extension does the same with the newest one.
- **Drafts** are in the `newerInSeries` of the newest dated entry of their series.
- **A Final proposal is a record, not the rule.** Each one opens with "This SEP has reached Final status and is preserved as a historical record of the design as accepted. … Refer to the current specification and its changelog for authoritative requirements." The publisher names no document in its place, so `supersededBy` and `newerInSeries` are empty, and `publisherNote` holds that paragraph's first and last sentences. `meaning` for `Final` covers both uses: a past version, or a proposal kept as accepted; the current specification governs.
- **An extension's stage comes from the tables of `overview.mdx`**, "the reference for each extension's current stage" while repositories move to stage folders. The folder decides only for a file no table has.
- A `Superseded` proposal's successor isn't in the index. There is none today.

| Entries | Result |
|:--|:--|
| `MCP-2026-07-28` | current; `newerInSeries` `MCP-draft` |
| `MCP-2025-11-25`, `-2025-06-18`, `-2025-03-26`, `-2024-11-05` | not current; `editionInForce` `MCP-2026-07-28` |
| `MCP-draft` | current, draft |
| `MCP-APPS-2026-01-26`, `MCP-OAUTH-CLIENT-CREDENTIALS-2026-07-28`, `MCP-ENTERPRISE-MANAGED-AUTHORIZATION-2026-07-28` | `Stable`: current; `newerInSeries` the draft of each |
| `MCP-TASKS-2026-07-28` | `Beta, to Core`: current, draft; `newerInSeries` its draft |
| `MCP-SKILLS`, `MCP-EVENTS` | `Beta, destination not yet stated`: current, draft |
| `MCP-DPOP`, `MCP-WORKLOAD-IDENTITY-FEDERATION` | `Experimental`, from the folder: current, draft |
| The `-draft` of Tasks, Apps, and the two stable authorization extensions | current, draft |
| MCP Server Cards | no entry: `ext-server-card` has no `specification/` folder. SEP-2127 holds the design |
| 45 proposals: 414, 932, 973, 985, 986, 990, 991, 994, 1024, 1034, 1036, 1046, 1302, 1303, 1319, 1330, 1577, 1613, 1686, 1699, 1730, 1850, 1865, 2085, 2106, 2127, 2133, 2148, 2149, 2164, 2207, 2243, 2260, 2322, 2468, 2484, 2549, 2567, 2575, 2577, 2596, 2640, 2663, 3392, 3415 | `Final`: not current |
| `SEP-3398` | `Accepted`: current, draft |

`Final` and `Accepted` are the only proposal statuses in use. The proposal process defines the others. A proposal that isn't merged exists only as a pull request and is not listed.

### Fetch

| Read | Requests, all to the raw host |
|:--|--:|
| One page of a version | 2: the page, and `index` for the keyword convention |
| One type | 2: `schema.ts` and `index` |
| A whole version, oldest first, then the draft | 19, 20, 21, 22, 31, 31 |
| An extension or a proposal | 1, or 2 with a `schema.ts` |
| Index fill: 5 dated versions, 8 extensions | 124 |

- `ParsedDocument.version` is the full commit id. **`main` is the text**: the publisher corrects dated versions there, and the site shows them. `server/tools` of 2025-06-18 differs between the 2026-07-28 release tag and `main`, in its JSON examples.
- **`versionAt`**: `GET /repos/modelcontextprotocol/modelcontextprotocol/commits?path=docs/specification/{version}&until={date}T23:59:59Z&per_page=1` gives the last commit of that day. One API request. For today or a later day it is the text the list has, and nothing is asked. `versions()` is the same address without `until`: the last 100 commits to the folder, or to the file of an extension or a proposal.
- **A commit other than the listed one** has the pages its own `docs.json` lists. The site's navigation lists versions since the second half of 2025. For an older commit, the pages are the files of the version's folder, from one tree request, `_index.md` of March 2025 included. The shortcodes of those first weeks (`{{< callout >}}`) stay in the text. Links go to GitHub at that commit.
- **A text made of several files** has the commit as its stamp, so checking it at the same commit takes no request.
- **404 on a page** of a known version: that version has no such page. `server/discover` starts with 2026-07-28.
- The site's own Markdown copies (`modelcontextprotocol.io/….md`) hold text that isn't in the specification, and are not used.

### Parse

- `siteSlug` for versions and proposals. `githubSlug` for extensions, which people open on GitHub. Counted numbers (§ Sections and ids) apply to versions only.
- **`deprecated`**, since 2026-07-28, is `body`: a table with one row per feature, its proposal, the version it was deprecated in, the migration path, and the earliest removal.
- A proposal's `front` holds the publisher's note and the table of number, status, type, dates, authors, and sponsor.
- **`statedChanges`**: the page `changelog`, role `changes`, one `StatedChange` for each of its `h2` sections. For versions that aren't neighbours, the changelog of every version after the older one, up to the newer one, oldest first. `title` begins with the version, `2025-11-25: Major changes`, since every changelog has the same headings. `more` is the comparison link under "Full changelog". Extensions and proposals have none.

### `schema.ts`

`src/services/sources/shared/typescript-types.ts`. One forward pass over the text that knows comments, strings, and brackets. No TypeScript compiler.

- **The file's own comments**: `//` lines right above an export, and the comment at the top of a file that is no declaration's, are paragraphs. Lines written for tools (`eslint-…`), comments that head a group, and imports are left out.
- **One section per `export`**: `interface`, `type`, or `const`. A statement ends at `;`, and an interface at its closing brace.
- **`id` is `schema#` and the name in lowercase**, the anchor on the schema page: `schema#calltoolresult`. `heading` is the name as written. Without regard to case, names are unique in each version.
- **Parent**: the section of its `@category`, with the category's slug (`schema#json-rpc`, `schema#tools/call`), under `schema`, "Schema Reference". Categories come in order of first use. A type with none hangs from `schema`.
- **Types with `@internal`**, 18 in 2026-07-28 (`Request`, `Notification`, `LATEST_PROTOCOL_VERSION`), and the five error codes (`PARSE_ERROR` and the next four) aren't on the schema page. Their sections have no `anchor`, and `url` is the page.
- 2024-11-05 and 2025-03-26 have no schema page, categories, or tags. `url` is `https://github.com/modelcontextprotocol/modelcontextprotocol/blob/{commit}/schema/{version}/schema.ts`.

Blocks of a type, in order:

1. The doc comment, through the Markdown reader. `{@link X}` is `X`; `{@link X | words}` and `{@link X words}` are the words.
2. `@deprecated`: a `note` with `label: 'warning'` and the tag's text.
3. `@see`: a paragraph. Any other tag (`@format uri`, `@minimum 0`) is a paragraph as written. `@category`, `@internal`, and `@example`, which names a file, are left out.
4. The declaration: one `code` block, exact except that the members' doc comments are cut out. `//` comments stay.
5. Each documented member: a `definition` with its path in `terms`, `sampling.context`, and as text the path, a newline, and its comment. The comment's further paragraphs and lists follow as blocks of their own.

**The members' comments are split out because they hold requirements**, and `code` is never searched for keywords. 72 of the 758 keywords of MCP 2026-07-28 are in `schema.ts`: under `isError` of `CallToolResult`, errors "SHOULD be reported inside the result object".

**From a name to its section.** `MCP CallToolResult` and `MCP 2025-11-25 Tool` match headings without regard to case. 15 type names of 2026-07-28 are also headings of a page (`Tool`, `Resource`, `Prompt`, `ResultType`), and the answer lists both: `server/tools#tool` and `schema#tool`.

The scan finds every `export`: 86, 90, 98, 153, 165, and 165 for the draft. Without the internal types and the error codes, they are exactly the 79, 126, 142, and 142 types on the publisher's schema pages from 2025-06-18 on, in the same categories but for one (§ Traps).

### Keywords and definitions

- **Convention**, on `index` of every version, before its first section: "The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in BCP 14 [RFC2119] [RFC8174] when, and only when, they appear in all capitals, as shown here." `caseRule` is `upper`.
- Extensions and proposals declare none, and `convention` is absent.
- **`Block.keywords` is not set by this reader, in any body.** `**MUST**` is styling; the convention is capitals. 635 of the 686 capitalised keywords in the pages of 2026-07-28 are bold, and two blocks mix both (`server/utilities/caching#time-to-live-ttl-field`). Matching capitals finds every bold one.
- **Definitions**: `basic/versioning#terminology` (3 terms, since 2026-07-28) and 2025-11-25 `basic/utilities/tasks#definitions` (2).

### Traps

| Rule | Example |
|:--|:--|
| The tab is `Specification`. The `Documentation` tab lists the same version names | `docs.json` |
| The label of the current version ends in ` (latest)`. Use `default: true` | `Version 2026-07-28 (latest)` |
| The repository's tags aren't the list of versions | tags `2024-10-07` and `2024-11-05-final` |
| `<details>` content is text, and its `h5` headings are sections without anchors | SEP-2322 "Round 1 — Tool call triggers state change…" |
| Every item of a list may be written `1.`; the reader sees 1 to 4 | 2025-03-26 `changelog#major-changes` |
| A code span can hold a tag and a line break | 2025-11-25 `basic/transports#protocol-version-header`: `MCP-Protocol-Version: <protocol-version>` |
| A struck requirement isn't one | SEP-1577 `protocol-changes`: `~~MUST throw an error when…~~` |
| `Acknowledgment`, singular, is a protocol message | `basic/patterns/subscriptions#acknowledgment` |
| A list inside a table cell | SEP-2663 `backward-compatibility` |
| A plain `/* … */` on the line above an `export` is its description. One followed by a blank line heads a group and is left out | `InputResponseRequestParams`, which the publisher's page puts under Common Types; `/* JSON types */` |
| An extension's `.mdx` may open with an HTML comment, which MDX forbids | `ext-apps` `specification/2026-01-26/apps.mdx` |
| The `h1` of MCP Apps is the title of a proposal | "SEP-1865: MCP Apps: Interactive User Interfaces for MCP" |
| `skills.md` beside `skills.mdx` only includes it | `<!--@include: ./skills.mdx{5,}-->` |
| A README may call a revision stable while the extension is in Beta | `ext-tasks`; the stage table says `Beta, to Core` |

## CloudEvents

### Catalog

**List `cloudevents`.** Two API requests, and the README of `main` and of each release when `main` or the releases have changed. GitHub counts a conditional request like any other, so none is sent: the stamp is a hash of the commit and the releases.

| Request | Gives |
|:--|:--|
| API: `/repos/cloudevents/spec/releases?per_page=100` | releases: tags `ce@v{x.y}` and `ce@v{x.y.z}`, with `published_at` |
| API: `/repos/cloudevents/spec/commits/main` | the commit of `main` |
| `README.md` at that commit | documents: the rows of its two tables that link a document or a tag |
| `README.md` at each release's tag | the documents and paths of that release |

**The README is the list.** Its tables have a name, a "Latest Release" column, and a "Working Draft" column. Each document has its own title, conformance section, and references, so **each row is a document**: the core, every binding, every format, the web hook, the primer, the SQL dialect.

| The row has | Entry |
|:--|:--|
| a release, `[v1.0.2](…)` | `CLOUDEVENTS-{PART}-1.0.2`, read at the tag |
| a draft, `[WIP](cloudevents/…)` | `CLOUDEVENTS-{PART}-draft`, read at the commit of `main` |
| `Not versioned` | `CLOUDEVENTS-{PART}`, read at the commit of `main` |
| `-` or nothing | none |

- **`{PART}`** is the file name in capitals, without `-protocol-binding` or `-format`. `spec` and `README` take the folder's name; the folder `cloudevents` and the root add nothing. `CLOUDEVENTS-1.0.2`, `CLOUDEVENTS-HTTP-1.0.2`, `CLOUDEVENTS-JSON-1.0.2`, `CLOUDEVENTS-HTTP-WEBHOOK-1.0.2`, `CLOUDEVENTS-PRIMER-1.0.2`, `CLOUDEVENTS-CESQL-1.0.0`, `CLOUDEVENTS-EXTENSIONS`.
- A release link in the README of `main` is an address with `blob/v1.0.2/{path}`. Keep the path and read it at `ce@v1.0.2`. The SQL dialect's row links only its tag, `cesql@v1.0.0`; the path is its draft's.
- **The extensions are one entry**: `cloudevents/extensions/README.md`, the main file, then the `.md` files it lists in its own folder, 14 today. Their sections are `distributed-tracing#…`, `dataref#…`. The adapters are read in the same way with the 5 files of theirs.
- `title` is the README's name and "for CloudEvents", with a table for the seven that call themselves something else. It equals the `h1` without ` - Version 1.0.2` in all 52, which the list can't read. `series` is the id without its version. `seriesDefault` is the newest release, else the unversioned entry, else the draft.
- `aliases`: `CloudEvents 1.0.2`; for the others the README's name after `CloudEvents`, `CloudEvents HTTP Protocol Binding 1.0.2`, and the shorter `CloudEvents HTTP Binding 1.0.2`; `CESQL` and `CloudEvents SQL`.
- `indexable`: the newest release of each document, the extensions, and the SDK requirements. Drafts, older releases, adapters, and proprietary specifications are not.

52 entries: 12 newest releases, 20 from 1.0.1 and 1.0, 16 drafts, and 4 unversioned.

**Row check**: at least 18 documents, a release in the row `CloudEvents`, and at least 3 `ce@` releases.

### Currency

| The README prints | `status` | `isCurrent` | `isDraft` |
|:--|:--|:--|:--|
| "Latest Release" | `Latest Release` | true | false |
| nothing: an earlier release | `Release` | false, through `editionInForce` | false |
| "Working Draft" | `Working Draft` | true | true |
| "Not versioned" | `Not versioned` | true | false |

An earlier release has the latest one in `editionInForce` and `newerInSeries`. The latest has its draft in `newerInSeries`. `supersededBy` is always empty. A document that `main` no longer lists keeps the releases it has, with no `editionInForce`.

| Entries | Result |
|:--|:--|
| Core, AMQP, Avro, HTTP, JSON, Kafka, MQTT, NATS, Protobuf, web hook, and primer at 1.0.2; SQL 1.0.0 | current |
| 1.0.1 and 1.0 of the same, without Protobuf and SQL, which start later | not current |
| Drafts of those twelve, and of WebSockets, Avro Compact, XML, and Subscriptions, which have no release | current, draft |
| Extensions, SDK requirements, adapters, proprietary specifications | current |

### Fetch

`https://raw.githubusercontent.com/cloudevents/spec/{tag or commit}/{path}`, one file per document. The extensions are 15 files; one of them takes 2 requests, itself and the README. Index fill: 28. `url` is `https://github.com/cloudevents/spec/blob/{tag or main}/{path}`. `ParsedDocument.version` is the release, or the commit for a draft or an unversioned document. **404**: no such file at that tag.

### Parse

- Main file, `githubSlug`. Where a file prints numbers they become `number`: `3.1.3.1`.
- **`statedChanges`**: `cloudevents/RELEASE_NOTES.md` on `main`, one `StatedChange` for each `## v{version} - {date}` section after the older release, up to the newer one. The notes cover all documents together, the SQL dialect aside, which has `cesql/RELEASE_NOTES.md`. Only 1.0.2 has the file at its tag, in another folder.

### Keywords and definitions

- **Convention**, under "Notational Conventions" in the core and "Conformance" in the bindings, the formats, the web hook, and SQL: "The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in RFC 2119." `caseRule` is `upper`: the documents write every keyword in capitals.
- Every extension's page declares it, word for word the same: "As with the main CloudEvents specification, the key words "MUST", … in this document are to be interpreted as described in RFC 2119." The README's sentence about "RFC 2199 keywords" (the publisher's slip) only limits their scope.
- The primer, the SDK requirements, and the adapters declare none.
- **Definitions**: `terminology` in the core, a subsection per term (12), and in the Subscriptions draft (6).

### Traps

| Rule | Example |
|:--|:--|
| Three families of tags: `ce@v1.0.2`, which is the commit of `v1.0.2`, and `cesql@v1.0.0`. The newest release by date is the SQL dialect's | the releases list |
| `ce@stable` and `cesql@stable` move and are not releases | the tag list |
| `v1.0-rc1`, `v0.3`, and `v0.2` aren't marked as pre-releases. The tag pattern leaves them out | the releases list |
| **A file at the tag isn't necessarily released.** WebSockets has "Version 1.0.2" in its title and `-` under "Latest Release" | `cloudevents/bindings/websockets-protocol-binding.md` |
| Paths moved: 1.0 and 1.0.1 keep their files at the root | `ce@v1.0.1`: `http-protocol-binding.md` |
| Four spaces before `*` make a code block, backticks included, and GitHub shows one | HTTP binding `3131-http-header-names`: ``* `time` maps to `ce-time` `` |
| The Protobuf format has "2.1 Type System" at the same level as "2. Attributes", so its `h2` numbers don't run 1, 2, 3 and stay in its headings | `11-conformance`, heading "1.1. Conformance" |
| A draft's title says `1.0.3-wip`. Drop it with the rest of the version | `cloudevents/spec.md` on `main` |
| `cloudevents/translated/` holds older text in Chinese | not in the README's tables |

## OCI

### Catalog

**List `oci`.** `releases?per_page=100` and `commits/main` for `image-spec`, `distribution-spec`, and `runtime-spec`.

**A release is a tag that matches `v{x}.{y}.{z}` exactly and has `prerelease: false`**: 5 for Image, 4 for Distribution, 7 for Runtime. With a draft of each, 19 entries.

- **A specification at a release is one entry**, all its files together: `OCI-IMAGE-1.1.1`, `OCI-DISTRIBUTION-1.1.1`, `OCI-RUNTIME-1.3.0`, `OCI-IMAGE-draft`. `series` is the id without its version. `seriesDefault` is the highest version.
- `title`: `OCI Image Format Specification`, `OCI Distribution Specification`, or `OCI Runtime Specification`, and the version. `published` is the date of `published_at`.
- `aliases`: `OCI image-spec 1.1.1`, `Open Container Initiative Image Format Specification 1.1.1`, and `OCI Image 1.1` on the newest patch of 1.1. `image-spec` alone is read by a pattern: as an alias, its key would be `image`.
- **Group** `OCI`: the three defaults.
- **`pages`** come from the release's `spec.md`: `spec`; then the `.md` files linked under "Table of Contents"; then the other `.md` files that `spec.md` links in its own folder. For Distribution add `extensions/README.md` and `extensions/_oci.md`, which nothing links; a 404 on them is not an error. Every read of a release starts with `spec.md`, so the list leaves `pages` unset.
- `indexable`: the highest version of each.

| Release | Files |
|:--|:--|
| Image 1.1.1 | `spec` `media-types` `descriptor` `image-layout` `manifest` `image-index` `layer` `config` `annotations` `conversion` `considerations` `artifacts-guidance` |
| Distribution 1.1.1 | `spec` `content-negotiation` `extensions/README` `extensions/_oci` |
| Runtime 1.3.0 | `spec` `principles` `bundle` `runtime` `runtime-linux` `config` `config-freebsd` `config-linux` `config-solaris` `config-windows` `config-vm` `config-zos` `features` `features-linux` `glossary` |

The rule gives 11 files for Image 1.0.0 to 1.0.2 and 12 for 1.1.0. It gives 10 for Runtime 1.0.0 and 1.0.1, 11 for 1.0.2, and 14 for 1.1.0 to 1.2.1. It gives 4 for Distribution 1.1.0, and 3 for 1.0.0 and 1.0.1, whose third is `detail` (163 KB) and which have no `extensions/`. The text of Image 1.0.0, Runtime 1.0.0, and Distribution 1.0.0, 1.0.1, and 1.1.0 was read whole with nothing lost.

**Row check**: at least 5 releases of Image, 4 of Distribution, and 7 of Runtime. Releases are never taken back.

### Currency

| The publisher has | `status` | `isCurrent` | `isDraft` |
|:--|:--|:--|:--|
| A release, the highest version: Image 1.1.1, Distribution 1.1.1, Runtime 1.3.0 | `Release` | true | false |
| A release, any other: Image 1.1.0, 1.0.2, 1.0.1, 1.0.0; Distribution 1.1.0, 1.0.1, 1.0.0; Runtime 1.2.1, 1.2.0, 1.1.0, 1.0.2, 1.0.1, 1.0.0 | `Release` | false, through `editionInForce` | false |
| The branch `main` | `Draft` | true | true |

Compare versions by number, not by date. An older release has the highest one in `editionInForce` and `newerInSeries`; the highest has the draft in `newerInSeries`. `Release` is GitHub's word. The specifications name no status, and `Draft` is the server's word for unreleased work.

### Fetch

`https://raw.githubusercontent.com/opencontainers/{repo}/{tag or commit}/{path}`. One page is 2 requests, itself and `spec.md`; a whole specification 12, 4, or 15; the index fill 31. `url` is `https://github.com/opencontainers/{repo}/blob/{tag or main}/{path}`. **404** on `spec.md`: no such release.

### Parse

- `spec.md` is the main file, so its ids are bare slugs: `pulling-manifests`. Other pages carry theirs: `manifest#image-manifest-property-descriptions`.
- **Headings in Runtime carry a second name**: `# <a name="configuration" />Configuration`, `## <a name="configRoot" />Root`. The slug is the `anchor`, and the name goes in `ids`. Both work on GitHub.
- **`statedChanges`**: the notes of every release after the older one, up to the newer one, oldest first, from the list of releases. One API request. `more` is `https://github.com/opencontainers/{repo}/releases`. The notes of Runtime list changes; those of Image and Distribution mostly link the vote. The notes of Runtime 1.2.1 name 15 people with their e-mail addresses, which are left out.

### Keywords and definitions

- **Convention**, under "Notational Conventions" of `spec.md`, for every page: "The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" are to be interpreted as described in RFC 2119". `caseRule` is `upper`. The paragraphs after it define compliance, Runtime's per platform.
- The next sentence gives "unspecified", "undefined", and "implementation-defined" the meaning C99 gives them.
- **Definitions**: Image `config#terminology` (5 terms), Distribution `definitions` (16), Runtime `glossary` (9).

### Traps

| Rule | Example |
|:--|:--|
| A pre-release may not be marked, and one may be tagged twice | Distribution `v1.0.0-rc3`; Image `v1.1.0-rc6` and `v1.1.0-rc.6` |
| The Makefile's list of files leaves out platforms that the table of contents has | Runtime: FreeBSD, Windows, VM, z/OS |
| A property's name and its requirement are two blocks: a `list_item` "mediaType string", then a `paragraph` of the same `depth`, "This REQUIRED property contains…" | Image `descriptor#properties` |
| In Runtime the property's own line has the keyword: "ociVersion (string, REQUIRED) is…" | `runtime#state` |
| A table has the requirement in one column and its subject in another | Runtime `config#linux-mount-options`: `async`, `MUST`, `[^1]` |
| Three footnotes on adjacent lines are three paragraphs | the same section |
| A file can have several `h1`. The first is the title and the others are sections | Runtime `spec.md` |
| `<sup>[apdx-1](#appendix)</sup>` is a reference mark, not a power | Distribution `historical-context` |

## Counts to check against

Blocks by kind; keywords in capitals outside `code`, and the blocks that hold them, notes included; exported types. *Kept* is the characters in blocks other than whitespace. *Files* counts `schema.ts`.

| Document | Files | Sections | Blocks | paragraph | list_item | definition | note | code | table | Keywords | Keyword blocks | Types | Kept |
|:--|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| MCP 2024-11-05 | 19 | 260 | 968 | 348 | 349 | 91 | 4 | 171 | 5 | 166 | 146 | 86 | 73,421 |
| MCP 2025-03-26 | 20 | 311 | 1,183 | 406 | 472 | 107 | 6 | 186 | 6 | 270 | 234 | 90 | 95,723 |
| MCP 2025-06-18 | 21 | 363 | 1,344 | 476 | 510 | 127 | 14 | 212 | 5 | 310 | 270 | 98 | 114,737 |
| MCP 2025-11-25 | 22 | 531 | 2,183 | 763 | 842 | 214 | 32 | 322 | 10 | 564 | 489 | 153 | 208,881 |
| MCP 2026-07-28 | 31 | 568 | 2,396 | 957 | 832 | 190 | 69 | 327 | 21 | 758 | 598 | 165 | 275,182 |
| MCP draft | 31 | 563 | 2,368 | 955 | 806 | 190 | 69 | 327 | 21 | 746 | 591 | 165 | 268,418 |
| MCP Tasks 2026-07-28 | 2 | 54 | 218 | 97 | 37 | 20 | 5 | 59 | 0 | 79 | 53 | 20 | 31,911 |
| MCP Tasks draft | 2 | 54 | 218 | 97 | 37 | 20 | 5 | 59 | 0 | 79 | 53 | 20 | 31,904 |
| MCP Apps 2026-01-26 | 1 | 70 | 334 | 132 | 156 | 0 | 0 | 45 | 1 | 75 | 68 | — | 45,081 |
| MCP Apps draft | 1 | 96 | 691 | 262 | 352 | 0 | 3 | 68 | 6 | 189 | 152 | — | 91,886 |
| MCP Enterprise-Managed Authorization 2026-07-28 | 1 | 18 | 66 | 38 | 19 | 0 | 1 | 8 | 0 | 5 | 4 | — | 9,952 |
| MCP Enterprise-Managed Authorization draft | 1 | 18 | 66 | 38 | 19 | 0 | 1 | 8 | 0 | 5 | 4 | — | 9,947 |
| MCP OAuth Client Credentials 2026-07-28 | 1 | 14 | 34 | 11 | 19 | 0 | 1 | 3 | 0 | 8 | 8 | — | 3,708 |
| MCP OAuth Client Credentials draft | 1 | 14 | 34 | 11 | 19 | 0 | 1 | 3 | 0 | 8 | 8 | — | 3,703 |
| MCP DPoP | 1 | 36 | 93 | 64 | 19 | 0 | 0 | 10 | 0 | 50 | 35 | — | 19,354 |
| MCP Workload Identity Federation | 1 | 10 | 22 | 14 | 4 | 0 | 0 | 4 | 0 | 4 | 3 | — | 3,334 |
| MCP Skills, without its `schema.ts` | 1 | 39 | 243 | 69 | 139 | 0 | 4 | 28 | 3 | 122 | 108 | — | 41,439 |
| MCP Events, without its `schema.ts` | 1 | 44 | 230 | 102 | 97 | 0 | 1 | 23 | 7 | 149 | 94 | — | 72,336 |
| CloudEvents 1.0.2 | 1 | 38 | 160 | 52 | 95 | 12 | 0 | 1 | 0 | 90 | 58 | — | 19,342 |
| AMQP Binding 1.0.2 | 1 | 24 | 66 | 41 | 20 | 0 | 0 | 4 | 1 | 25 | 13 | — | 8,061 |
| Avro Format 1.0.2 | 1 | 12 | 24 | 15 | 5 | 0 | 0 | 2 | 2 | 19 | 8 | — | 3,140 |
| HTTP Binding 1.0.2 | 1 | 30 | 107 | 63 | 35 | 0 | 0 | 9 | 0 | 48 | 24 | — | 13,024 |
| JSON Format 1.0.2 | 1 | 20 | 70 | 47 | 11 | 0 | 0 | 10 | 2 | 46 | 21 | — | 11,671 |
| Kafka Binding 1.0.2 | 1 | 26 | 66 | 43 | 19 | 0 | 0 | 4 | 0 | 30 | 15 | — | 8,371 |
| MQTT Binding 1.0.2 | 1 | 26 | 62 | 38 | 20 | 0 | 0 | 4 | 0 | 23 | 13 | — | 7,744 |
| NATS Binding 1.0.2 | 1 | 16 | 40 | 19 | 20 | 0 | 0 | 1 | 0 | 13 | 4 | — | 3,253 |
| Protobuf Format 1.0.2 | 1 | 19 | 47 | 21 | 18 | 0 | 0 | 7 | 1 | 21 | 12 | — | 4,664 |
| Web hook 1.0.2 | 1 | 21 | 87 | 63 | 15 | 0 | 0 | 9 | 0 | 54 | 33 | — | 10,457 |
| Primer 1.0.2 | 1 | 41 | 171 | 113 | 51 | 0 | 0 | 7 | 0 | 1 | 1 | — | 39,200 |
| CloudEvents SQL 1.0.0 | 1 | 31 | 175 | 76 | 72 | 0 | 0 | 17 | 10 | 69 | 34 | — | 20,624 |
| WebSockets Binding draft | 1 | 15 | 37 | 21 | 13 | 0 | 0 | 2 | 1 | 18 | 7 | — | 3,434 |
| XML Format draft | 1 | 22 | 74 | 44 | 17 | 0 | 0 | 12 | 1 | 45 | 27 | — | 10,605 |
| Subscriptions draft | 1 | 75 | 328 | 125 | 184 | 6 | 0 | 12 | 1 | 148 | 105 | — | 30,253 |
| CloudEvents extensions | 15 | 123 | 392 | 149 | 227 | 0 | 0 | 16 | 0 | 319 | 155 | — | 44,023 |
| CloudEvents SDK requirements | 1 | 11 | 61 | 24 | 34 | 0 | 0 | 2 | 1 | 12 | 11 | — | 7,326 |
| OCI Image 1.1.1 | 12 | 97 | 641 | 271 | 305 | 5 | 0 | 52 | 8 | 310 | 199 | — | 73,344 |
| OCI Distribution 1.1.1 | 4 | 70 | 307 | 192 | 58 | 16 | 0 | 34 | 7 | 225 | 105 | — | 38,666 |
| OCI Runtime 1.3.0 | 15 | 221 | 844 | 279 | 471 | 9 | 0 | 78 | 7 | 764 | 462 | — | 117,917 |

Proposals, one file each:

| Proposal | Sections | Blocks | Keywords | Proposal | Sections | Blocks | Keywords |
|:--|--:|--:|--:|:--|--:|--:|--:|
| SEP-414 | 10 | 25 | 0 | SEP-2085 | 13 | 34 | 0 |
| SEP-932 | 16 | 45 | 0 | SEP-2106 | 33 | 134 | 9 |
| SEP-973 | 9 | 17 | 0 | SEP-2127 | 24 | 70 | 6 |
| SEP-985 | 5 | 23 | 4 | SEP-2133 | 30 | 87 | 40 |
| SEP-986 | 8 | 25 | 6 | SEP-2148 | 40 | 248 | 0 |
| SEP-990 | 5 | 13 | 0 | SEP-2149 | 37 | 192 | 0 |
| SEP-991 | 26 | 107 | 11 | SEP-2164 | 10 | 21 | 4 |
| SEP-994 | 14 | 52 | 0 | SEP-2207 | 17 | 48 | 7 |
| SEP-1024 | 14 | 45 | 2 | SEP-2243 | 51 | 198 | 90 |
| SEP-1034 | 12 | 29 | 2 | SEP-2260 | 24 | 76 | 14 |
| SEP-1036 | 25 | 94 | 14 | SEP-2322 | 24 | 201 | 32 |
| SEP-1046 | 7 | 13 | 1 | SEP-2468 | 12 | 31 | 12 |
| SEP-1302 | 23 | 118 | 0 | SEP-2484 | 26 | 59 | 16 |
| SEP-1303 | 14 | 35 | 0 | SEP-2549 | 19 | 51 | 30 |
| SEP-1319 | 8 | 23 | 0 | SEP-2567 | 30 | 93 | 7 |
| SEP-1330 | 25 | 56 | 0 | SEP-2575 | 51 | 134 | 44 |
| SEP-1577 | 14 | 115 | 6 | SEP-2577 | 25 | 66 | 8 |
| SEP-1613 | 21 | 67 | 6 | SEP-2596 | 23 | 62 | 14 |
| SEP-1686 | 56 | 295 | 55 | SEP-2640 | 36 | 176 | 118 |
| SEP-1699 | 7 | 15 | 6 | SEP-2663 | 36 | 175 | 88 |
| SEP-1730 | 32 | 118 | 0 | SEP-3392 | 18 | 115 | 47 |
| SEP-1850 | 21 | 83 | 0 | SEP-3398 | 27 | 88 | 0 |
| SEP-1865 | 11 | 49 | 0 | SEP-3415 | 63 | 351 | 162 |

## Decisions

- **`markdown-it`, not our own scanner.** Emphasis beside punctuation, lists inside lists, and lines that continue a paragraph decide which characters are text. A maintained CommonMark parser settles them, and what is left to write is one rule for tags.
- **Files, not archives.** A page is one request, and the largest archive is 85 MB for 0.4 MB of text.
- **Read at a commit, not at `main`.** The pages of one answer belong together, and that text can be opened again.
- **An MCP version is one entry with its types.** They share a convention and a changelog. An extension has its own version and stage, so it is its own entry.
- **Each CloudEvents document is an entry, and an OCI specification is one.** CloudEvents documents declare their own conformance and are released, or not, one by one. OCI's files share one convention and one table of contents.
- **The publishers' own lists decide what exists**: `docs.json`, the proposal index, the extension overview, the README, the table of contents. The folders also hold stubs, translations, and unreleased files.
- **Types from `schema.ts`, not from the schema page.** The page is 735 KB of generated HTML for 99 KB of source, and leaves out the internal types and the error codes.
- **Anchors are computed.** Reading them from the rendered page would double the requests, and the two rules are short enough to test.
- **A Final proposal is not current.** The publisher says so in its first paragraph: where the two differ, the specification governs.

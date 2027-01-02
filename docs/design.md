# open-standards-mcp-server: design

Why the server is built the way it is, and the rules its parts follow. The code is the source for schemas, field descriptions, notices, and types. How each publisher is listed, fetched, and parsed is in [`sources/web.md`](sources/web.md) (IETF, W3C, WHATWG, Ecma, OpenID, OpenAPI, JSON Schema, GraphQL), [`sources/documents.md`](sources/documents.md) (NIST, OASIS, CommonMark), and [`sources/markdown.md`](sources/markdown.md) (MCP, CloudEvents, OCI, OpenTelemetry).

Counts of documents are of December 2026 and move daily.

## Overview

The server reads the specifications developers cite, one section at a time, and says whether the text is still current. It covers RFCs and Internet-Drafts, W3C and WHATWG specs, NIST FIPS and Special Publications, OASIS standards, ECMAScript, OpenID, OpenAPI, JSON Schema, GraphQL, the Model Context Protocol, CloudEvents, OCI, CommonMark, and OpenTelemetry (including OTLP and Semantic Conventions).

It is for developers and coding agents implementing or reviewing against a spec, security and accessibility reviewers, and writers checking citations.

Two failures shape every choice below:

1. **Wrong text, or a wrong "current" flag, presented as right.** Text always names the version it came from. Currency comes from the publisher's own list, with the time it was read. A name that fits several documents returns candidates.
2. **An empty result read as "the standard doesn't say so".** Every empty or partial result says what was searched, in counts, and what was left out.

## Requirements

- Read-only, keyless. An optional `GITHUB_TOKEN` raises one API limit.
- STDIO and Streamable HTTP on Node ≥ 24 and Bun ≥ 1.5.0, with the same results on both. Not Cloudflare Workers: the store is a SQLite file.
- `node:sqlite` is the database driver on both runtimes. No native binding.
- `sessionMode: 'stateless'`. No tool asks the caller for input mid-call.
- Text is the publisher's. Whitespace is normalised and layout characters (U+00AD, U+200B) are removed. Where plain text would lose a meaning that the page shows, a mark stands for it: `^` before a power, the operators of a formula, `~~` around struck text. Nothing else changes.
- Output size is the caller's `limit`. No byte budgets and no truncated text. Every list has a continuation.
- The full-text index is optional to every answer. No call waits for it and none fails without it.
- Standards that are sold or restricted (ISO, IEEE, ETSI, PCI DSS), conformance verdicts, legal advice, and registries of code points are out of scope.

## User Goals

1. Find the section that defines a behaviour, and read it verbatim.
2. Settle whether a spec requires, recommends, permits, or is silent on something.
3. Check whether a cited document or section is current, and where its text lives now.
4. List every requirement a document places on one role.
5. Get a term's definition, and see where two specs differ.
6. See what changed between two versions.
7. Find out whether something is a published standard or a draft.

## Shared Model

The types are in `src/domain/model.ts`, with a comment on each field: leaf types only, with no imports from the rest of `src/`. A source adapter supplies `ListedEntry` and `ParsedDocument`, and everything else is derived.

Rules that hold across sources:

- **`ParsedSection.id` is unique in its document.** A repeated number or heading takes `~2`, `~3` in document order. Text before the first heading is in one section with id `front`.
- **A table's `text` is tab-separated cells and newline-separated rows.** Whitespace inside a cell is collapsed, so neither separator can occur in a value and the encoding is reversible. A cell covered by a `rowspan` or `colspan` is empty, and `merged_cells` lists each cell that spans more than one row or column, counted from 1 in the rows of `text`. `headerRows` is 0 when the source marks no header.
- **A definition's `text` is complete by itself**: its terms, one per line, then the description. `terms` repeats them for lookup.
- **`defines` is only what the author marked** (`dfn` and its like). `terms` is what a definition list describes, which can be a parameter or a field as well as a term.
- **`ids` is for finding a cited address** and never leaves the server. `anchor` is the one to link to.
- **`marker` holds the number or letter of a list item.** Bullets are dropped. Neither is in `text`.
- **`requirements` is a list** because 30 paragraphs of MQTT 5.0 hold two or three ids. On the wire, `requirements[].text` is given only when the requirement is part of its block and absent when it is the whole block.
- **Text extracted from PDF says so.** Every such block has its `page`, and every result that shows one carries `extracted_from` and the notice below. It is a fact about blocks, not documents: SP 800-53 has its controls from a catalog file and its chapters from a PDF.
- **`page` counts the file's pages**, which is what `#page=` in a link opens. The number printed on the page can differ.
- **A list item's second paragraph keeps the item's `depth`.** Without `depth`, a statement cannot find the sentence that introduces its list.
- **Superscripts and struck text keep their meaning**, by the rules in [`sources/web.md`](sources/web.md) § From tags to blocks. PDF and Markdown readers apply the one for superscripts too, and Markdown has `~~` of its own.

### What counts as one entry

An entry is a publication with its own identifier and its own status. Something republished at the same address is a version of its entry.

| Body | One entry is | `id` | `series` | Versions of an entry |
|:-----|:-------------|:-----|:---------|:---------------------|
| ietf | an RFC | `RFC9110` | — | one |
| ietf | an Internet-Draft | `draft-ietf-httpapi-idempotency-key-header` | — | revisions: `07` |
| w3c | a short name, with `w3c-` before one that has only letters | `WCAG22`, `css-grid-2`, `w3c-xml` | W3C's series short name; `whatwg-html` and `whatwg-dom` for its `html` and `dom` series | dated publications: `2024-12-12` |
| whatwg | a spec | `whatwg-fetch` | its own id | commits and Review Drafts |
| ecma | an edition | `ECMA262-2026`, `ECMA262-draft`, `ECMA402-2026`, `ECMA426-2024` | `ECMA262`, `ECMA402`, `ECMA426` | one. TC39 keeps no older text of a draft |
| openid | a numbered spec | `openid-connect-core-1_0` | the name without its number | final, implementer's drafts, errata sets |
| openapi | a release | `OPENAPI-3.1.1` | `OPENAPI` | one |
| json-schema | a document in a release | `JSONSCHEMA-CORE-2020-12` | `JSONSCHEMA-CORE` | one |
| graphql | an edition | `GRAPHQL-2026-09`, `GRAPHQL-draft` | `GRAPHQL` | one |
| nist | a revision | `SP800-53r5`, `SP800-63B-4`, `FIPS186-5` | `SP800-53`, `SP800-63B`, `FIPS186` | one: its newest update |
| oasis | a title at a version | `MQTT-5.0`, `SAML-CORE-2.0` | `MQTT`, `SAML-CORE` | stages: `cs01`, `os`, `errata01` |
| mcp | a protocol version, an extension version, a proposal | `MCP-2025-11-25`, `MCP-draft`, `MCP-TASKS-2026-07-28`, `SEP-2663` | `MCP`, `MCP-TASKS` | commits |
| cloudevents, oci, commonmark | a document at a release | `CLOUDEVENTS-1.0.2`, `CLOUDEVENTS-HTTP-1.0.2`, `OCI-IMAGE-1.1.1`, `COMMONMARK-0.31.2` | the id without its version | one; commits for a draft |
| opentelemetry | a core or Semantic Conventions document, or OTLP | `OTEL`, `OTEL-TRACE-SDK`, `SEMCONV-HTTP-HTTP-SPANS`, `OTLP` | — | release tags in the respective repository |

`version` is what the publisher prints for that entry and nothing more: `5` for SP 800-53 Rev. 5 and FIPS 186-5, `2.1` for WCAG 2.1, absent for a first edition with no number. The version of the text that was read is `ParsedDocument.version`, such as `5.2.0`.

**A group** is a name for several entries: `BCP14` and `STD97` from the RFC index, `SAML-2.0`, `JSONSCHEMA-2020-12`, `MCP-AUTH`, `OCI`, and a NIST number published only in parts, `SP800-57`. The source documents list them. A group is not an entry and has no status.

### Currency

`src/domain/currency.ts` and `src/domain/statuses.ts`.

- **`statusRule(body, status)`** is one table from each body's own term to `{ isCurrent, isDraft, meaning }`. The catalog uses it to fill `Currency`, and `standards_list_reference` prints it. A term that isn't in the table gives no `isCurrent` at all, with an error in the log and a notice (see [Shared parts](#shared-parts)).
- **`supersededBy` holds the ends of the chain.** 409 of the 1,389 obsoleted RFCs reach a current document in more than one step. RFC 2616 ends at RFC 9110, 9111, and 9112, with the RFCs between them in `via`. 95 chains have more than one end, at most six. 34 end at a Historic RFC: that ref carries `status`.
- **`supersededBy` holds only what a publisher states replaced the document.** Everything later goes in `newerInSeries`: published versions first, newest first, then drafts, which carry `status` and `isDraft`.
- **OASIS renames files between versions**, so `newerInSeries` also holds the later versions that have an entry's title in another series: OpenDocument 1.2 has 1.3 and 1.4 there, and XACML 2.0 has 3.0.
- **Relations are stored as ids and resolved when an entry is read.** A draft that became an RFC follows the RFC index as it is now, not as it was when the draft list was read.
- **`isCurrent` is false in two cases.**

  | Case | Examples | Where the later one goes |
  |:-----|:---------|:-------------------------|
  | The publisher obsoleted, withdrew, retired, or expired the document, or keeps it only as a record | RFC 2616, a withdrawn SP, HTML 4.01, a Final MCP proposal | `supersededBy`, when the publisher names one |
  | The publisher presents a later edition or patch of the same document as the one in force | An older ECMA-262 edition, GraphQL release, MCP version, JSON Schema release, or CommonMark release; an OpenAPI patch below the newest of its minor version; W3C's copies of HTML and DOM, whose addresses it redirects to WHATWG | `newerInSeries`, with `inForce: true` |

- **A separate version that the publisher keeps beside a newer one is current**, with the newer one in `newerInSeries`: WCAG 2.0 and 2.1 beside 2.2, OpenAPI 3.0 and 3.1 beside 3.2, MQTT 3.1.1 beside 5.0.
- **Reading an older version changes the block.** `currencyFor(entry, version)` returns the entry's block for the latest version. For any other it returns `isCurrent: false`, that version's own status, and the latest version of the same document in `newerInSeries`, with `inForce: true` when the entry itself is current. The last revision of an expired draft is not in force. This holds for a stored copy the list has moved past: a search hit in one carries the block of the version it came from. For older OpenTelemetry files, status is `Unknown` and draft status is absent until the file supplies its own evidence.
- **`isCurrent` is never guessed.** It is absent when the publisher's term is unknown or the document is outside the catalog. With no list ever read for a body, the call fails as `source_unavailable`. With an old list, the block carries its `checkedAt`, and once a refresh is two intervals late the notice names the body and the date.
- **It says no more than the publisher does.** `true` means the publisher hasn't replaced, withdrawn, or retired the document. OASIS publishes none of these, so every OASIS document is current, and `meaning` in the `statuses` topic says why.

| Body | Terms with `isCurrent: false` | Terms with `isDraft: true` |
|:-----|:------------------------------|:---------------------------|
| ietf (RFC) | Historic, or any RFC with `obsoleted_by` | none |
| ietf (draft) | RFC, Expired, Replaced, Withdrawn by Submitter, Withdrawn by IETF. A row whose state is empty is skipped, and gives no entry | Active, Expired, Replaced, Withdrawn |
| w3c | Retired, or named in the `supersedes` link of a newer spec. W3C records the link on the newer one, and the adapter inverts it. Its `html` and `dom` series, in favour of WHATWG's. 25 of the retired specs are carried on by a WHATWG standard, as their last publication or their address says. It is in their `supersededBy`, from a table in the adapter, since W3C's API leaves it out | Working Draft, First Public Working Draft, Candidate Recommendation Snapshot and Draft, Draft Note, Draft Registry |
| nist | Withdrawn, or a page that names a replacement (FIPS 140-2, still listed as Final) | the draft statuses |
| ecma, graphql, json-schema, commonmark | Every edition, release, or version but the one in force | drafts |
| mcp | Every version but the current one; a proposal that is Final, Superseded, Rejected, Withdrawn, or Dormant | Draft versions; extensions in Beta or Experimental; proposals still open |
| cloudevents, oci | Every release but the latest | Working Draft, Draft |
| openapi | Every patch but the newest of its minor version | none |
| openid | Obsolete | Implementer's Draft |
| oasis | none | files at a committee or project draft stage |
| whatwg | none; a snapshot is an older version of its entry | none |
| opentelemetry | Deprecated | Development, Alpha |

### Attribution

`attributionFor(entry, document?)` in `src/domain/attribution.ts` builds the credit line, so a card has one whether or not the text has been read:

`{title}. {id}. {authors, when the list names them}. {the document's copyright line, once it has been read}.`

The licence is the body's row in `bodies.ts`, unless the document links another (`ParsedDocument.licence`). Each source document gives its bodies' licence, address, and copyright line under Attribution. `statusText` is passed on when the document has one.

### Wire names

TypeScript is camelCase. Everything a caller sends or reads is snake_case. `src/mcp-server/tools/wire/` holds the Zod schemas and one mapping function per type, and no tool maps fields by hand. On the wire `level` is always a WCAG conformance level. How deep a heading or list item sits is `depth`.

## Tools

Each tool's schema, errors, and notices are in its file in `src/mcp-server/tools/definitions/`. What they share is in `wire/` (inputs, limits, notices, output fields) and `render/` (Markdown). This section has the behaviour behind them.

### Shared parts

**`documents`: the document table.** Every result that carries text or cites a section has one card per document. Rows name their document by `id` and repeat only `is_current`, `is_draft`, and `status`. The currency block of a much-updated RFC is over a kilobyte, and ten hits in it would carry it ten times.

**`number`** is what people cite a section by, such as `1.4.11` or `AC-2(3)`. It stands beside `section` when `section`, the address, is something else. The rows of `standards_search_documents` and the definitions of `standards_find_definitions` don't have it.

**`limit`** has a default and a cap for each tool. A larger value is lowered to the cap, logged, counted (`standards.limit.clamped`), and named in the notice. With `STANDARDS_CLAMP_LIMITS=false` it fails as `invalid_input`.

**Arrays of ids** keep a hard `.max()`. `references` (500) and `documents` (100) can each mean a read, so the first 100 and the first 25 are taken and the result names the rest. `sections` (200) are addresses inside one document. All of them are used, and `limit` pages what they hold.

**Optional text** is wrapped in `z.preprocess` so a blank reads as unset. `bodies` is an enum of the 15 `BodyId` values. The same wrapper lowercases it, drops blanks, and maps `rfc` and `rfcs` to `ietf`, `tc39` and `ecmascript` to `ecma`, `wcag` to `w3c`, `fips` to `nist`, `oidc` to `openid`, `json schema` to `json-schema`, and `otel`, `otlp`, and `semconv` to `opentelemetry`. A list sent as JSON text or as a lone item is read as the list, and a `limit` or a boolean sent as text as its value: the framework doesn't repair a field that has a `preprocess` of its own. A lone reference with a comma in it is refused, since it can be one citation or two.

**`notice`** is the only `enrichment` field on every tool, and it is optional. Handlers collect sentences in a `Notices` list and send it once, at the end. Everything a caller acts on is a field in `output`, because `format()` cannot see enrichment. `documentNotices()` in `wire/notices.ts` writes the sentences about a document for every tool, so that the same condition reads the same everywhere. A list that is two intervals late is named with the date it was read.

**Errors.** Six reasons, declared by each tool that can fail with them: `invalid_input`, `invalid_cursor`, `document_not_found`, `ambiguous_document`, `not_comparable`, and `source_unavailable` (retryable). The hint says what to do next, and a throw replaces it where a more exact one is known, such as the versions that exist or the time a quota ends.

A document that resolves but has no readable text is a success with its link and a notice in `standards_get_sections` and `standards_list_requirements`. A list or document that runs out of time goes on loading after the call has failed, so the next call finds it stored.

### standards_search_sections

- **`coverage`** and **`not_searched`** come on the first page only: later pages walk what was there at the start. When `documents` is given, `bodies` and `include_superseded` don't count.
- **`documents` that names a group** (`JSON Schema 2020-12`, `SAML 2.0`) searches every member.
- **`version`** is on a result when its text isn't the latest, since one call can name two versions of a document.
- **`informative`** is on the section and on the passage. A plain paragraph can be informative inside a normative section, as the discussion of a control in SP 800-53 is.
- A query that is a citation, or holds one, gets a notice that names the tool for it.

### standards_search_documents

Relevance order is four tiers, BM25 inside each: current published documents, drafts a working group adopted, documents no longer current, individual drafts. Anyone can submit an individual draft. Expired, replaced, and withdrawn drafts (32,556 of 45,150) are left out and counted in the notice, unless `statuses` names their status. The documents that the query is a name of come before all of these: what it means as a citation ([Names](#names)), then those with exactly that title or short name, leaving out unadopted individual drafts and out-of-force Internet-Drafts (expired, replaced, withdrawn, or published as an RFC). They are found even when the catalog has none of the words for them. People search for `TLS`, `DNS`, and `SHA-256`, and by words alone RFC 9846 is 68th for the first, RFC 1034 is past the first hundred for the second, and FIPS 180-4 isn't found for the third.

**When no document has every word,** the results are those with some of them: the most words first, and those with as many in the order that `sort` asks for. `total` stays 0, `total_some_words` counts them, and each row has `matched` and `missing_words`. A title and an abstract are short, so one word that a publisher puts another way would otherwise hide the document.

**Two words side by side also match a name that writes them as one,** unless one of them is in quotes: `web socket` finds WebSocket, and `rate limiting` RateLimit.

`include_drafts: false` also leaves out the drafts that became RFCs, which have a row of their own. A date less precise than a filter matches when any day in it does.

### standards_get_documents

- **`current_sections[]`:** `document`, `section`, `heading`, `url`, `matched_by`. For a document that isn't current, where the section's text is in the documents that replaced it or the edition in force. The publisher's own pointer comes first (`publisher`, as for a NIST control that moved). The rest pair by the rules of [Version Comparison](#version-comparison), under the same names: `identifier`, `anchor`, `heading`, `heading_path`. An empty list means nothing paired. The field is absent when the other documents could not be read in time.
- **`references[].erratum`** holds the cited RFC erratum even when the call does not request the document’s errata list. Multiple reports on the same RFC retain their own text and status. The reference points to the first section that can be located.
- **Errata paging (`include: ["errata"]`):** per-document errata are sorted accepted first (`verified`, `held`, `reported`, `rejected`) and then in numeric `id` order (`sortErrata()`), and sliced by `errata_offset` (default `0`) and `errata_limit` (default `25`, cap `500`, subject to `STANDARDS_CLAMP_LIMITS`). `errata_next_offset` gives the next offset while more remain, and an `errata_offset` past the end of a document's errata returns an empty list with a notice stating the total. Because errata are paged per included document with `errata_offset`/`errata_limit` rather than a top-level cursor, `standards_get_documents` is listed in `devcheck.config.json` `lint.truncationAllowlist`.

A bad entry never fails the batch. A cited section is checked in the store. Up to 10 live reads are made within 20 seconds, in the order the references were given: a document whose section was cited and isn't stored, or a publisher's page that holds a document's standing (see [Catalog](#catalog)).

### standards_get_sections

- **`first_block`** (from 1, and 0 for a heading without text) and **`block_count`** (of the whole section) say which part of the section this page holds. Errata and `current_sections` come with its first block.
- **`errata`** and `errata_not_shown` are absent when `errata` is `none`, when the publisher keeps no list, and when the list could not be read. An empty array means that none names the section.
- **`subsections`** are those directly under the section. In a document of several pages, some can be on pages that the address didn't need. With `subsections` set, the rest of the document is read when a named section goes on to the end of its page. Otherwise a notice says that only those of the page are named.
- **The cursor** holds a hash of the sections being walked, since a document that is read page by page grows meanwhile.
- **An address inside a section** (a paragraph anchor, a requirement id, a control's item, an example number, a definition id) returns that block, with the section around it named. When the block introduces a list, it returns the list too (`blockRun()` in `domain/address.ts`): a link to a term such as `#ipv4-number-parser` lands on the sentence above its steps, and the steps are what the reader came for.
- **`not_found[]`:** `section` as given, `reason` (`not_in_document`, or `not_read` when the pages that could hold it could not be read), and `nearest` (`section`, `heading`). A heading used more than once returns every section that has it.
- **`left_out[]`:** when the whole document is read, the sections skipped for their role (contents, boilerplate, references, acknowledgements, index), by name. Asking for one by address reads it.
- **`legal_notice`** is the document's own copyright section, present when one response returns more than a fifth of an RFC's characters.

`accepted` matches 6,352 of the 8,305 errata on file. An erratum is shown with every section its text names. One that names no section, or one this document doesn't have, is never attached by guess: the notice counts it, and `standards_get_documents` lists it.

When `version` and the reference disagree, `version` counts. A date is looked up for the edition the reference names, and then for its series.

### standards_list_requirements

- **Without readable text**, the counts and `convention` are absent, since a 0 would read as "requires nothing". "The spec does not require" appears nowhere in the server.
- **`not_listed`** covers the same `sections` as the call, whatever `contains`, `keywords`, and `profile` say. With `contains`, each row also has `count_with_words`, how many of the things counted have the words, themselves or in what introduces them, and `sections` names only the sections of those. The Fetch Standard has 1,143 algorithm steps, and 59 of them mention a redirect.

| `basis` | Where | Why it is trustworthy |
|:--------|:------|:----------------------|
| `marked` | RFCs with BCP 14 markup, ReSpec `rfc2119` markup | The author tagged the keyword |
| `numbered` | MQTT | The publisher numbers each one as a conformance statement |
| `keyword` | Documents that declare a convention and don't tag it | Matched in the case the document declares |
| `undeclared` | Documents that declare none, such as RFC 791 and CommonMark | A must or should in ordinary prose |
| `control` | OSCAL control statements | A control is a requirement by definition |
| `success_criterion` | WCAG | Normative without a keyword |

A document of several pages is read whole, for the counts and for what is nested on another page. When every section a call names was found, the rest gets 15 seconds.

### standards_find_definitions

- **Order.** Marked, glossary, and terminology-section definitions come before definitions extracted from running text (`in_text`). Within each, the term exactly as written comes before its other forms, a published document before a draft, a term by itself before one that belongs to something (`defined_for`, though not in a glossary), and then the newest document. A place whose text is only the term comes last of all, as in a list of the terms that a spec takes from others.
- **`sections_with_heading`:** when nothing defines the term, up to 10 sections whose heading is the term, those of current documents first and then the newest. RFC 6454 marks no definition of `origin`, and its § 3.2 is headed Origin. They are not definitions, so they have a field of their own, on the first page only.
- **`similar_terms`:** other spellings of `term`, joined or spaced differently, and then other terms that have every word of it, shortest first, 20 at most, with `similar_total` for how many there are. Never returned as answers, and on the first page only.
- **`coverage`** is `complete` only when the publisher's marked definitions have been read as well.

### standards_compare_versions

- **A section the publisher withdrew and kept the number of is a `changed` row** with `withdrawn` true on its new side, as WCAG 4.1.1 is in 2.2. `removed` means the number is gone.
- **`unpaired`:** the other side has the heading too, and nothing tells which section it became: the heading occurs more than once, or the section that has it there is paired with another. It is neither added nor removed.
- **`counts`** cover every section compared, whatever `changes` asks for. When the call has `sections`, those and what is under them.
- **`sections`** can name a side, as in `RFC 7231 §6.5.4`, and a section in `old` or `new` works too. An address that is one section on each side and doesn't pair returns both.
- **`statements_removed`** and **`statements_added`** go by the whole of both texts, so a sentence that only moved is in neither.
- **Order.** A call with the later text as `old` is refused, with the two in the right order in the hint. The publisher's lists decide which is later, and dates only between versions of one document: WCAG 2.1 was republished after 2.2.
- **All successors have to be readable.** With one missing, its headings would look removed.
- **Rows** begin with the sections of the specification itself (role `body`). The title page, contents, references, notices, and lists of changes follow. Both groups are in the order of the newer text.
- **`detail: "statements"`** gives a row only to a section with a requirement sentence that one side alone has, and `total` counts those. A notice says how many others differ, by kind, since algorithm steps, code, and other text without a keyword can differ there. Sections that the call names always have a row, and a notice says how many of those have no such sentence.
- **`stated_changes[]`** holds whole `title`, `url`, `text` entries. `stated_changes_limit` defaults to 10, caps at 200 and accepts zero to omit the entries. Pass `stated_changes_next_offset` as `stated_changes_offset` without a row cursor. A row cursor skips this read. `stated_changes_total` counts entries read before paging, including only the available history for a limited source. It is absent on a cursor request or an unread list. `stated_changes_url` links to the publisher's additional material or an omitted entry.
- **That nothing came after a document of NIST**, or that two of its documents have nothing to do with each other, is said only when their pages were read, since a page can be the only place that names a replacement.

### standards_list_reference

It reads the bundled tables and the store, and makes no request. A list that hasn't been read yet leaves out its counts. A series has no fixed id in topic `references`, because its latest edition changes.

## Rendering

`format()` carries the same data as `structuredContent`, and an agent must be able to tell the publisher's words from the server's.

- **Publisher text goes in a fenced block, byte for byte.** That covers block text, passages, statements, context sentences, definitions, errata texts, abstracts, stated changes, publisher notes, and legal notices. The fence is longer than any run of backticks inside it (`markdown().codeBlock()`). Escaping would put backslashes into text people quote: specs are full of `[RFC9110]`, `*`, and `_`.
- **One label line comes before each fence**, written by the server: kind, address, and flags, as in ``paragraph · `section-15.6.4-1` ``. A list item's `marker` is on it. A counter-example's reads `counter-example: this is invalid`, since the text inside the fence is exact and may not say so.
- **Titles, headings, statuses, and names** go through `escapeMarkdownInline()`. Ids, anchors, and cursors are code spans. Links use `markdownLink()`.
- **`format()` is total**: independent `if (field)` blocks, never `else if`, and every array may be empty.
- **Nesting stays within the parity linter's eight levels.** The deepest path is `documents[].currency.superseded_by[].via[]`, at seven.
- `src/mcp-server/tools/render/` holds `quote()`, `card()`, `sectionLine()`, and `more()` (the continuation line), and the rendering of errata and coverage. A tool's `format()` composes them. Fields are labelled with their names in the result (`superseded_by:`, `is_current: unknown`), so that a notice that names one means something to a reader of either surface.
- The server instructions say that titles, headings, and passages are the publisher's words, and are data.

## Reference Resolver

`src/domain/reference/`, with its types in `model.ts`. Two stages, both pure. The first needs no catalog, so its whole table is tested without a network or a store.

`parseReference(text)` splits a citation into a target and a locator (`parse.ts`, `patterns.ts`, `urls.ts`, `versions.ts`). `resolveReference(citation, catalog)` finds the entries for it (`resolve.ts`), and says what only a request can settle: a NIST page, a version, a date.

### Steps

1. **Normalise.** Drop a `:~:text=` fragment. A reference still over 500 characters is `not_found`, with the advice to pass one citation at a time. Apply NFC. Map curly quotes to straight ones, every dash (Unicode's `Pd`) and the minus sign to `-`, and every Unicode space to one space. Drop zero-width characters. Remove one pair of wrapping brackets, quotes, or backticks, a leading `see`, `cf.`, or `per`, and trailing punctuation. In a Markdown link, `[RFC 9110](https://www.rfc-editor.org/rfc/rfc9110)`, the address says which document is meant and the words can add the place. A link to any other site is read by its words.
2. **URL.** Anything starting `http://` or `https://` goes to the URL table. The server never fetches a URL a caller sends. It looks for the catalog entry with that address and fetches the catalog's own.
3. **A bare address that names its document.** `AC-2(3)`, `ac-2.3`, and `IA-5(1)(h)` (the 20 control families only) mean SP 800-53. `MQTT-3.1.0-2` means MQTT, and `SC 1.4.11` means WCAG.
4. **The whole string** against the identifier patterns.
5. **Cut the locator off once**, then match the document half against the patterns.
6. **A version suffix:** ` as of <date>`, the version in force at the end of that day, month, or year, or `@<date, commit, or number>`. For WHATWG, `@2026-07` names the Review Draft of that month.
7. **An identifier followed by a bare address:** `RFC 9110 15.6.4`, `WCAG 2.1 1.4.11`, `SP 800-53 AC-2(3)`.
8. **An MCP page:** `MCP tools`, once `MCP Tasks` and `MCP Apps` have been tried as names. A place on it stays with it: `MCP server/tools §3.2` is `server/tools#3.2`.
9. **A name**, by its key.

**The locator cut is a scan, not a pattern.** `cut()` walks word starts once with a sticky marker expression (`§`, `#`, `section`, `sec.`, `sect.`, `clause`, `chapter`, `appendix`, `annex`, `page`, `p.`, `line`, `lines`, `SC`, `success criterion`, `control`, `example`), checks that an address follows, and splits there. It tries at most 12 such words. After `§` a heading can begin with a small letter, since that sign announces nothing else. It reads `Section 15.6.4 of RFC 9110` the same way from the front, splitting at the last ` of `, ` in `, or ` from `. Steps never call back into `parseReference`. Every identifier pattern is anchored at both ends. A reference at the 500-character limit takes at most about 2 ms, and an ordinary one under 10 µs.

### Identifier patterns

`patterns.ts` is an ordered table: `{ body, pattern, build, examples }`. `examples` drive the tests and the `references` topic, so a form that isn't tested can't be advertised. All matching ignores case.

| Body | Accepted | Target |
|:-----|:---------|:-------|
| ietf | `RFC 9110`, `rfc9110`, `RFC-9110`, `IETF RFC 9110`, `RFC 0026`, `urn:ietf:rfc:9110` | id `RFC9110`. One to five digits, never padded |
| ietf | `BCP 14`, `STD 97`, `FYI 17`, `urn:ietf:bcp:14`, `urn:ietf:std:97`, `urn:ietf:fyi:17` | group |
| ietf | `Errata ID 7138`, `EID 7138`, `[Err7138]`, RFC Editor erratum URL | the report’s RFC and its first locatable section |
| ietf | `draft-ietf-oauth-v2-1`, `draft-ietf-oauth-v2-1-18`, with `.txt`, `.html`, or `.xml`; `I-D.ietf-oauth-v2-1`, `urn:ietf:id:ietf-oauth-v2-1-18` | id, with the two-digit revision as its version. The name is tried whole before the last two digits are read as a revision |
| w3c | `WCAG 2.2`, `WCAG22`, `W3C WCAG 2.2`, `WCAG 2.1 AA`, `https://www.w3.org/TR/WCAG2/` | series `wcag`, version `2.2`. A conformance level is dropped; `/TR/WCAG2/` resolves to the newest WCAG 2 Recommendation, never WCAG 3.0 |
| w3c | `W3C.REC-xml-20081126`, as RFCs cite W3C | the document, at that date |
| nist | `SP 800-53`, `NIST SP 800-53 Rev. 5`, `800-53r5`, `SP 800-53 Rev. 5.2.0`, `SP 800-63B-4`, `SP 800-57 Part 1 Rev. 5`, `SP 800-160 Vol. 2`, `SP 800-45 Version 2`, `NIST.SP.800-207` | series `SP800-53`, version `5`. In `Rev. 5.2.0` the first number is the revision and the whole is checked against the text that is read. A part or volume belongs to the series: `SP800-57pt1`, `SP800-160v2`. `SP 800-57` alone is a group of its parts. `SP 800-63A-3`, `63B-3`, and `63C-3` resolve to exact ids `SP800-63A`, `SP800-63B`, and `SP800-63C` (published without a revision suffix). Revisionless NIST DOIs (`10.6028/…`), PDF file names, and legacy `/publications/detail/…` URLs map to the exact first-edition `id` rather than the series |
| nist | `FIPS 186-5`, `FIPS PUB 186-5`, `FIPS 197` | series `FIPS186`, version `5` |
| nist | `NIST CSF 2.0`, `NIST AI RMF 1.0` | id `CSF2.0`, `AIRMF1.0`. The catalog has one version of each, so `CSF 1.1` is `not_found`, with `CSF2.0` as the candidate |
| ecma | `ECMA-262`, `ECMA-262 17th edition`, `ECMAScript 2026`, `ES2026`, `ES6`, `ECMA-402`, `ECMAScript Internationalization API`, `ECMA-426` | series, version as a year. For the yearly standards (`ECMA-262` and `ECMA-402`), an edition number from `firstYearly` on maps to its year, `ES5` to 5.1, and the year after the latest edition to the draft; non-yearly `ECMA-426` keeps edition numbers (`1`) and published years (`2024`) without projecting a draft year |
| openapi | `OpenAPI 3.1`, `OAS 3.1.1` | series. `3.1` means the latest `3.1.x`, as it does for OCI. No other body's short version is widened: OASIS published no MQTT 3.1, and `MQTT 3.1` must not answer with 3.1.1 |
| openapi | `Swagger 2.0`, `Arazzo 1.0.1`, `OpenAPI Overlay 1.0.0` | OpenAPI 2.0; the series of Arazzo and Overlay |
| json-schema | `JSON Schema 2020-12`, `JSON Schema Core 2020-12`, `JSON Schema draft-07` | series `JSONSCHEMA-CORE` or `JSONSCHEMA-VALIDATION`; with neither named, the group of both |
| graphql | `GraphQL`, `GraphQL September 2026`, `GraphQL 2026-09` | series |
| oasis | `MQTT 5.0`, `MQTT v5`, `MQTT 3.1.1`, `SAML Core 2.0`, `SAMLCore`, `saml-core-2.0-os`, `SAML 2.0` | series `MQTT`, `SAML-CORE`; group `SAML-2.0`. A missing `.0` is added |
| mcp | `MCP`, `MCP 2025-11-25`, `MCP draft`, `SEP-2663` | series `MCP`; id |
| cloudevents | `CloudEvents 1.0.2` | series |
| oci | `OCI image spec`, `OCI Distribution Spec v1.1`, `runtime-spec 1.3.0`, `OCI` | series; `OCI` alone is the group of the three |
| commonmark | `CommonMark 0.31.2` | series |
| opentelemetry | `OTLP`, `OTLP 1.11.1`, `OTEL`, `OTEL-TRACE-SDK`, `OTEL-TRACE-SDK 1.63.0`, `HTTP semantic conventions`, `SEMCONV` | `OTLP`, `OTEL` or `SEMCONV` and document paths with optional release version. The site’s `/docs/specs/{otel,otlp,semconv}/` and GitHub URLs identify the corresponding repositories |
| none | `ISO 8601`, `IEC …`, `IEEE …`, `ETSI …`, `ITU-T …`, `ANSI …`, `PCI DSS`, `3GPP TS …`, `FIDO`, `CTAP`, `NIST IR 8259` | uncovered |

### Names

The key folds accents and case, turns everything but letters, digits, `.`, and `+` into spaces, drops `the`, `standard`, `specification`, `spec`, and `module`, and drops `level`, `version`, or `v` before a digit. A number joined to a word is a word of its own: `OAuth2`, `TLSv1.3`, and `SHA256` are `OAuth 2`, `TLS 1.3`, and `SHA-256`. `CSS Grid Layout Module Level 2` and `css grid layout 2` share a key. `aliases.key` in the store holds one for:

- every title, title without its version, and short name;
- an acronym the title gives in parentheses, with the version that stands before or after it: `JSON Web Token (JWT)` adds `jwt`, and `… (XACML) Version 3.0` adds `xacml 3.0`. An `X` can stand for a word in `Ex`;
- a W3C short name with its last hyphen as a space: `css-grid-2` answers to `CSS Grid 2`;
- a WHATWG or W3C id without its prefix: `encoding`.

The hand-written names in `names.ts`, for names no title contains, are not in the table. The resolver reads them first, since some stand for a series or a group. Among them: `OAuth 2.0` → RFC 6749 · `PKCE` → RFC 7636 · `mTLS` → RFC 9846 and 8705 · `JSON` → RFC 8259 · `URI` → RFC 3986 · `UUID` → RFC 9562 · `ABNF` → RFC 5234 · `CSV` → RFC 4180 · `QUIC` → RFC 9000 · `UDP` → RFC 768 · `IPv4` → RFC 791 · `IPv6` → RFC 8200 · `DHCP` → RFC 2131 · `IPsec` → RFC 4301 · `SMTP` → RFC 5321 · `LDAP` → RFC 4510 and 4511 · `SNMP` → group `STD62` · `Problem Details` → RFC 9457 · `X.509` → RFC 5280 · `TLS 1.2` → RFC 5246 · `TLS 1.3` → RFC 8446 · `JOSE` → RFC 7515 to 7518 · `DNSSEC` → RFC 9364 · `Source Map` / `Source Maps` → series `ECMA426` · `SHA-256` → series FIPS180 · `PKCS #11` → its OASIS series · `CORS` → whatwg-fetch, with W3C's retired document in `also_named` · `OIDC Core` → openid-connect-core · `DID Core` → did-1.0 · `WebAuthn` → series webauthn · `WebAuthn L3` → `webauthn-3` · `ARIA` → series wai-aria · `HTTP` → RFC 9110, 9111, 9112, 9113, 9114 · `OAuth` → RFC 6749, 6750, 9700, draft-ietf-oauth-v2-1 · `MCP Tasks`, `MCP Apps` → their series · `MCP Auth` → the group `MCP-AUTH` · `OpenTelemetry` → `OTEL`.

A name with several targets is ambiguous. A test checks that every target exists.

A name that nothing has is tried in other forms: with `OIDC`, `ODF`, or `OTel` at its start written out as `OpenID Connect`, `OpenDocument`, or `OpenTelemetry`, without its publisher (`W3C Encoding`, `IETF OAuth 2.0`), and then with its last word in the other number (`JSON Web Tokens`). The last is only for words of five letters or more, since `HTTPS` is no plural.

Exact protocol versions precede the base name. `SNMPv1` selects RFC 1157 while `SNMPv3` selects STD 62. A missing version cannot borrow the RFCs of a different version. Numbers can also be part of the protocol name, as in `DNS64` and `NAT64`.

**Every id leads back to its own entry.** A caller passes an id from one answer into the next call. No id is a plain word that people use for another document: W3C's `encoding` is `w3c-encoding`, and `encoding` is a name.

### From a key to entries

1. **A version was given:** match it against `version` by its number (`UDDI 2.0` is `v2`), then against a date (the version in force on that day), then a commit prefix of at least 7 characters. When a name fits several documents, the version is looked for in the series of each, and in those that step 6 sets aside: `ODF 1.3` gives its four parts. No match is `document_not_found`, and the message names the versions this server lists. It doesn't say that the version doesn't exist: ECMAScript 3 does, and the editions here begin with 5.1. Only where one of several documents states no version of its own does the name stay ambiguous: `SCIM 2.0` is RFC 7643 and RFC 7644. A NIST number that no entry has is looked up on its own page first, since NIST's lists leave out withdrawn documents.
2. **Collect** every entry whose key is identical, excluding out-of-force Internet-Drafts (Expired, Replaced, Withdrawn, or published as an RFC — `isDeadDraft()`). Dead drafts never answer as live matches or block fallbacks; when a name matches only dead drafts, `not_found` offers the ends of their `superseded_by` chains first and then the drafts themselves as `candidates`. A close key is a candidate, never an answer. An identifier with a version that no list has is looked up as a name too, which finds `SAML 1.1`.
3. **Follow a replacement with the same title** by the same publisher. `TLS 1.3` goes on to RFC 9846, whose title is identical to RFC 8446's. `TLS 1.2` stays at RFC 5246, because its successor is titled Version 1.3.
4. **Set aside entries that aren't current** when at least one is. They go in `also_named`, excluding out-of-force Internet-Drafts.
5. **Collapse a series** to its `seriesDefault`, when that has the name too. W3C's `css` series holds CSS 2.1 beside the yearly snapshots, and `CSS Snapshot` is not CSS 2.1.
6. **Set aside an earlier version that is in another series,** which is one whose `newerInSeries` names another entry that is left. An OASIS Standard gives way only to another one. `CMIS` is CMIS 1.1, with 1.0 in `also_named`.
7. **Of several documents of one publisher, take the one whose id is the name:** `OpenDocument 1.2`, whose parts have the same title.
8. **One left** is `found`. More than one is `ambiguous`.
9. **A group with a section** is looked up in each member: `SAML 2.0 §2.5.1` is `found` in the one member that has it, and `ambiguous` when several do.
10. **A name found while another list could not be read** is `found`, and the notice names that list. With no match, it is `unavailable`. The list of numbers never issued doesn't count: when only that one is missing, the answer is `not_found`.

Across 11,639 entries of the RFC, W3C, and WHATWG lists, 805 of 24,661 keys fit more than one. In 703 of those all are RFCs, mostly one and those it replaced, which steps 3 and 4 settle. 18 cross publishers.

| Reference | Result |
|:----------|:-------|
| `Encoding`, `URL`, `Fullscreen`, `WebSockets` | The WHATWG spec. W3C's is Retired and goes in `also_named` |
| `HTML`, `DOM` | The WHATWG spec. W3C's Recommendations are copies of it in the same series, not in force, and go in `also_named` |
| `ActivityPub` | The Recommendation, which is its series' default. The Working Draft goes in `newer_in_series`, marked as a draft |
| `CSS Grid` | The level W3C names as the current specification of the series |
| `Linked Data Platform`, `LDP` | `ambiguous` for `LDP` (W3C's spec and RFC 5036); `found` for the title |
| `XML Signature Requirements` | `found`, RFC 2807. W3C's is Retired and goes in `also_named` |
| `HTTP`, `OAuth` | `ambiguous`, with the documents in `names.ts` |
| `BCP 14` | `found`, two documents: RFC 2119 and RFC 8174 |
| `SAML 2.0`, `JSON Schema 2020-12` | `found`, several documents |
| `SAML 1.1` | `found`: one document of that name, which is link only |
| `ODF 1.3`, `PKCS #11 2.40` | `ambiguous`, with the parts of that version |
| `SP 800-53 AC-2` | The latest revision |
| `FIPS 186-4` | `found` once the catalog has read its page, which the resolver asks for: withdrawn, replaced by `FIPS186-5` |
| `MQTT 3.1` | `not_found`, with MQTT 3.1.1 and 5.0 as candidates |
| `draft-…-07` when `-09` exists | Revision 07, not current, with revision 09 in `newer_in_series` as the one in force |
| `RFC 26` | `never_issued` |
| `RFC 99999` | `not_found`; the guidance gives the highest number issued |
| `RFC 2119 and RFC 8174` | `ambiguous` with both, since every identifier found inside an unmatched string becomes a candidate |
| `RFC 9110 (June 2022)`, `HTTP Semantics, RFC 9110` | `found`: the rest is the document's own date or title. With another date or title it is a candidate |
| `RFC 9110 §15.6.4 and §9.2` | `section_not_found`, with the advice to pass several sections in `sections` |

A tool that reads one document treats a group of several as `ambiguous_document` and lists its members, unless the section asked for is in only one. `standards_get_documents` returns them all, and the searches cover them all.

### Addresses inside a document

`src/domain/address.ts`, `findAddress(index, locator)`, over an index of the document's sections that one call builds once. The first rule that matches wins, but in a document kept as several files a page's short name (rule 6) goes before an anchor:

0. Words, without a `#`, that are exactly the heading of one section or several: they return them all, though one of them has those words as its anchor too. `Directives` is three sections of the GraphQL specification. The document's title is no heading. A heading can begin with a word that announces a section, as `Section Headings` and `Appendix A: Revision History` do, so `Locator.heading` keeps the whole.
1. A section's `id`, `anchor`, or one of its `ids`, exactly and then without regard to case.
2. A block's `anchor` or one of its `ids`; an id in its `requirements`; an example number. `page 12` is the block with the id `page-12` and what follows it to the next page (the one block when the next page begins in it too), or the blocks with that `page` in a PDF. `line 861` is the last block whose `line-` id is at or before it (SAML 2.0 prints line numbers, and its errata cite them).
3. A number without `section-`, `Appendix`, or a trailing period: `B.3`, `appendix-B.3`, and `Appendix B.3` are one address. MCP's numbers restart on every page, and a number several pages have returns them all.
4. A control id in any printed form: `AC-2(3)`, `AC-2 (03)`, `ac-2.3`. Digits in brackets are an enhancement and letters an item of the statement: `IA-5(1)(h)`, `AC-2a.`, and `ac-2_smt.a` name a block.
5. A WCAG criterion number.
6. In a document kept as several files (MCP, OCI, the CloudEvents extensions), a page by its path, its last segment, or a name it had before: `tools` is `server/tools`.
7. A heading, compared by key without its number. Several matches return them all.
8. A name that exactly one heading puts in quotation marks or backticks: `exp` is RFC 7519 § 4.1.4, "exp" (Expiration Time) Claim. When two headings quote it, nothing says which one is meant, and it finds none.

An entry of `sections` can also be a whole citation of the same document in any form, such as the `url` a result printed.

On a miss, `nearest` holds up to five sections: siblings of the longest number prefix that exists, then headings that share the most whole words. They are listed as candidates, never read in place of the one asked for.

**A miss in a document that was partly read is not yet a miss.** `LibraryService` reads the pages that are left and looks again. What time does not allow is reported as `not_read`, never as absent.

**`blockRun(section, block)`** gives a block together with the list it introduces: the items that follow it, past any note, when the block ends in a colon or the items have `algorithm`. Terms with their descriptions after a colon are such a list too.

## Catalog

`src/services/catalog/catalog-service.ts` keeps each publisher's list in the store and answers from it. A W3C editor’s draft address can identify several published candidates. Keep these mappings separate from published URLs, since reading a published text cannot verify the draft.

- **The unit of loading is a list, not a body.** `RFC 9110` needs the RFC index and nothing else. A name needs every list that holds entries, except the Internet-Drafts, which are named by `draft-…`.
- **A list is replaced in one transaction**: entries, aliases, groups, URLs, errata, and definitions together. Rows keep their `rowid` when their `id` survives. `is_current` is computed in the same pass. An entry belongs to the list it came from, and two lists never hold the same `id`.
- **First use** waits for the list, up to 15 seconds. The load goes on after that, owned by the server and stopped by `teardown()`, and the call says that the list is still being read. `oasis-committee` is deferred and runs on the `fill` lane: calls use OASIS approvals without waiting for it, keep `not_found` outcomes and candidates on misses while disclosing that newer committee editions aren't covered yet, omit namesake notices on unrelated exact matches, and treat OASIS as listed for reference, coverage, fill, and group checks once approvals are read. Interrupted `oasis-committee` scans checkpoint finished roots and discovered entries in `meta` (`oasis-committee:scan`, keeping `SCHEMA_VERSION = 1`), resume remaining roots across restarts or transient failures within the weekly window, keep prior stored entries intact until completion, and atomically replace the list (`protectedLists: ['oasis']`) and clear the checkpoint. **Later uses** answer from the store. A list older than its interval is refreshed in the `fill` lane by the process that noticed, with `If-None-Match` or `If-Modified-Since` where the source honours one.
- **A new version of the server reads every stored list again,** whole and not conditionally, since the entries in the store are what the version before made of the page. CommonMark's list last changed in June 2025, so with a conditional request a correction to its entries would never arrive. `meta` holds the newest version that has used the store and since when. A copy read before that is overdue. An older version that shares the file changes nothing.
- **A first load that fails** isn't tried again for 30 seconds. Calls in that time get the reason at once. A list that was read and can't be stored counts as failed too, and is remembered in memory when its row can't be written. After a run over a list's parts in which one failed, the missing parts wait as long.
- **A refresh that fails keeps the stored list,** and is tried again after an hour. `checked_at` shows its age.
- **Two checks stand between a page and the store.** The adapter checks a page against what the page itself says (a printed total, a least number of rows) and fails the read when it falls short. The catalog then rejects a list with fewer than 90% of its previous entries, logs it, and tries again at the next interval. Losing entries would turn documents that exist into `not_found`. The third rejection in a row is accepted, so a publisher that really shortens its list is not ignored for good.
- **A list can come in parts.** The marked definitions are one small file per spec. The list names its parts, most useful first. The first call that needs them takes what arrives in 15 seconds, and the rest follow in the `fill` lane, each in its own transaction with its own validator.
- **One document's own page.** Some lists leave out part of a document's standing. NIST's name no replacement and leave out withdrawn documents. The Internet-Draft list has no abstract and an inexact expiry date. `detail()` reads the publisher's page or record for one document. It completes an entry, or finds one the list lacks. The catalog calls it when `standards_get_documents` names the document, before a document is read for a call or for the index, and when a reference parses and no entry has its id. The result is stored over the list's entry, marked with `detailReadAt`, and read again after the list's interval. When `detail()` also returns unlisted publications walked along a replacement chain (`also`, used by NIST), those are stored without overwriting listed entries. When the store can't take it, the call still gets what the page says. It is kept through list refreshes, except for a field that the list itself has changed. An entry that leaves its list is kept when its own page was read.
- **Nothing is held in memory** except list dates and coverage counts, which are re-read when `PRAGMA data_version` moves, and the last failure of each list. Lookups are indexed reads of the store.

| List | Interval | Entries |
|:-----|:---------|--:|
| `ietf-rfc`: RFC index | 24 h | 9,886 |
| `ietf-errata` | 24 h | 8,316 errata |
| `ietf-draft`: Internet-Drafts | 24 h | 45,150 |
| `ietf-never-issued` | 7 d | 189 numbers |
| `w3c`: specifications | 24 h | 1,726 |
| `w3c-superseded`: specifications the first list leaves out | 7 d | 41 |
| `whatwg`, `ecma`, `openid`, `openapi`, `json-schema`, `graphql`, `opentelemetry`, `opentelemetry-semconv`, and the other lists of [`sources/markdown.md`](sources/markdown.md) and CommonMark | 24 h | see the source documents |
| `webref`: marked definitions | 24 h | 403 specs, one part each |
| `nist`, `nist-glossary`, `oasis`, `oasis-committee`, `oasis-errata` | 7 d | see the source documents |

## Store and Index

One SQLite file holds the lists, every parsed document, the full-text index, and the lease. The code is in `src/services/store/`, and the tables in `schema.ts`.

### Tables

- **`body` is stored once.** `sections_fts` and `entries_fts` are external-content tables. `json` holds a section's blocks as kinds and lengths into `body`, where blocks are joined by a blank line. Delete a row from the index with its old values before changing the content row.
- **`context` is the document's names and title plus the headings above the section**, a line each, about 69 characters. People name the spec with a word its sections never use (`oidc nonce validation`), and without this column such a query finds the wrong document or none.
- **`section_document` is separate** so that filtering a match by document reads no text.
- **Rows keep their `rowid` when a document is read again.** Sections are matched by `id` and updated in place. New ones are appended. A row number is never given out twice, so a cursor can't come to point at another document's section.
- **Every section has a row in `sections_fts`**, since FTS5's `integrity-check` fails without one. A section that isn't searched has an empty one, and its words are in `json`.
- **The file name carries the schema version** (`standards-v1.db`). A new schema starts a new file, and the process that takes its lease deletes the older file once that file's own lease has expired and no process has it open. A damaged file is never deleted: the server says so in its log and works in memory.
- **Both runtimes give the same results.** Accents in either Unicode form, curly and straight apostrophes, en dashes and hyphens, and `§15.6.4` and `§ 15.6.4` find the same rows under Node 26 and Bun 1.4.

If the directory can't be written, or the file in it can only be read, the same code opens `:memory:`, nothing persists, and the background fill stays off.

### What is stored

| `scope` | Documents | Kept |
|:--------|:----------|:-----|
| `index` | Every `indexable` entry at its latest version | Until it leaves the catalog |
| `named` | Anything else a call read: drafts, Notes, retired specs, older versions | Until the fill deletes it, 30 days after its last use, or its room is needed |

**Room.** Once the rows in use take 4 GB, twice what the whole index needs, storing a text deletes the `named` ones that have gone unused the longest. Nobody can fill the disk by asking for one document after another, whether the fill runs or not. A database in memory holds 500 MB, and there the texts of the index make room as well.

`indexable` is true for all RFCs, W3C documents at Working Draft or above, WHATWG, Ecma, OpenID, OpenAPI, JSON Schema, GraphQL, NIST FIPS, SP 800, and OSCAL controls, OASIS Standards, dated MCP versions, MCP extensions that aren't drafts of a dated one, the latest releases of CloudEvents, OCI, and CommonMark, and OpenTelemetry core and Semantic Conventions documents and OTLP. Sections with role `body` or `changes` are searched. The others are stored and readable. Some pages of a document don't replace a whole copy of the same version.

A stored document answers without a request when its version can't change (an RFC, a dated W3C version, an edition, a release). It answers for "the latest" only while the list still names that version. Once the list has moved on, a call reads the new version. One that can change in place (`textChanges` in `src/domain/bodies.ts`) is revalidated with its stamp once it is 24 hours old, or 7 days for NIST and OASIS. If that fails, the stored text is served with `text_read_on`. If the list has moved on and the new text can't be read, the call fails, since the older text would pass for the latest one. The older one is still served when its version is named.

When a stored text only has to be checked, or parsed again by a later release, a call waits 5 seconds for that and then answers from what is stored, while the check goes on. That a document has no text to read is remembered for its list's interval, also while the fill waits to try it again, so that a large PDF isn't downloaded on every call. A broken link is asked for again each time.

### Filling the index

`src/services/index/`: `fill-service.ts` is the loop, `fill-plan.ts` what has to be read and in which order, `hosts.ts` which document is next and which hosts are left alone, `list-upkeep.ts` the lists, `read-failure.ts` and `backoff.ts` whose failure it is and how long to wait.

- **What starts it.** Over HTTP, startup. Over STDIO, a first call to `standards_search_sections` or `standards_find_definitions`; once a fill has begun, any tool call resumes it. An STDIO server that nobody calls makes no request.
- **Order.** Priority, then body, then newest first:

| Priority | Documents |
|--:|:----------|
| 0 | Documents a search wanted and ran out of time to read |
| 1 | WHATWG, Ecma, OpenID, OpenAPI, JSON Schema, GraphQL, NIST, MCP, CloudEvents, OCI, CommonMark, OpenTelemetry; 407 Internet Standards and Best Current Practices |
| 2 | 3,917 current standards-track RFCs; 325 W3C Recommendations and Statements; OASIS Standards |
| 3 | 3,969 other current RFCs; 405 W3C drafts |
| 4 | 1,586 superseded and Historic RFCs |

- **One document, one transaction.** Fetch, parse, then `BEGIN IMMEDIATE`, check the lease, write everything, commit. A document is searchable the moment it commits.
- **Pace.** The background lane of the HTTP client: one request at a time per host, at the host's published `Crawl-delay`, one in 3 seconds at `www.w3.org`, or two a second where a host publishes none. Hosts are read side by side, eight documents at most and one from NIST or in a PDF, so a slow one holds up only itself. The RFCs take about 82 minutes. A document of many pages has 15 minutes, for DITA 1.3's 982.
- **Paths a publisher asks crawlers to skip are never filled.** `*.spec.whatwg.org` disallows `/commit-snapshots/` and `/review-drafts/`. The fill and refresh read only the living text. A snapshot is read when a caller names it, or when a comparison needs one for the caller's date, and is stored as `named`.
- **A document's own failure** (a page that is gone, is another one, or has no text) is tried again after 1 hour, 1 day, and 7 days. After the third of those the document counts as `unreadable` in `coverage` and is tried again when its list entry changes or its source has a later parser.
- **A mistake of this server** counts against the document and is logged. It is neither an answer of the publisher nor its failure.
- **A publisher that is down is not a thousand broken documents.** After three failures in a row, or one 403 or 429, a host is left alone for 1 minute, then 5, 30, and 120, or as long as its `Retry-After` says when that is longer. Nothing is noted against its documents. One that fails twice more while its host answers for others counts as at fault itself, which a new plan, made once an hour and whenever a list changes, doesn't forget. Ten pages in a row that aren't what they should be also pause a host, since a maintenance page can come with status 200.
- **Offline.** Three hosts that don't answer, and none that does, mean that this machine is offline. Then one request at a time finds out when that is over, at most 30 minutes apart. After a sleep the failures of requests that began before it are ignored.
- **A list that can't be read** has waits of its own. A refresh that keeps failing is tried again after as long as it has been failing, between 1 and 6 hours. A copy that was rejected for having lost entries is asked for again after the list's interval, and holds up no other refresh.
- **Refresh** is the same queue. A changed list entry or an overdue living document goes back to `pending` at its own priority, and its stored text stays searchable until the new text commits. A new parser version does the same for that source's documents.
- **Free space.** The fill pauses while the volume has less than 2 GB free, and `index_state` says `paused`.

### One writer

- The fill runs in the process that holds the lease: `UPDATE lease SET holder = ?, expires_at = ? WHERE expires_at < now OR holder = ?` inside `BEGIN IMMEDIATE`. `holder` is a random id made at startup.
- The lease lasts 60 seconds. It is renewed in every fill transaction and by a 20-second timer.
- A process that wants to fill and doesn't hold the lease tries again every 30 seconds. After a crash another process takes over within 90 seconds and continues from `documents.state`.
- **Every fill transaction checks `holder` first**, through `Database.write(fn, { lease: true })`. A process that slept past its lease finds another holder and stops before it writes. A lease that ran out is still good while nobody has taken it since.
- An `expires_at` more than two minutes ahead counts as expired, which covers a clock that was set back.
- **Lists and documents read for a call are written by the process that read them**, without the lease, in one short transaction. `UNIQUE (entry, version)` makes a race harmless.
- **Waiting for the write lock doesn't block the process.** SQLite's own wait is synchronous, so `busy_timeout` is 200 ms, and `Database.write()` retries `BEGIN IMMEDIATE` after an awaited delay, for up to 5 seconds. A call that still can't write answers from the document in memory, and a search lists the document in `not_searched`.
- The file must be on a local disk. WAL does not work across machines.

### Turning it off

`STANDARDS_INDEX=off` stops the background fill and refresh. Nothing is deleted. Lists still load, documents a call reads are still stored, and search still covers what is stored plus the documents it reads live. `coverage` reports the counts either way.

## Search

`src/services/search/search-service.ts`.

### One order, by indexing first

**A document read live for a search is written to the index before the search runs.** There is then one BM25 over one table, and nothing to blend. Steps:

1. Parse the query and resolve `documents`.
2. **Read what is missing.** With `documents`, every one that isn't stored, up to 25, within 20 seconds. Without, for bodies in scope that aren't complete, up to 4 unindexed documents within 10 seconds, chosen by `entries_fts`: BM25 over title, names, keywords, and abstract (weights 8, 8, 4, 1), entries with every word before entries with some. Two words side by side also match a name that writes them as one, as in `standards_search_documents`. When the call names publishers and at most 12 of their documents are still unread, what is left of the four goes to those, in the order in which the fill would read them and then newest first: "fenced code block" is not in the title of CommonMark's one document. A document that runs out of time goes to the fill at priority 0 and is listed in `not_searched`.
3. Take the watermark: the highest `sections` rowid.
4. Run the two queries below over rows at or under the watermark.

A document outside the index's scope is stored as `named`. It is searched only when a call names it, and its hits never appear in another caller's corpus-wide results.

### Query

- **Words.** Split on whitespace. Text in double quotes is a phrase. A word with punctuation inside (`Retry-After`, `id_token`, `application/problem+json`) becomes a phrase of its parts. Every term is quoted before it reaches FTS5, so no input is an FTS5 operator. `AND`, `OR`, `NOT`, and `*` have no special meaning.
- **Function words** (a fixed list of 35 such as `the`, `of`, `how`, `does`) are dropped outside quotes while other words remain.
- **`must`, `shall`, `should`, and `may`** are dropped outside quotes too, while a word other than `not` remains, since the clause that answers "must a server send it?" can say MAY. `contains` of `standards_list_requirements` keeps them: there they are words that a statement has to have. `not` is never dropped.
- **At most 16 words,** counting every word of every phrase, after function words are dropped. Spellings that the index reads alike are one word: `café` and `cafe`, `client` and `clients`. A sentence of 30 words fits. What is left out is named in a notice.
- **Word forms** come from the Porter tokenizer. There is no prefix operator: the index holds stems, so `authenticat*` would match nothing.

### Order

1. Sections with every word, by `bm25(sections_fts, 8, 2, 1)` (heading, context, body), then `rowid`.
2. If the page has room, sections with some of the words, by the same function.

Each is a count and then a ranking, all in one read transaction, which costs less than one pass that keeps every match. Only documents with `scope = 'index'`, or the named ones, and not those with `is_current` false unless `include_superseded` is set. **A document the caller names is always searched, current or not.** `superseded_matches` counts the first query over what was left out. Requiring every word is what makes `total` mean something, since some word of a query is in thousands of sections.

### Passages

`highlight()` marks the matches in the rows of the page, in one scan: `WHERE sections_fts MATCH ? AND +rowid IN (…)`. For each row, the passage is the block with the most distinct query words. Of several with as many, it is the one whose words fewer blocks of the section have, since a word that every block has tells none of them apart, and then the first. A block over 700 characters is cut to the whole sentences, or whole lines in code and tables, with the most query words that fit, the earliest on a tie, and `whole` is false. A section that is only a heading has no passage. Nothing is inserted into the text.

### Pages

The cursor carries the watermark and the rowids already returned. The next page runs the same query at or under that watermark and takes the best rows not yet returned. A document stored again keeps the row numbers of its sections, so the cursor also carries the first page's counts and the sum of the matching row numbers. When they differ, it is refused: the rest of the list would no longer add up to the total.

- **Nothing repeats and nothing is skipped**, however much the index has grown, because a matching row is either in the returned set or still eligible.
- **The order of rows not yet returned can shift a little while the index fills**, since BM25 depends on the whole corpus.
- Rowids are stored as sorted differences. A cursor is under 200 characters after 10 rows, about 400 after 100, and about 7,000 after 5,000. **A walk ends after 10,000 rows**, and the last page says how many are left.
- No document is read live after the first page.

`standards_search_documents` and `standards_find_definitions` page the same way over `entries` and `definitions`.

### Cursors

`src/domain/cursor.ts`. Base64url of a JSON array (cursor version, tool, `args`, state), a line feed, the row differences as bytes, and the first 8 bytes of the SHA-256 of all that. `args` is a hash of the normalised arguments except `limit` and `cursor`, so a caller may change the page size. Decoding goes through a strict Zod schema per tool.

Each tool has a cursor version of its own (`VERSIONS`). Raise it when the layout changes, or when an offset would count other rows or another order: a cursor from an earlier release is then refused, where it would have gone on at the wrong row.

| Tools | State |
|:------|:------|
| the three searches | `index_id`, watermark, returned rowids. In front, up to a period, the first page's counts and row sum, and the texts that `documents` named (`services/search/walk-cursor.ts`). `args` covers that part |
| `get_sections`, `list_requirements` | entry id, version, document hash, offset |
| `compare_versions` | both sides' id, version, and hash; offset |

A document whose hash no longer matches is `invalid_cursor`: "{id} has changed since the first page."

## Requirements Extraction

`src/domain/statements.ts`, over `ParsedDocument`. Pure.

### Which statements a document has

| Document | Statements |
|:---------|:-----------|
| OSCAL catalogs | One per control statement item, with parameters as the publication prints them: `[Assignment: organization-defined time period]` |
| WCAG | One per success criterion: its whole text. The keyword convention is not used, and WCAG 2.0 declares none. The five conformance requirements of § 5.2 are counted in `not_listed` as `conformance_rules` |
| Everything else | One per sentence that holds a requirement keyword |

**Keywords:** MUST, MUST NOT, SHALL, SHALL NOT, SHOULD, SHOULD NOT, REQUIRED, RECOMMENDED, NOT RECOMMENDED, MAY, OPTIONAL. A `NOT` form is matched before its short form, and `MUST not` counts as MUST NOT: all ten uses in the captured documents are prohibitions. `NOT REQUIRED` and `NEED NOT` (the second in capitals only) ask for `may`, and `NOT OPTIONAL` for `must`, since the short form alone would say the opposite. `MAY NOT` is kept as written, with strength `may`.

**A sentence with several keywords** is one statement with all of them. Its `strength` is the strictest.

- Where a block has `keywords` from markup, those are used and `basis` is `marked`. The paragraph that defines the keywords is not a requirement: it is counted as `surrounding_text`.
- Otherwise the text is matched in the case the convention allows.
- With no convention, both cases match and `basis` is `undeclared`.
- "required", "recommended", and "optional" in lowercase count only when a verb says them of something ("the header is optional", "clients are not required to") or when they stand alone, as in a table cell. "An optional name" asks for nothing and is counted as `lowercase_keywords`.
- `code` blocks give no statement. Those that hold a counted keyword are counted in `not_listed` as `code_blocks`: 18% of the keywords in RFC 5280 are there, most of them ASN.1's `OPTIONAL`, but some in comments that say what MUST hold.
- Sections and blocks marked informative are counted as `informative_text`. A withdrawn control or criterion gives no statement and is counted as `withdrawn`, and so is a sentence the publisher struck out.
- Sections with role `changes` are listed, and so is `front` in a document without a table of contents. A role comes from a heading, and rules do stand under headings such as RFC 2616 § 14.9.3. RFC 680 has rules above its first heading. In a document with a table of contents, `front` is the title page: "TC members should send comments" is no requirement.
- A control's lead-in, such as "The organization:", is `context` for its items and not a statement of its own.
- Every counted keyword is in a statement or in one of the `not_listed` counts.

### Sentences

`src/domain/sentences.ts` returns `[start, end)` offsets into a block, in one pass with a bounded look-around.

A `.`, `!`, or `?` ends a sentence when whitespace follows, after any closing quote or bracket, except when:

- the word before it is an abbreviation (`e.g.`, `i.e.`, `cf.`, `vs.`, `sec.`, `fig.`, `no.`, `approx.`, `resp.`, and the rest of a list of about 60), or a single letter; `etc.` ends a sentence only before a capital;
- it closes a number at the start of the block (`3.`, `A.1.`), which is a label;
- it is inside parentheses or brackets that are still open;
- it is all that a pair of quotes holds, as in `the "." character`.

A dot with no whitespace after it is inside a number, a host name, or a path. A sentence may start with a lowercase identifier, as in `id_token_hint is…`. Blocks are never joined: a sentence doesn't cross a paragraph.

### Lists

- **The keyword is in the sentence that introduces the list** ("Clients MUST:"). Each item one level down is a statement. Its `text` is the item, its `context` holds the introduction, and its keyword is the introduction's last one. The introduction isn't listed by itself, unless it has other keywords, no item takes its keyword, its list is an algorithm's steps, or its keyword only describes a noun ("given an OPTIONAL default:").
- **The keyword is in the item.** The sentence is the statement, and `context` holds the introduction, since "if any of the following is true" changes its meaning.
- An introduction is the last sentence of the nearest earlier block with a smaller `depth`, when it ends in a colon or runs straight into the list. Nested lists give `context` one sentence per level.
- A definition's description has its term as `context`, and a paragraph that belongs to a list item has the item: OCI writes "mediaType string" and then "This REQUIRED property contains…".

### Tables

Each keyword sentence in a cell is one statement. `context` holds the row's first cell, looking up past empty covered cells, and the column's header. Under a header that is only a keyword, a mark makes the row's first cell the statement, as in RFC 9293 appendix B. Tables hold 421 of the 750 keywords in STIX 2.1 and all 142 that OpenAPI's running text doesn't.

**Numbered requirements.** A block with `requirements` gives one statement for each, with its `id`, its own `text`, and `basis: numbered`, in place of splitting the block. Any other keyword sentence in that block is listed as `keyword`. MQTT's Appendix B repeats them all, and its copies are counted as `repeated_in_appendix`.

### Filters

- **`contains`** loads the statements and their context into an in-memory FTS5 table with the store's tokenizer and requires every word, so it finds the word forms search finds. One word in double quotes has to stand in the text as written, whole and in any case: `"Origin"` doesn't find "original". When that keeps statements out, the notice says how many. A phrase in quotes still matches word forms, and so does a quoted word in `standards_search_sections`, whose index holds only stems.
- **What isn't listed is kept with its words,** so `contains` is counted in it the same way (`count_with_words`).
- **`profile`** keeps statements whose section lists it. An `A` criterion's `profiles` are `A`, `AA`, and `AAA`, so `AA` returns both levels an AA claim needs.
- **`sections`** takes each address and everything under it.

`keywords` selects a statement when any of its keywords asks for one of the strengths given, so `MUST` also returns SHALL and REQUIRED, and a sentence with MUST and MAY is found under both. A statement without a keyword counts by its `strength`.

A document that isn't fully read is completed first, in the time that the call has left, or within 15 seconds when every section it names was found. What is still missing is in `not_listed` as `unread_pages`.

## Definitions

`src/services/search/definition-service.ts`, over the `definitions` table.

| `basis` | Filled from | When |
|:--------|:------------|:-----|
| `marked` | webref: W3C, WHATWG, and the ECMA-262, ECMA-402, and ECMA-426 drafts (`ecmascript`, `ecma-402`, `ecma-426`). A row names the version webref read, so an ECMAScript one belongs to `ECMA262-draft`, never to an edition | With its list, a part per spec |
| `marked` | `defines` in any section of a document. For a spec webref covers, a row of each with the same anchor is one definition when it is read: the document's words, and webref's `definedFor` | When the document is stored |
| `glossary` | The NIST glossary: 3,898 terms with 7,779 definitions. Each stands under the term its source prints, and under the glossary's heading as well when that is another term, with the printed one in `definedFor` | With its list |
| `terminology_section` | `terms` of definition blocks under a heading that contains terminology, glossary, or terms, or that is Definitions by itself or with a plain word before it. Header Field Definitions and RR Definitions stand over fields and parameters, so they don't count (`documentDefinitions()` in `domain/statements.ts` gives these and the `defines` rows) | When the document is stored, in the same transaction |

- **`key`** is the term folded as names are, but keeping `standard`, `specification`, `spec`, and `module`, since a `module map` is not a `map`. Its last word loses its plural ending, and words such as `CORS`, `HTTPS`, and `TTLS` keep their S. `CORS-preflight request` and `cors preflight requests` share a key. The query is folded the same way, and so are the headings for `sections_with_heading`. Of those only the 2,000 best placed that have the words are looked at, since a heading such as Security Considerations is in thousands of documents.
- **A term from a terminology section** is given without the colon printed after it. The definition's text keeps it, and a marked term stays as its author wrote it.
- **webref gives the place and not the words.** The text is the block whose `ids` hold the anchor, with the list it introduces (`blockRun()`), unless that list is an algorithm's: then `steps_follow` is true. If the document isn't stored, up to 5 are read within 10 seconds. A definition whose text still can't be had is returned with `text_missing` and its link.
- **A NIST term's sources** are matched to entries through the resolver, and each definition's currency is its source document's. One whose source isn't in the catalog has `source`, the printed name, in place of `document`, and no `is_current`: the server doesn't know. The glossary's own `[Superseded]` note on a source is used where there is one.
- When a NIST export row repeats a definition in a document in scope, the section citation wins before ranking and paging. Whitespace runs may differ, but notation, source status and alias information matter.
- **A marked definition that is informative**, or that another spec exports the same way, is returned like any other. The caller sees where each comes from.

## Version Comparison

`src/domain/compare.ts`. Pure, over two or more `ParsedDocument`s.

**What `new` means when it is left out.** In order: the documents in `supersededBy`, else the ref in `newerInSeries` marked `inForce`, else the series default, else the latest version of the same entry.

**Comparable** means the same entry, the same series, or an unbroken replacement chain between them. Anything else is `not_comparable`, and the message says what each document is.

**A WHATWG version is read on demand.** `old` as a date finds the commit in force that day and reads its snapshot in the `call` lane. Nothing reads snapshots ahead of time.

**Pairing.** Each rule runs over what the ones before it left. A section pairs once. `current_sections` uses the same rules.

0. `publisher`: `replacedBy`, where the publisher says where a section went.
1. `identifier`: a control id or a WCAG criterion number.
2. `anchor`: the same `anchor`, within one entry or series, for bodies whose anchors are names (W3C, WHATWG, Ecma, GraphQL, MCP, CommonMark, OpenTelemetry). RFC, OASIS, and OpenID anchors hold section numbers or export ids and are never used. Where `examples` and `examples-2` both exist, the number counts the sections before it, so neither is used.
3. `heading`: the same heading key, without its number, found once in the whole of each side.
4. `heading_path`: the same heading under parents that already paired.
5. What is left with a heading that also exists on the other side is `unpaired`. The rest is `added` or `removed`.

Headings that occur more than once in a document, as in OpenAPI and GraphQL, are why rules 4 and 5 exist.

**Changed** means the paired sections' text differs once whitespace is collapsed and the count in GraphQL's `Example № 12` is left out, or their heading or conformance level does, or the publisher withdrew one.

**`detail: statements`** splits both sides with the extractor above and lists the sentences found on one side only. Before comparing, the numbers of sections, figures, and tables and numbered citations are masked (`Section 5.3`, `Section 5.3 of [RFC7230]`, `[12]`), so renumbering alone is not a change. A citation by name stays, since a rule that cites RFC 8446 in place of RFC 5246 has changed. An item that takes its keyword from an introduction is compared together with it. The sentences returned are verbatim.

**`stated_changes`** come from the source: sections with role `changes` or headed "Relationship to {old}", the MCP changelog page, CommonMark's change list, WHATWG commit titles between the two dates, and GitHub release notes for OCI and OpenTelemetry. The source documents say which body offers what.

Two rules keep accounts from the newer text's own sections to what was asked. RFC 9110 has "Changes from RFC 7230" beside "Changes from RFC 7231", since it replaced both: where a heading names the older document, or one between the two, the accounts whose headings name only other documents are left out. And a call with `sections` gets only the rows of a table, such as the errata of SP 800-53, that name one of those sections by its number. `stated_changes_url` then leads to the rest.

## Costs

SQLite and parsing are synchronous, so each piece of work has a limit.

| Work | Limit |
|:-----|:------|
| A response body | 32 MB, unless its source sets another figure |
| Parsing HTML or a PDF | One at a time per process |
| A PDF | 25 MB and 1,000 pages. Past either, the document is link only, and the notice says which |
| 100 references | 10 documents read live, within 20 seconds |
| Documents named in a search | 25, within 20 seconds |
| Words in a query | 16 |
| The database | 4 GB, or 500 MB in memory. Past that, texts that calls named make room (see [What is stored](#what-is-stored)) |

**Deadlines.** A call finishes within 45 seconds, inside the 60 a client commonly allows. One request gets 20 seconds and at most two retries within its caller's budget. A PDF request gets all that is left of the budget, since `nvlpubs.nist.gov` can take most of a minute for a file, and a read that outlasts the call goes on for up to 5 minutes, owned by the server.

**The event loop.** One parse, one commit, or one search page of ordinary size blocks for under half a second. Two things take longer: the first load of the Internet-Drafts list, once per installation, and a search page of 500 sections. The fill yields between documents, and a PDF read yields between pages.

## Services

`createServices(core)` makes them in `setup()`, and a tool reaches them through `getServices()`. `closeServices()` stops the fill, the library, the catalog, and the requests under them, in that order, then releases the lease and closes the database. An open transaction ends first, and after 8 seconds nothing more is waited for.

### Source adapter

The contract is `src/services/sources/source-adapter.ts`.

`registry.ts` gives each list to one adapter, and an entry is read by the adapter whose list it came from. An adapter fetches and parses. It never writes to the store, computes a chain, or decides `isCurrent`. A page that comes back but doesn't parse as expected (no headings, no list rows) throws `source_unavailable`, and nothing is stored: a missing section must not look like a removed one.

### HTTP

- `User-Agent: open-standards-mcp-server/<version> (+https://github.com/cyanheads/open-standards-mcp-server)`.
- **`HostClient` has `text`, `json`, and `bytes`.** Each takes a request and the call's scope. A request that names a stored copy can answer `unchanged`, one that lists an expected status can answer with it, and one with a size limit can answer `too_large`. Everything else that isn't a body throws. HTML is read as bytes, since a page can name its charset in a `meta` tag.
- **Two lanes per host.** `CallScope.priority` chooses.

  | Lane | Starts | Order |
  |:-----|:-------|:------|
  | `call`: a caller is waiting | As soon as the host has room | First come, first served, ahead of every `fill` request that hasn't started |
  | `fill`: background | One at a time. The next starts once the host's `Crawl-delay` has passed since its last request in either lane | Only while no call is waiting for that host |

  One `HostQueue` per host picks the next request when one can start, not when it joins. A host has room for 4 requests at once and 4 a second, counted over both lanes. The delays are constants, taken from each host's `robots.txt`: `csrc.nist.gov`, `262.ecma-international.org`, and `402.ecma-international.org` 10 s, `www.oasis-open.org` 5 s. `www.w3.org` publishes none, and answers two requests a second with 429 after a minute, so it gets 3 s. The others get 0.5 s.
- **A `fill` request for a disallowed path is refused** by the client from the same table, whatever asked for it.
- `fetch` with 20 seconds from sending to the end of the body, inside `withRetry`: two retries, on network errors, 408, 500, 502, 503, and 504, and on a 429 that gives a short time. The caller's remaining budget is `deadlineMs`. (`fetchWithTimeout` throws on 304 and follows redirects to any host.)
- **`Retry-After` holds the whole host.** Up to 30 seconds is waited out. Anything longer, and a used-up GitHub quota, closes the host until then, for a day at most: requests fail at once and say when it opens. A 429 without a time closes it for a minute, since asking again at once is what hosts ban a client for.
- **Only hosts in the client's table are read,** and a redirect to any other is a failure. A new source needs a row there.
- Bodies are read through a counter that stops at the size limit. A body shorter than its `Content-Length` is a failed read, whatever its status, when it was sent uncompressed. A download is asked for uncompressed, may take all the time the call has left, and resumes with `Range` when the host gives a validator that proves the file is the same. Then 20 seconds of silence part-way also ends the attempt.
- A cut inside a compressed, chunked body is the one failure Node doesn't report, so an adapter's own checks on rows and headings have to catch it.
- Every address comes from the catalog or an adapter's constants, never from a caller.

## Design Decisions

| Decision | Why |
|:---------|:----|
| Tools only, no resources or prompts | Every answer depends on arguments a caller chooses, and many clients show neither to the model |
| Eight tools, with section search and document search apart | The results, filters, and corpora differ. Merged, `total` and `coverage` would mean two things |
| One lookup tool takes citations in bulk | Checking twenty citations is one task, and stored lists answer it |
| `list_requirements` is its own tool | The rule that settles a question often sits outside the section search finds, and only a full list can show that nothing matches |
| Document cards in a `documents` table; rows repeat only `is_current` and `status` | A currency block reaches 1.7 KB, and rows cluster in a few documents. The flag a reader could miss stays on the row |
| `cursor` on every list, `get_sections` included | An offset into a living document can't tell that the text changed underneath it |
| `also_named` lists retired namesakes | `Encoding` means the WHATWG spec to everyone citing it today. Silence about W3C's would hide a choice |
| `superseded_by` holds the ends of the chain, with `via` | "Obsoleted by RFC 9110" alone is untrue of RFC 2616 and sends a reader to the wrong history |
| Documents read live are indexed before the search runs | One corpus gives one BM25 order. Two rankings can only be merged with an invented score |
| The cursor carries the rows already returned | It needs no memory on the server and can't repeat or skip a row. The cost is a longer cursor on long walks |
| Every word first, then some words, labelled | A total over any-word matches is noise, and a strict search alone returns nothing for a plain question |
| The document's name is indexed with each section | Sections rarely repeat their spec's name, and people nearly always search with it |
| No prefix search | The index holds stems, so a prefix misses words it appears to cover |
| `undeclared` statements are listed | For RFC 791, an empty list would read as "no requirements" |
| `unpaired` is a kind of change | Calling a repeated heading "removed" would report a change that didn't happen |
| Publisher text sits in fences, unescaped | An escaped quotation isn't the publisher's text |
| `superseded_by` and `newer_in_series` stay apart | The first repeats a publisher's statement. The second is an order of versions, and merging them would put words in a publisher's mouth |
| `is_current` can be absent | A status the server doesn't recognise is not evidence either way |
| Text extracted from PDF is labelled, with its page | Layout recovery can misplace a cell or a line, and the page lets a reader check |
| Background reads and callers' reads have separate lanes | Publishers set a pace for crawlers. A person waiting for one page isn't crawling |
| Lists load by list and not by body | Checking `RFC 9110` shouldn't wait for 45,150 drafts |
| A list that shrinks by a tenth is rejected | A broken page would otherwise turn real documents into `not_found` |
| The fill starts on first search over STDIO | Many clients start every configured server for every session |
| `STANDARDS_INDEX` is on or off | A list of bodies would be a second way to say what `coverage` already reports. Intervals follow each source, so there is no schedule setting |
| `references` and `documents` over their working cap are named, not refused | The first items still answer, and the caller sees which are left |
| One field, `newer_in_series`, holds later versions and later drafts | Two fields would do the same job for different bodies. `is_draft` on the ref tells them apart |
| Rows repeat `is_draft` | An Internet-Draft's status is "Active", which beside `is_current: true` reads as a standard |
| A document's own page is read before its standing is trusted | FIPS 140-2 is still listed as Final. Only its page says that FIPS 140-3 replaced it |

## Known Limitations

- The index takes about 82 minutes to cover the RFCs. Until then a corpus-wide search covers what is indexed plus up to four documents read on the spot.
- `current_sections` and `heading` pairs rest on identical headings. 110 of RFC 2616's 259 sections share a heading with RFC 9110. For the others only the replacing documents are named.
- An update to an RFC isn't merged into the text it updates. 1,065 RFCs that nothing has obsoleted have at least one.
- Requirements stated as algorithm steps are counted and not listed.
- 27 of the 300 OASIS Standards are link only. Most of them are ZIP files or stand on `www.oasis-open.org`, one is over the size limit for PDFs, and CAP 1.1 and OpenDocument 1.0 have only their corrections as text.
- **Some PDFs hold wrong text.** FIPS 197's has no `i` after an `f`, so a search for "finite field" misses it there. Formula letters in FIPS 186-5 come through as U+FFFD, because the file names the wrong ones. Every passage from a PDF names its page. A page that is only a picture has no text, such as § 4.3 of SP 800-92, and a file that is a scan throughout, such as SP 800-16, is link only.
- A W3C page whose publisher leaves out `</html>`, and which was cut off exactly between two blocks of its last section, is read as whole. So is an RFC before RFC 8650 that ends exactly after one of its printed pages, and the text file of a draft, which has no mark at its end. A transfer that breaks off is noticed in every case.
- `www.w3.org` answers a reader that asks too often with 429, for an hour or longer. Background reads there are 3 seconds apart, and W3C's finished specifications come before its drafts, but it can still take several starts until all are in the index. Meanwhile a W3C text that isn't stored can't be read, and the result says so.
- NIST's lists name no replacement. Until a document's own page has been read, its `is_current` rests on the list, and the result says so.
- `is_current` says that the publisher hasn't replaced, withdrawn, or retired a document, or issued a later edition in its place. It doesn't say that anyone still implements it.

# Web sources

How the server lists, dates, fetches, and parses IETF RFCs, IETF Internet-Drafts, W3C, WHATWG, Ecma TC39, OpenID, OpenAPI, JSON Schema, and GraphQL. Types and field names are those of `docs/design.md` § Shared Model. Each body has its own section; the rules they share come first.

Counts were taken on 2026-12-23 and move daily.

## HTML parser

**Every HTML page in the server is read with the `Tokenizer` of `htmlparser2` 12, driven by one stack machine of the server's own.** No DOM, and no regular expressions over markup.

| Reader | CPU, ECMA-262 17.0 (8.3 MB, 189,427 tags) | Peak memory | CPU, WebAuthn 3 (2.7 MB, 25,995 tags) | Peak memory |
|:--|--:|--:|--:|--:|
| **htmlparser2 `Tokenizer`**, Node / Bun | 164 / 246 ms | 82 / 103 MB | 65 / 92 ms | 64 / 45 MB |
| htmlparser2 `Parser`, Node / Bun | 211 / 319 ms | 85 / 108 MB | 77 / 155 ms | 65 / 58 MB |
| parse5 `Tokenizer`, Node / Bun | 336 / 318 ms | 86 / 87 MB | 182 / 214 ms | 70 / 55 MB |
| parse5-sax-parser, Node / Bun | 384 / 399 ms | 97 / 95 MB | 212 / 271 ms | 77 / 60 MB |
| parse5 tree, Node / Bun | 712 / 708 ms | 248 / 240 MB | 322 / 396 ms | 115 / 94 MB |

Memory is the whole process. On 88 pages from every body, OASIS and NIST included, the tokenizer gives the same tags, attributes, and text as parse5, the WHATWG-conforming one, once line endings are folded.

A whole parse into sections and blocks:

| Page | CPU, Node / Bun | Peak memory, Node / Bun |
|:--|--:|--:|
| HTML review draft, one page (12.9 MB) | 1,032 / 889 ms | 181 / 158 MB |
| ECMA-262 17.0, one page (8.3 MB) | 561 / 938 ms | 124 / 108 MB |
| WebAuthn 3 (2.7 MB) | 262 / 248 ms | 73 / 65 MB |
| RFC 9110 (1.2 MB) | 131 / 183 ms | 67 / 57 MB |

### Before the tokenizer

1. **Decode.** Strict UTF-8 first. If that fails, the charset in `Content-Type`, then the one in a `<meta>` in the first 1,024 bytes, then Windows-1252.
2. Drop a leading U+FEFF. Replace CR LF and CR with LF. The tokenizer doesn't do this.
3. `new Tokenizer({ decodeEntities: true }, callbacks)`. It lowercases nothing: lowercase tag and attribute names in the callback. The first of two attributes with one name wins. Keep attributes in a `Map`.

### The stack

- **One frame per open element**, holding tag, class, id, and what the profile made of it. Void elements get no frame. In HTML `<a/>` and `<td/>` are opening tags: `/` closes an element only inside `svg` and `math`.
- **At most 256 frames.** Deeper elements get no frame; their text goes to the block that is open. The deepest page read so far reaches 28.
- **Implied end tags.** Real pages rely on them: the DOM Standard omits 2,909 `</li>`.

| Opening | Closes the nearest open | Search stops at |
|:--|:--|:--|
| `li` | `li` | `ul` `ol` `menu` `dir` |
| `dt`, `dd` | `dt` `dd` | `dl` |
| `td`, `th` | `td` `th` | `tr` `table` |
| `tr` | `tr` | `table` |
| `thead` `tbody` `tfoot` | `thead` `tbody` `tfoot` `tr` | `table` |
| `body` | `head` | — |
| any block element | `p` | a cell, list item, or sectioning element |

- **A close tag** pops to its match. It is ignored when no such element is open (keep a count per tag name), when an inline tag would have to cross a block element, and when `li`, `dt`, `dd`, or `p` would have to cross a list or a table.

### From tags to blocks

A profile per markup family names each element as it opens: `skip`, `section`, `heading`, `number`, `keyword`, `term`, `block`, `list item`, `dt`, `dd`, `table`, `preformatted`, or inline. The machine does the rest.

- Text opens a block when none is open. A block element, on opening and on closing, ends the block before it.
- **`list_item`**: the first text in an `li`. A second paragraph in the same `li` is a `paragraph` with the item's `depth`. `depth` counts enclosing lists.
- **`definition`**: a `dt` and the first text of its `dd`. `text` is complete on its own: the term, a newline, the description. `terms` holds every `dt`. Several `dt` in a row share one block, one per line; 28 blocks in the pages below have them (WebAuthn § 4: "Authentication", "Authentication Ceremony"). Later blocks of the `dd` stand alone. The kind describes shape only. Which ones are definitions of terms is decided by section (§ Definitions under each body).
- **`dl` with class `switch`** (Bikeshed) holds the branches of an algorithm. Each `dt` and `dd` pair is one `list_item`, and the list counts in `depth`.
- **`dl` with class `olPercent`** (xml2rfc) is an ordered list whose numbers have a form of their own. Each `dd` is a `list_item`, and its `dt`, such as `(a)` or `REQ1.`, is the `marker`.
- **`code`**: a `pre`. Line breaks and indentation stay, tabs become 8 spaces, trailing spaces go. Everywhere else a run of whitespace is one space, and `<br>` is a newline.
- **`table`**: rows by newline, cells by tab, whitespace in a cell collapsed. A cell covered by a `rowspan` or `colspan` is empty (82 row spans in ECMA-262). A nested table is flattened into its cell. The caption is a `paragraph` before the table. `headerRows` counts leading rows inside `thead`, or made only of `th`.
- **`note`**: the paragraphs in a note. Lists, code, and tables in a note or an example keep their kind and take `informative: true`.
- **Characters dropped from text**: U+200B, U+2060, U+FEFF, U+00AD, and C0 controls other than tab and newline (RFC 674 holds a NUL).
- **Superscripts.** Flattening turns 2⁶² into 262. A `sup` that starts with a digit, a sign, or a one-letter variable, directly after a letter, digit, or closing bracket, is written `^x`, or `^(x)` when it holds anything besides letters and digits: `2^62-1`, `2^(-57)`. Words over a number that stands alone are a power too: `0x10^(length − 1)`, `2^sampledepth`. Subscripts are plain text. Every reader in the server uses this rule. The RFC Editor's own text of RFC 9000 prints `2^62-1`. ECMAScript pages use `**` (§ Ecma TC39). `®`, `th`, `st`, and marks such as `[4]` are flattened. These operators and their brackets are the only characters the parser adds of its own. The words and brackets that GraphQL's style sheet prints are the publisher's (§ GraphQL).

### Sections

1. A **section element** (`section`, `emu-clause`, `emu-annex`, `emu-intro`, a success-criterion `div`) becomes a section when its first heading arrives. Its parent is the nearest enclosing element that already is one. When it closes, later text belongs to the parent.
2. A **heading with no waiting section element** opens a section by its level (`h2` to `h6`) inside the nearest one that has a heading. In a note or an example it opens none: it is a line of that box, and what follows the box stays in the section around it. The examples of the Verifiable Credentials Data Model 2.0 have 36 such headings, "Claim: type" and "Claim: id".
3. Text before the first heading goes to a section with id `front`, role `front`, and the document title as its heading. There is one per document. Text after the last section element has closed goes there too: a stray line of the page's template.
4. **Number**: the text of the number element, with `Success Criterion`, `Guideline`, `Appendix`, `Annex`, `§`, and a trailing `.` or `:` removed. In a family that has no number element, the heading is matched against `N(.N)*` and `Appendix X`. In one that has it, a heading without the element has no number: "404 Not Found" is not section 404. `heading` never contains the number.
5. **Every `id` in the text is kept**: on its block, or on its section when it sits on a heading. A cited URL fragment is often a term's id, not a heading's (`#cors-preflight-request`), and resolves through this map. Ids starting `ref-for-`, `_ref_`, `iref-`, `issue-container-`, or `h-note` are skipped.
6. **Link**: the anchor that the profile chooses. When a page has one id on several headings, a link opens the first, so only that one keeps it: SP 800-63B-4 has `introduction` three times, and ECMA-402's 3rd edition repeats three. A heading without an anchor of its own has none, and its `url` is that of the section around it, or the page's.

### How shared fields are filled

| Field | Holds |
|:--|:--|
| `ids` | every id in that text, so a URL fragment finds its block. In a paged RFC, the first block on each page has `page-12` |
| `marker` | the number or letter of a list item as the publisher shows it (`4.`, `b.`, `iii.`), never part of `text`. Bullets are dropped. "Step 4.b" is cited, and HTML prints the number outside the text |
| `defines` | terms the author marked, with `dfn` or a like element, in any kind of block. A term marked in a heading has no block and isn't kept |
| `keywords` | the tagged keywords as written, in lowercase where the document writes them so |
| `language` | of a `code` block, from a class that begins `lang-` or `language-`, which Bikeshed puts on the `code` in the `pre`. A highlighter's own class is a guess: on DID Core it calls JSON CSS |
| `terms` | every `dt` of a definition block |
| `label` | what an informative block is. A counter-example shows invalid syntax |

### Roles

The heading, without its number, a trailing `.` or `:`, and a `(Non-Normative)` suffix, matched whole and without regard to case. First match wins. Subsections take the parent's role, except `toc`: "Appendices" is a list of them in one document and the heading over them in another (WebGPU § 26). Everything else is `body`, the abstract included.

| Role | Headings |
|:--|:--|
| `toc` | `Table of Contents`, `Contents`, `Appendices`, `List of Figures`, `List of Tables`, each with `Short`, `Full`, `Detailed`, `Abbreviated` in front |
| `references` | `References`, `Bibliography`, `Citations`, `Literature`, optionally after `Normative`, `Informative`, `Non-Normative`, `Informational`, `Other`, `External`, `Additional`, `General`, `Cited`, `Selected`. Not one with a requirement keyword in capitals, nor the sections around it with the same role: that one is about references, as SAML Core § 5.4.2 is |
| `acknowledgements` | `Acknowledg(e)ment(s)`, also with `and …` or `of Contributors`; `Contributors`; `Credits`; `Participants …`; `Enabling funders` |
| `boilerplate` | `Status of This Memo` or `Document`; `Copyright …`; `Full Copyright Statement`; `Licensing`; `Software License`; `Intellectual property …`; `Disclaimer of Validity`; `Author's`, `Authors'`, `Editors' Address(es)`; `Notices`; `Note to Readers`; `Foreword`; `IESG Note`; `Colophon`; `Expiration Date` |
| `back-index` | `Index`; `Index of …`; `Terms defined by …`; `Terms defined in …`; `Property Index`; `IDL Index` |
| `changes` | `Changes`, `Differences`, `Modifications`, `Additions`, `Corrections and Clarifications`, alone or followed by `since`, `from`, `between`, `in`, `to`, `made`, `introduced`, `for`, `that introduce`; `Change Log`; `Revision History`; `Errata`; `Comparison with …`; `New Features in …` |

The match is on the whole heading because a prefix match is wrong on real documents: OpenAPI § 4.23 "Reference Object", WCAG 3.2.5 "Change on Request", HTML § 15.3.8 "Tables", JSON Schema § 9.4.2 "References to Possible Non-Schemas".

A numbered section inside one of text can be about the thing itself, and is `body` then. From the second level on that holds for an index, `Terms defined by …`, `Notice` and `Foreword` (IndexedDB § 2.6 "Index", RFC 1459 § 4.4.2 "Notice", RDF Canonicalization § 3.1), and from the third for `References` and `Acknowledgments` (RFC 822 § 4.6.3 is a header field, RFC 9116 § 2.5.1 a field of a file). `Reference` inside a section of text and the lowercase names `reference` and `copyright` are elements and attributes, in DITA 1.0, eContracts and XLIFF 2.1.

### Informative

`informative` is true when any of these holds, and false otherwise:

- the family marks the element (`section.informative` in ReSpec, a top-level `emu-annex` without `normative`);
- the heading ends in `(Non-Normative)` or `(Informative)` or in "non-normative example", or begins "Non-normative";
- one of the section's first three blocks says it of the whole section: "This section is non-normative", "This non-normative section …", "This section contains a non-normative overview …" (every edition of ECMA-262), "The content in this section is non-normative", or "(non-normative)" alone. The part can be a `subsection`, `appendix`, `annex`, `chapter`, `clause` or `guideline`, with "and all its subsections" or without. MQTT 3.1.1 says it of its chapter 5 in § 5.1, before any other text of the chapter.

Subsections inherit it. `section.normative` and "This section is normative", in as many forms, end it, and so does the heading "Conformance" outside a list of changes: DID Core § 1.4 has the keyword convention, and § 1 around it is an introduction that isn't normative.

### Markup families

One profile each. The family comes from the page's `<meta name="generator">`, then from its elements, not from the publisher: OpenID uses two and JSON Schema three.

| Profile | Recognised by | Used by | Section opens at | Number in | Tagged keyword |
|:--|:--|:--|:--|:--|:--|
| `xml2rfc` | generator `xml2rfc` + version number (`2.35.0`, `3.12.10`) | RFC 8650 and later, Internet-Drafts, JSON Schema 2020-12, newer OpenID | `section` | `a.section-number` | `span.bcp14` |
| `pagetext` | `pre.newpage`, or a `.txt` file | RFC 1 to 8649, drafts with no HTML | heading span or line | the line | none |
| `xml2rfc2` | generator `xml2rfc version 2` | JSON Schema draft-04 to 2019-09, and 2020-12's first printing | `h1` | heading text | none |
| `xml2rfc1` | generator `xml2rfc v1` | most OpenID pages, JSON Schema draft-01 | `h3` | heading text | none |
| `respec` | generator `ReSpec` | W3C, OpenAPI | `section` | `bdi.secno`, `span.secno` | `em.rfc2119` |
| `bikeshed` | generator `Bikeshed`; `html.spec.whatwg.org` | W3C, WHATWG | `h2` to `h6` | `span.secno` | none |
| `xmlspec` | none of the others, on a W3C page | W3C before about 2010, SVG 2 | `h2` to `h5`, `div.sc` | heading text | `em.rfc2119` |
| `ecmarkup` | `emu-clause`; Ecma hosts | Ecma | `emu-clause`, `emu-annex`, `emu-intro`; `section` in 5.1 and 6.0 | `span.secnum` | none |
| `spec-md` | `.spec-secid` | GraphQL | `section` | `span.spec-secid` | none |

### Left out of the text

Everything else on a page is kept. An independent reading of each page's visible text differs from the parse only by the document title, which is `title`, and by these:

| Left out | Where |
|:--|:--|
| `head`, `script`, `style`, `template`, `noscript`, `svg`, form controls, elements with `hidden` | all |
| Pilcrow links, running header and footer (`table.ears`), back-to-top link, the `Email:` line of an author's address | `xml2rfc` |
| Page headers and footers | `pagetext` |
| `TOC` buttons; the tooltip inside `a.info`, which repeats a reference's title | `xml2rfc1`, `xml2rfc2` |
| Self links, term panels (`.dfn-panel`), logo, links to Understanding and Quick Reference pages, screen-reader labels, example tabs and playground links | `respec`, `xmlspec` |
| Self links, browser-support panels (`.mdn-anno`), page navigation | `bikeshed` |
| Page navigation (`.navbar`, `.minitoc`, SVG's `.header`) | `xmlspec` |
| Site menu, printed step numbers (`.list-marker`), hidden exponent signs | `ecmarkup` |
| Site menu and its button, the line "Written in Spec Markdown", the contents box of July 2015, which has no heading, and the label "Note", which the block's kind says | `spec-md` |
| The fallback text inside an `object`, which a browser doesn't show | all |

An image contributes its caption only.

## Shared fetch rules

- **Redirects are followed and the final URL is compared with the one asked for.** A different host or short name is not the document. `www.w3.org/TR/did-core/` lands on `/TR/did/`, `/TR/dom40/` on `dom.spec.whatwg.org`, `/TR/html/` on `html.spec.whatwg.org`.
- **A list that fails to refresh leaves the previous one in service** with its old `readAt`. A list that parses to fewer than 90% of the previous entries counts as a failed refresh, until the third in a row, which is accepted. With no list ever read, calls for that body fail as retryable and name the source.
- **`If-None-Match` or `If-Modified-Since`** where the table says so. Every other source is fetched whole and compared by hash.

| List | Validator | Size |
|:--|:--|--:|
| `rfc-index.json` | ETag, 304 confirmed | 3.2 MB gzipped |
| `errata.json` | ETag | 12.2 MB |
| `all_id2.txt` | Last-Modified, 304 confirmed | 10.7 MB |
| W3C API | none: `Last-Modified` is the time of the request | 3.0 MB |
| webref files | ETag | 1.6 MB, 0.9 MB |
| WHATWG specs, `spec.graphql.org` | Last-Modified, 304 confirmed | |
| `tc39.es` | none usable: two edge servers give one file different dates and ETags | |

### Attribution

| Body | Licence | Address |
|:--|:--|:--|
| IETF | IETF Trust Legal Provisions | `https://trustee.ietf.org/license-info` |
| W3C | W3C Document License, or the one the copyright paragraph links: CSS Grid 2 links the software licence | `https://www.w3.org/copyright/document-license/` |
| WHATWG | CC BY 4.0 | `https://creativecommons.org/licenses/by/4.0/` |
| Ecma | Ecma's copyright notice | the document's own `#sec-copyright-and-software-license` |
| OpenID | OpenID Foundation copyright licence | the document's own `Notices` section |
| OpenAPI | Apache-2.0 | `https://www.apache.org/licenses/LICENSE-2.0.html` |
| JSON Schema | BSD 3-Clause | `https://github.com/json-schema-org/json-schema-spec/blob/main/LICENSE` |
| GraphQL | OWFa 1.0 | `https://www.openwebfoundation.org/the-agreements/the-owf-1-0-agreements-granted-claims/owfa-1-0` |

`copyright` is the first sentence of the first line that starts "Copyright" or "©" and has a year or a sign, in a section with role `front` or `boilerplate`, with "All rights reserved" when that follows. `authors` comes from the RFC index and the draft list, and is absent for every other body here.

### robots.txt

A **background read** is one no caller is waiting for: filling the index, refreshing a list. A **caller read** answers a call. Background reads keep to each host's `robots.txt`, crawl delay included. A caller read goes ahead of the background queue.

| Host | Rule | What the server does |
|:--|:--|:--|
| `*.spec.whatwg.org` | disallows `/commit-snapshots/` and `/review-drafts/`; `fetch` also `/branch-snapshots/` | background reads never touch them. One snapshot that a caller names, or that a comparison needs for a date the caller gave, is a caller read |
| `262.ecma-international.org`, `402.ecma-international.org` | `Crawl-delay: 10` | background reads are at least 10 seconds apart |
| `www.rfc-editor.org` | disallows `/rfc/authors/`, `/rfc/rerendered/`, `/rfc/v3test/` | uses none of them |
| `datatracker.ietf.org` | disallows `/doc/pdf/` | not used |
| `www.ietf.org` | disallows `/admin/`, `/search/` | not used |
| `www.w3.org` | disallows `/TR/?` queries and `/WAI/drafts/` | not used; `/TR/{shortname}/` and the dated URLs are allowed. It gives no delay, but answers two requests a second with 429 after a minute: background reads are at least 3 seconds apart |
| `openid.net`, `spec.openapis.org`, `json-schema.org` | nothing the server uses | |
| `api.w3.org`, `tc39.es`, `spec.graphql.org`, `raw.githubusercontent.com`, `api.github.com` | no `robots.txt` | |

## IETF RFCs

### Catalog

`GET https://www.rfc-editor.org/api/v1/rfc-index.json` → `{ createdOn, index: [...] }`, 9,886 records. Daily.

| Field | From |
|:--|:--|
| `id` | `RFC` + `number`, one to five digits, never padded |
| `aliases` | `RFC 9110`, `rfc9110` |
| groups | from `subseries`: `STD97`, `BCP14`, `FYI36`, each with every RFC that names it. Not aliases, since a set is not one document. A search for "STD 97" finds them through `keywords`, which get the number as `STD97` and `STD 97` |
| `title`, `abstract` | as given, whitespace collapsed; 707 abstracts are empty and stay absent |
| `keywords` | without empty strings (two records hold one) |
| `authors` | `authors[].titlepage_name`; nothing else from that object is stored |
| `group` | `group.acronym`, absent when `none` (2,233), or `NON WORKING GROUP` in the XML index |
| `published` | `YYYY-MM` before 2002-05, `YYYY-MM-DD` from then on. Every record up to April 2002 has day `01`, which stands for an unknown day |
| `url` | `https://www.rfc-editor.org/rfc/rfc{n}.html` |
| `textUrl` | the same, when `formats` holds `html`; absent for RFC 8, 9, 51, 418, 500, 530, and 598, which are scans |
| `indexable` | `textUrl` is present |

A subseries number is a set: 370 of them name 453 RFCs, 46 name more than one (BCP 14 is RFC 2119 and RFC 8174). Nine subseries numbers in the XML index hold no RFC.

**Never issued.** `rfc-index.xml` lists 189 numbers in `rfc-not-issued-entry`. Read it weekly for that list, `ietf-never-issued`. A number below the highest that is in neither index (32 now, such as 10106) is assigned and not yet published.

**Fallback.** If the JSON index fails to load, `rfc-index.xml` gives the same RFCs with dates to the month and uppercase statuses. It prints a day for 71 RFCs, kept from May 2002 on as in the JSON index, and no `group` for 1,272 that came from an area or the IAB.

**Errata.** `GET https://www.rfc-editor.org/api/v1/errata.json`, 8,305 records, daily. `/errata.json` redirects there, and a conditional request needs the address without a redirect. Fields: `errata_id`, `doc-id`, `errata_status_code` (Verified 3,863; Held for Document Update 2,489; Rejected 1,199; Reported 754), `errata_type_code`, `section`, `orig_text`, `correct_text`, `notes`. Texts use CR LF, which becomes LF. Fields of whitespace alone are absent. `submitter_name` is not stored.

`section` is free text. It has to begin with a place: an optional `In`, an optional `Section`, `Sec.`, `§`, `Appendix`, `App.`, or `Annex`, then `N(.N)*`, `X(.N)*`, or a Roman numeral. An appendix has a letter: "Appendix 1" is no place. Further places count while only a comma, semicolon, slash, `&`, `+`, dash, `and`, `or`, `to`, `also`, or a space stands between them. A letter alone counts in capitals or after `Appendix`, so "8.2, p.67" is § 8.2. A range gives its two ends. That places 7,416 errata, 155 of them in several sections. The other 889 (`GLOBAL`, empty, `Abstract`, `Page 89`) stay on the document. Over 314 captured RFCs, 1,462 of 1,467 section numbers in errata exist in the parsed text.

### Currency

`status.name` is lowercase in the index; print it in title case.

| Status | RFCs | Not obsoleted | `isCurrent` when not obsoleted |
|:--|--:|--:|:--|
| Proposed Standard | 4,458 | 3,841 | true |
| Informational | 3,016 | 2,795 | true |
| Unknown | 887 | 722 | true: nobody classified it, nothing replaced it |
| Experimental | 561 | 459 | true |
| Historic | 353 | 197 | **false** |
| Best Current Practice | 340 | 281 | true |
| Draft Standard | 138 | 76 | true |
| Internet Standard | 133 | 126 | true |

- `isCurrent` is false when `obsoleted_by` is non-empty or the status is Historic: 1,389 and 197, leaving 8,300 current.
- `supersededBy`: follow `obsoleted_by` to the RFCs that nothing obsoletes, visiting each number once. RFC 2616 ends at 9110, 9111, and 9112. The longest chain has 32 steps.
- `updatedBy`: the record's own `updated_by`, 1,250 RFCs and 2,175 links. The index names one RFC twice in RFC 5996 and RFC 7959. 265 links come from an RFC that is itself obsoleted; those carry `status`. RFC 5280 has nine, of which 8398 and 8399 are obsoleted.
- `newerInSeries` is always empty. `isDraft` is false. `withdrawnOn` is never set.

### Fetch

`GET https://www.rfc-editor.org/rfc/rfc{n}.html`, allowed for background reads. RFC text never changes, so a parsed RFC is refreshed only when the parser changes. A **404** has the body `404 - Not found` in three cases that look the same: never issued, beyond the highest number, and not available as HTML. The index tells them apart, so an RFC is requested only when the index lists it with HTML.

### Parse: RFC 8650 and later (`xml2rfc`)

- **Section**: `section` with id `section-15.6.4` or `appendix-B.3`. `id` is `15.6.4`, `B.3`; `anchor` is the element's id. Unnumbered ones take the rest of the id, or the heading in lowercase with hyphens: `abstract`, `status-of-this-memo`, `acknowledgements`.
- **Block anchor**: the innermost id starting `section-` or `appendix-` (`section-15.6.4-1`).
- `aside` is a note. `#internal-metadata` is the `front` section. `h1#rfcnum` is dropped and `h1#title` is the title.
- `#section-boilerplate.*` is `boilerplate`. `#section-note.*` takes its role from its heading.

### Parse: RFC 1 to 8649 and plain text (`pagetext`)

The page is one `pre` per printed page, plain text inside, with headings in `span.h1` to `span.h6`. A `.txt` file is the same with form feeds between pages and no spans. The unit is the line.

1. **Page header**: on every page but the first, up to four lines at the top, before the first blank one. A line belongs to it when it stands, digits ignored, on a tenth of the pages, names the RFC or its page, is a number that goes up from page to page, or stands where the name of the open section usually does. RFC 768 has the date first, then its name and number, then the open section. Grey alone is no reason: the RFC Editor's tool prints the first line of a page in grey when it is text too (RFC 197, 283, 905). **Page footer**: the last line, when it contains `[Page n]`, roman numerals included, is a number that goes up from page to page, or stands on half of the pages.

   RFC 783, 789, 814, 827, 852, and 878 have a blank line after every line, and two between paragraphs. Where at least five sentences go on below a blank line, and more than go on in the next line, one blank line is left out.
2. **Title**: `span.h1` with no anchor. Several are joined.
3. **Heading**, in this order:
   - a line that the document's own table of contents names, by number and title, in the order of the table. The table can print a number the text doesn't (RFC 2046 § 9 twice); the text's is the address. Of the 12,196 sections that 243 tables name, 12,158 are found. The lines of a table are `code` and never headings;
   - a heading span whose number follows the last accepted one, or which stands alone between blank lines and starts with a capital. A title without a letter is a row of a table (RFC 619), and a number such as 127.1 needs a period after it;
   - a heading span with no anchor and no number: the rest of the heading before it;
   - a line underlined with dashes of about its own length (RFC 768);
   - `Appendix X`, `Appendix X.N`, or `Annex X`, standing alone, and "Chapter 1 -- Overview" (RFC 987) and Roman parts (RFC 733), whose sections begin again at 1 in each part and are cited with it, `III.B.3`;
   - a numbered line of at most 70 characters, standing alone, not ending in `.`, `,`, `:`, or `;`, not starting in lowercase, whose number follows. In RFC 1122 this one finds 108 of 113. In the column of the text it is an item of a list when the same number also stands at the margin;
   - an unnumbered line from a closed list (the role names above, `Abstract`, `Introduction`, `Discussion`, `Security Considerations`, `IANA Considerations`, `Preface`), standing alone at or left of the body's indentation or centred;
   - in a document that numbers nothing, a line standing alone to the left of the text under it (RFC 854, 1149), or centred in capitals (RFC 739, 1340). A document with one number counts too when it has more such lines than numbered ones: the number is an item of a list (RFC 773, 792).

   A run of spaces in a heading is one space, and a row of dashes behind it is left out (RFC 1011). "Appendix H." in front of the title is left out when H is the number.

   A name that stands alone more than three times, such as "OTHER REFERENCES:" in RFC 1011, is a label and no heading.

   A numbered heading of two levels or more can go on to a second line that isn't marked, indented further (RFC 1122 § 4.2.2.8 to § 4.2.2.16). "APPENDIX A" alone on its line takes the next line as its title (RFC 821).

   *Follows*: a first child, or one more than an open number at any level (up to three more below the top level). Digits and letters count separately, because numbered sections can resume after the appendices (RFC 5322 § 7). Inside a table of contents, lines that end in a page number are skipped.
4. **Run-in heading**: text after the span on the same line starts the section's first paragraph (RFC 2119 § 1, "MUST").
5. **Anchor**: the span's id. A section without one links to the page it starts on, `#page-12`. The first page has no fragment, so a section on it links to the document.
6. **Blocks** are separated by blank lines. In order of test:
   - `list_item`: starts with `o`, `*`, `-`, `+`, `N.`, `(x)`, `x)`, or, among the references, `[ref]`, and the rest is filled. Elsewhere a paragraph can begin with a citation (RFC 8446 § 4.4.2.1), so `[ref]` needs a wide gap or a hanging indentation there. Items with no blank line between them split at each marker of the same kind and indentation;
   - `definition`: a term on its own line, behind a list marker or not, or followed by two or more spaces, with the remaining lines at one deeper indentation and filled;
   - `paragraph`: lines after the first share one indentation, are filled, and draw nothing;
   - `code`: everything else, layout kept. Tables drawn in text are `code`. Lines of 66 columns or more with an even right edge are text, unless more than a third of them have a gap of four spaces, as the cipher suites of RFC 5246 have.

   *Filled*: the next line's first word would not have fitted within 63 columns, on all lines or on three for every one that fails. Sentences count as filled within their own widest line too, since some pages are 52 columns wide. A sentence right above a figure or a definition in `::=` is a paragraph of its own.
7. **Paragraph across a page break**: joined when the last line is at least 35 characters long, the next page's first line has the same indentation, or stands below the text of an item whose first line ends the page, and has no list marker, and either the last line doesn't end a sentence or the next begins in lowercase.
8. **Joining lines**: with a space, but with nothing after a hyphen that follows a letter or digit: "application-" + "level" is "application-level". The space stays when the next word is exactly `and`, `or`, `nor`, or `to` (RFC 7540 § 6.8, "security- or privacy-sensitive"); "up-" + "to-date" has none (RFC 5545).
9. **Author addresses**: in a section of that name, the e-mail address is dropped from its line, and the line with it when only a label such as `EMail:` is left.
10. **Role**: a document with no heading at all is one section with role `body`, and so is a `Status of …` or `Copyright …` section that holds the document's text because no heading follows it.

`legal` is the `Copyright Notice` and `Full Copyright Statement` sections.

Where a page doesn't tell two things apart, the text is whole and its division can be wrong:

- RFC 733 has the name of the open section in the header of four pages, marked as a heading, so "A. Addresses" and "B. Address Lists" open a section each.
- RFC 675 lists its references as items 8 to 14 in the column of the text, and they are read as sections with those numbers.
- RFC 734 and 828 have titles in the column of their text, which are paragraphs, and so is a name such as "Acknowledgment" there.
- A sentence whose second line stands deeper than its first is read as a term with its description (RFC 197).
- A capital `O` is kept as the mark of an item. RFC 283 has it for a bullet, and in RFC 4861 § 4.2 it is the name of a flag.

### Keywords and definitions

- **Convention**: the first passage that says the keywords are "to be interpreted" in some way, else the first that names at least two and what they mean. Contents, references, acknowledgements, indexes, and lists of changes are not looked at. `caseRule` is `any` when the document gives lowercase the same weight (RFC 2865, "whether capitalized or not"), or defines the words in lowercase and says nothing of case. Otherwise it is `upper`. RFC 1122, 1123, 1288, 1661, 1812, 2131, and 2821 define the words themselves. RFC 791, 1035, and 3986 declare none, and neither does RFC 2181, which says it doesn't use them. A convention inside a program, such as the comment of a YANG module, is that program's. Under `any`, a lowercase keyword counts only when the quote names the word.
- **Tagged keywords**: `span.bcp14`, in RFC 8650 and later. 445 in RFC 9110, 511 in RFC 9846. Earlier RFCs match in text, outside `code`.
- **Definitions**: `definition` blocks in sections whose heading names terminology, by the rule in [`design.md`](../design.md#definitions). RFC 2616 § 1.3 yields its terms this way; RFC 5280 yields none.

### Traps

| Rule | Example |
|:--|:--|
| A heading span is not always a heading | RFC 768 marks "28 Aug 1980" as section 28; RFC 1035 § 4.2 marks "25 (SMTP). If this bit" as section 25 |
| A wrapped heading has two spans, the second with no anchor | RFC 6749 § 10.16, "… Resource Owner in Implicit" + "Flow" |
| Old RFCs have headings with no span | RFC 959: 8 spans, 47 numbered sections; RFC 1123: 8 and 149 |
| A page header can sit outside the grey span | RFC 791 page 11, "Internet Protocol" |
| Five-digit numbers | RFC 10107 |
| One obsoleted RFC, several successors | RFC 2616 |
| Superscripts change numbers when flattened | RFC 9846 § 5.2, `2^14` |

## IETF Internet-Drafts

### Catalog

`GET https://www.ietf.org/id/all_id2.txt`, tab-separated, `#` lines are comments, 17 columns, 45,151 rows. Daily. Read columns by position and ignore any past the seventeenth. The last line is `# end`: without it the file was cut off, and the load fails.

| Field | From |
|:--|:--|
| `id` | column 0 without its `-NN` |
| `aliases` | column 0 itself |
| `version` | `NN` |
| `title` | column 13 |
| `authors` | column 14, names only: cut each entry at `<`. A name that stands there with two addresses (113 rows) counts once |
| `group` | column 7 |
| `adopted` | the name starts `draft-ietf-`, `draft-irtf-`, or `draft-iab-` (897, 36, and 5 active) |
| `published` | column 6 (malformed in 19 rows: absent) |
| `url` | `https://datatracker.ietf.org/doc/{name}/` |
| `textUrl` | as under Fetch |
| `indexable` | false |

The list holds no abstract. `https://datatracker.ietf.org/doc/{name}/doc.json` has it, with `expires`, and `rev_history`, whose entries can carry another name: an earlier one of the same draft, that of the draft which replaced it, or the RFC it became. Only entries under its own name are its revisions. Reading it is this adapter's `detail()`.

### Currency

| Column 2 | Rows | `isCurrent` | `isDraft` | Relations |
|:--|--:|:--|:--|:--|
| Active | 4,178 | true | true | |
| Expired | 25,572 | false | true | |
| RFC | 8,416 | false | false | `supersededBy`: the RFC in column 4, or the end of its chain |
| Replaced | 6,932 | false | true | `supersededBy`: follow column 5 to a draft that isn't Replaced, then to its RFC. 3,897 end at an RFC, 1,474 at an active draft, 1,555 at an expired one |
| Withdrawn by Submitter, Withdrawn by IETF | 29, 23 | false | true | |
| empty | 1 | row skipped | | |

`expiresOn` is column 6 plus 185 days, only for an Active draft whose column 3 starts `I-D Exists`, and only until that day is over. The IESG and the RFC Editor suspend expiry: 44 of the 72 active drafts older than 185 days are in `RFC Ed Queue`. `doc.json` gives the exact date and wins when it was read.

### Fetch

Drafts aren't indexed, so every read of one is a caller read. `https://www.ietf.org/archive/id/{name}-{NN}.html`, for any revision. An active draft's column 12 says whether HTML exists (3,796 of 4,178; one more row says nothing). For others ask for `.html` first, and on **404** for `.txt`. A 404 on both means the archive doesn't have it: `broken_link` for the latest revision, since some drafts of the 1990s are missing, and `no_such_version` for any other. The error page is a 78 KB HTML document, so test the status, never the body.

### Parse

HTML is `xml2rfc`. Text is `pagetext`. Section ids, keywords, and definitions are as for RFCs.

### Traps

| Rule | Example |
|:--|:--|
| Early revisions have no HTML | `draft-ietf-httpapi-idempotency-key-header-00` is text only, `-07` has HTML |
| The state `Active` outlives the expiry date | `draft-accilent-at-sign-00`, dated 2010-07-30 |
| A draft can change its name | the draft above began as `draft-idempotency-header` |

## W3C

### Catalog

1. `GET https://api.w3.org/specifications?items=1000&page={n}&embed=1`, two pages, 1,726 records. Daily.
2. `GET https://api.w3.org/specifications/{shortname}/supersedes?embed=1` for the records that have `_links.supersedes` (39). Weekly, as the list `w3c-superseded`, which needs `w3c` first. **These name 41 specifications that the list leaves out**, such as `dom40`, `selectors-api`, and `vocab-dcat-2`. Add each as an entry; its own record is at `/specifications/{shortname}`.

| Field | From |
|:--|:--|
| `id` | `shortname`, with `w3c-` before one that has only letters: `w3cId()` in `domain/reference/urls.ts` |
| `aliases` | the last path segment of `shortlink` when it differs (`did-core` for `did-1.0`); `title`; for WCAG, `WCAG 2.2` |
| `title` | with entities decoded |
| `abstract` | `description`, tags stripped |
| `group` | absent |
| `series` | last segment of `_links.series.href` |
| `version` | `series-version` (706 have one). Where that is the number of a part, the version in the title, if any: `soap12-part1` is 1.2, `xmlschema11-1` is 1.1, `xmlschema-1` has none |
| `published` | the date in `_links.latest-version.href` |
| `currency.status` | `_links.latest-version.title` |
| `url` | `shortlink`. Eight entries share one in pairs (`png-1` and `png-2`): the newer has it, and the older gets the page of its publications, `https://www.w3.org/standards/history/png-1/` |
| `textUrl` | the short URL in the list, which gives a version's date and not its dated name; the dated URL once `detail()` or `versions()` has read it. The short URL is never read; see Fetch |
| `indexable` | Recommendation, Statement, Candidate Recommendation Snapshot and Draft, Working Draft, First Public Working Draft: 733, or 730 without the three whose series is WHATWG's `html` or `dom` |

`seriesDefault`: the highest `version` among Recommendations; with none, among Candidate Recommendations; with none, among the rest that aren't Retired. Of several parts it is Part 1. `wcag` gives `WCAG22` and `css-grid` gives `css-grid-2`. Webref's `currentSpecification` is not used: it names drafts (`webauthn-4`, `did-1.1`).

### Currency

| Status | Entries | `isCurrent` | `isDraft` |
|:--|--:|:--|:--|
| Note | 531 | true | false |
| Retired | 336 | **false** | false |
| Recommendation | 318 | true | false |
| Working Draft | 265 | true | true |
| Draft Note | 118 | true | true |
| Candidate Recommendation Draft | 69 | true | true |
| First Public Working Draft | 52 | true | true |
| Candidate Recommendation Snapshot | 26 | true | true |
| Draft Registry | 8 | true | true |
| Statement | 3 | true | false |

**W3C's `html` and `dom` series are WHATWG's.** `/TR/html/`, `/TR/html52/`, and `/TR/dom/` redirect to the WHATWG specs. Every entry in them takes `series` `whatwg-html` or `whatwg-dom`, with `editionInForce` and `newerInSeries` set to the WHATWG entry, which is the `seriesDefault`. The list `whatwg` is therefore needed first.

1,386 of the 1,726 are current. The 41 superseded specifications are not.

- `supersededBy`: the `supersedes` records, inverted. W3C states no successor for most Retired specifications, HTML 4.01 among them.
- `newerInSeries`: later entries of the same `series` that aren't Retired. Later is a higher `version`, compared number by number; where W3C gives none, the level that ends the short name (`css-transitions-1`, `pointerevents4`); and where one of the two has neither, a later date (PNG 1 and 2 before PNG 3, SPARQL 1.0 before 1.1). A part is compared only with the same part. A four-digit year is compared only with years: the `css` series mixes levels (`CSS2`, 2.1) with snapshots (`css-2026`). Drafts are listed and carry `status`.
- A Retired document whose dated URL holds `SPSD-` calls itself a Superseded Recommendation (HTML 4.01). Use that as `status` once the version record has been read. Any other stays `Retired`.

### Fetch

- **Current**: `GET {_links.latest-version.href}` returns `uri`, the dated URL. Fetch that. It never redirects and never changes status. The short URL can move to another version of the series.
- **Versions**: `/specifications/{shortname}/versions?embed=1`, newest first, with `date`, `status`, and `uri`. A date picks the newest version on or before it.
- Background reads use the API and the dated `/TR/` URLs. Never add a query to `/TR/`.
- **404** from the API: no such short name. From a dated URL: no such version.
- **Several pages.** Specifications before about 2010 can be split, with the table of contents linking to files beside the entry page. HTML 4.01 has 31. Follow those links in order, same directory only, at most 100 pages. A link can have no extension: `refs` in SVG Tiny 1.2, `Tiny/feature` in Mobile SVG. A single section is read from the page its table-of-contents link names, and `partial` is true. The first chapter and those on conformance, conventions, notation, or terminology are read with it. When these don't say how the keywords are to be read, every page is read, since that decides what is a requirement on each of them. HTML 4.01 prints no numbers, so § 17.6 is found by counting the lists of its contents.
- **A chapter that is something else** fails: a page that has none of the places its contents name on it, and no heading that they name.
- **A page that was cut off** fails. One without `</html>` is whole when nothing but `body` is open at its end and the last place its contents name on it was read.

### Parse

Three profiles: `respec`, `bikeshed`, `xmlspec`. A page without a generator is chosen by its markup: numbers marked with `.secno` and `section` elements, `respec`; marked numbers alone, `bikeshed`; `div.div1` or neither, `xmlspec`. `id` is the heading's or section's anchor (`grid-concepts`), since numbers change between versions; `number` is what the page prints. In a specification of several pages, a numbered section without an anchor, or whose anchor is on several pages, takes its number as `id`: SVG 1.1 has sixteen `#Introduction`.

- **`respec`**: the anchor is the `section` id, else the heading's. `div.head` before the first section is `front`; headings inside it are paragraphs. An example is `informative`; its title is a paragraph before its code.
- **`bikeshed`**: `.note`, `.example`, and `.issue` are informative, `.advisement` is a `note` that isn't. `dl.domintro` is informative.
- **`label`**, in both: `example` on every block inside `.example`; `issue` on `.issue` and `.ednote`; `warning` on `.warning`, `.critical`, and `.advisement`. The printed word ("Example 3", "Warning") stays in the text.
- **`xmlspec`**: anchors are `<a name>` inside the heading. XML 1.0 marks the word "Definition" and gives the term as the link's `title`, and XSLT 3.0 does so on an empty link. `em.RFC2119` (OWL 2), `span.rfc2119` (XML Schema 1.1, the Character Model), and `span.verb` are tagged keywords too: XSLT 3.0 writes the last in lowercase and shows them in capitals. The names above its productions ("Encoding Declaration") are paragraphs, so that § 4.3.3 keeps its text. `.illegal-example` in HTML 4.01 and CSS 2 is a `counter-example`, and `.annotation` in SVG 2 a note. A chapter that opens with its own contents takes the text after them. A single capital before a heading is a number only inside `div.back` ("D Expansion of Entity and Character References").
- **WCAG**: a success criterion is a section with number `1.4.11`. WCAG 2.0 has no heading element for them: `div.sc` is the section and its first `strong.sc-handle` the heading. WCAG 2.0 declares no keyword convention, so it has no `convention`. `profiles` is every level whose claim includes the criterion: `A` gives `A`, `AA`, `AAA`; `AA` gives `AA`, `AAA`. `conformanceLevel` is the `(Level AA)` in its first blocks: 61, 78, and 86 criteria in 2.0, 2.1, and 2.2. Criterion 4.1.1 in 2.2 has no level and is `withdrawn`. The page carries all of it, so no separate WCAG data file is read.
- `legal` is the copyright paragraph of `front`, or the paragraphs when each holder has one (Identity for WebRTC 1.0). `copyright` has the line of every holder. `licence` is the W3C Software and Document License when that paragraph links it and not the document licence. 15 of 130 pages compared link both, XPath 1.0 and HTML 4.01 among them: their text is under the document licence, and the software beside it under the other. `attribution.statusText` is the status and date line, which the W3C licence requires.

### Keywords and definitions

- **Convention**: found as for RFCs, usually under Conformance. One that begins "In this section" is not the document's (XSL 1.1 § 8). One can name a single keyword: 'The key word "must" in this document' (Progress Events). `caseRule` is `any` when the document says the words "do not appear in all uppercase letters", as CSS modules do.
- **Tagged keywords**: `em.rfc2119` (226 in DID Core). Bikeshed tags none: match in text.
- **Steps**: `algorithm` is true for ordered items inside `.algorithm` or `[data-algorithm]`, and for an ordered list introduced by a block that ends in a colon and says `step`, `steps`, `algorithm`, or `procedure`.
- **Definitions**: webref, `https://raw.githubusercontent.com/w3c/webref/main/tr/index.json` (421 specifications, 374 with terms) and `ed/index.json` (775), then `{ed|tr}/dfns/{shortname}.json`. Each file is a part of the list `webref`, named by its path: `webref/ed/fetch`, `webref/tr/css-grid-2`. The list itself comes from both indexes and has no validator. W3C specs use `tr`: all 374 short names there are W3C's, and `w3cId()` gives their ids. WHATWG's 27 and `ecmascript` and `ecma-402` use `ed`. The other 167 files under `ed` are for documents the catalog doesn't hold and are not read. Order: WHATWG, Ecma, then W3C Recommendations. Each has `id`, `linkingText`, `localLinkingText`, `type`, `for`, `access`, `informative`, `heading`, and `definedIn`. It has no definition text: `text` is the block that holds the id, with the list after it when that block ends in a colon. All 148 ids of CSS Grid 2 are found in the page, each under the heading webref names. A specification webref doesn't cover uses `dfn` elements, and `<a id title>` with no `href` in `xmlspec`.

### Traps

| Rule | Example |
|:--|:--|
| One specification, two short names | API `did-1.0`, page `/TR/did-core/` |
| The short URL is not the document | `/TR/dom40/` lands on `dom.spec.whatwg.org` |
| The list omits superseded specifications | `vocab-dcat-2` |
| Nothing supersedes an old version that W3C keeps | WCAG 2.0: `newerInSeries`, not `supersededBy` |
| A webref `type` can be `constructor`: key lookups with a `Map` | Fetch has 111 |
| A term defined more than once in one block keeps every id | WebAuthn § 4 |
| "Change on Request" is a criterion, not a change log | WCAG 3.2.5 |

## WHATWG

### Catalog

The entries of webref's `ed/index.json` whose `organization` is `WHATWG`: 27. Daily.

| Field | From |
|:--|:--|
| `id` | `whatwg-` + `shortname` |
| `aliases` | `shortTitle`, `title`, `{shortname}.spec.whatwg.org` |
| `published`, `version` | `date`; `revision`, a commit |
| `url`, `textUrl` | `url` |
| `indexable` | true |

`revision` is absent for `html`: read the commit from the `commit-snapshots/{sha}` link on its first page. `bluetooth-scanning` is a second page on Bluetooth's host.

### Currency

`Living Standard`: current, not a draft. `bluetooth-scanning`, a page of Web Bluetooth's repository, is a `Draft Community Group Report`: a draft. A commit snapshot or Review Draft is read as a version of the entry, with `isCurrent: false`.

### Fetch

| What | URL | 404 means |
|:--|:--|:--|
| Now | `https://{spec}.spec.whatwg.org/` | no such spec |
| A commit | `/commit-snapshots/{40-hex sha}/` | no such commit; short hashes don't work |
| A Review Draft | `/review-drafts/{YYYY-MM}/` | none that month |
| A date | `https://api.github.com/repos/whatwg/{spec}/commits?until={ISO time}&per_page=1`, then the commit | an empty array: before the first commit |

Match a date on `commit.committer.date`; the author date can be earlier. Today and any later day are the text as it is now, without a request.

**Stated changes** between two versions are the commits between them: `/commits?sha={newer}&since={time of the older}&per_page=100`, one request. `title` is the first line of the message and `text` the rest. With 100 back, `more` is `https://github.com/whatwg/{spec}/compare/{older}...{newer}`.

**Commit snapshots and Review Drafts are caller reads only**, one at a time, for a version the caller named or a date a comparison was given. The index and the refresh read living text and nothing under `/commit-snapshots/`, `/review-drafts/`, or `/branch-snapshots/`.

**The HTML Standard is read from `https://html.spec.whatwg.org/multipage/`.** The first page's table of contents links 60 pages in order. For one section, `/multipage/fragment-links.json` maps an id to its page: 73,591 ids, 61 pages. Read that page and set `partial`. The index reads every page of the multipage copy in order as one document. A page name that doesn't exist is a 404. Snapshots of HTML are one page of about 13 MB.

### Parse

`bikeshed`. The HTML Standard is made with another generator that writes the same classes. Differences there: `</p>` is omitted, support panels are `div.mdn-anno`, the previous and next links are in `nav`, and algorithms are marked `data-algorithm`.

`id` is the heading id. `.warning` and `.critical` are informative notes, labelled as under W3C § Parse. All 83 headings that webref lists for Fetch, apart from the title and contents, match by id, title, and number.

`legal` is the `Intellectual property rights` section.

### Keywords and definitions

- **Convention**: a WHATWG spec that says nothing uses the Infra Standard's, which applies to "any document that uses this standard". Quote Infra § Conformance and § Algorithm conformance and link there. `caseRule` is `any`.
- **Steps** are requirements without a keyword: `algorithm`, by the W3C rule. Fetch marks 1,182 ordered items and HTML 10,327. Items the markup leaves unmarked stay unmarked.
- **Definitions**: webref `ed/dfns/{shortname}.json`. All 545 ids of Fetch are found in the page, each under the named heading. `localLinkingText` and `access: private` mark terms used only inside the spec.

### Traps

| Rule | Example |
|:--|:--|
| A term's id and a heading's id differ by a suffix | Fetch `#cors-preflight-fetch` is § 4.8, `#cors-preflight-fetch-0` the term in it |
| Optional end tags are left out | DOM, 2,909 `li` |
| A cited fragment can be on any page | `the-form-element` → `forms.html` |

## Ecma TC39

### Catalog

There is no list of editions. The server holds the known ones, ECMA-262 5.1 to 17 (2026) and ECMA-402 up to 13 (2026), and once a day asks for the next: `https://262.ecma-international.org/{n+1}.0/` and `https://402.ecma-international.org/{n+1}.0/`. A 200 adds an edition.

| Field | Value |
|:--|:--|
| `id` | `ECMA262-2026`, `ECMA402-2026`, `ECMA262-draft`, `ECMA402-draft` |
| `aliases` | `ES2026`, `ES17`, `ECMAScript 2026`, `ECMA-262 17th edition`; `ES5` is 5.1 |
| `series` | `ECMA262`, `ECMA402`; `seriesDefault` is the latest edition |
| `published` | the month in the title line, "ECMA-262, 17th edition, June 2026" |
| `textUrl` | `https://262.ecma-international.org/17.0/`; `https://402.ecma-international.org/13.0/` |
| `indexable` | the latest edition of each |

The year of an edition is 2009 + n from the sixth on.

### Currency

| Entry | `status` | `isCurrent` | `isDraft` |
|:--|:--|:--|:--|
| Latest edition | `Ecma Standard` | true | false |
| Earlier edition | `Ecma Standard` | false | false |
| `tc39.es` | `Draft` | true | true |

An earlier edition has `editionInForce` set to the latest edition, which is also in its `newerInSeries`. `supersededBy` stays empty. The draft is in the latest edition's `newerInSeries`. The bare host serves the latest edition, so never use it as a versioned URL.

### Fetch

An edition is one page: 8.3 MB for the seventeenth. The draft is `https://tc39.es/ecma262/multipage/`, whose menu links 38 pages as `{page}.html#{clause id}`; that menu is the map from clause to page. It prints "SS:" and "RS:" for "Static Semantics:" and "Runtime Semantics:" in 279 lines, so a heading is compared with the link's `title`. An id it lacks, such as a term's, is in `https://tc39.es/ecma262/assets/js/multipage.js` (34,484 ids), with which the pages send on old links; 506 ids of productions stand on two pages, and the first in the script is the chapter's, the other Annex A's. If that script is gone or changes its form, every page is read. `https://tc39.es/ecma402/` is one page. Editions have no multipage copy (404). A 404 on an edition: not published.

Background reads of `262.ecma-international.org`, the daily check for a new edition included, are at least 10 seconds apart. A caller read of an edition goes ahead of them.

### Parse

`ecmarkup`. A section is an `emu-clause`, `emu-annex`, or `emu-intro`, and `section` in 5.1 and 6.0. `id` is its id (`sec-array.prototype.flat`), `number` the `secnum` text. A second heading in the same clause is a paragraph ("Syntax").

- `emu-alg` steps are `list_item` with `algorithm: true` and `depth`. `marker` cycles `1.`, `a.`, `i.` by nesting for six levels, from `start` when given, and everything deeper is `i.`. A `nested-*` class starts the cycle deeper. Computed numbers match all 13,645 that the sixteenth edition prints, and 14,195 of the seventeenth's 14,218: in the rest, the page prints nested numbers in another order.
- A block of `emu-grammar` or `emu-production` is `code`, one right-hand side per line. Inside a paragraph or a step it is text. Some editions leave the space between two symbols to a style sheet, so the reader puts it there.
- A raised exponent is written `**`, as the drafts do: `2**32`, `2**(bits - 1)`.
- Editions before Ecmarkup print "(informative)" in front of an annex's name. It is not part of the heading.
- `emu-note` is an informative note.
- `emu-annex` without `normative` is informative. A nested annex inherits.
- `legal` is `Copyright & Software License`. Ecma requires the full notice to be viewable. ECMAScript 2015 prints it on the title page, from the line "COPYRIGHT NOTICE" on.
- "Changes to FunctionDeclarationInstantiation" and its like in Annex B are steps that browsers follow: role `body`.

### Keywords and definitions

No convention is declared, and no keyword is tagged. The text uses lowercase `must` and `shall`, and its algorithm steps are the requirements. `convention` is absent. "Normative Optional" and "Legacy" are printed above the heading of a clause and become its first paragraph. Definitions are webref `ecmascript` and `ecma-402`, matched to the draft; an edition uses its own `dfn` elements (388).

### Traps

| Rule | Example |
|:--|:--|
| Attributes have no quotes on `tc39.es` | `<emu-clause id=sec-array.prototype.flat …>` |
| Editions print step numbers and exponent signs in hidden spans, the draft doesn't | the edition has `2<span aria-hidden="true">**</span><sup>53</sup>`. Skip the span and write `**` in both, so the two compare equal |
| Annex B is normative and its subclauses carry no attribute | § B.1 |
| A clause can hold text after its subclauses | ECMA-402, 64 blocks |

## OpenID

### Catalog

`GET https://openid.net/developers/specs/`. Daily. Every link to `/specs/*.html`, once each: 89 pages. The `h4` above a link says what it is. A link with a fragment is a citation in another specification's description: it gives a page no title, and a status only when no other link does.

**An entry is a numbered specification, 63 in all.** Its `id` is the file name without `.html` and without a trailing `-final`, `-ID3`, `-errata1`, or `-03`. The pages that share it are its versions.

| Field | From |
|:--|:--|
| `title` | the first link text among its pages that names no stage; the page's own title, from `detail()`, when there is none |
| `series` | the id without `-1_0` |
| `version` | the number, `1.0` |
| `textUrl` | the page with no suffix when it is listed under Final or Errata; else the highest `-errata`; else `-final`; else the page with no suffix; else the highest `-ID`, then the highest number |
| `published` | the page's own date line, from `detail()`. One page prints none |
| `indexable` | true, except Obsolete |

`seriesDefault`: the highest number under Final or Errata; with none, the highest Implementer's Draft; with none, the highest of the rest.

Aliases for common names: `OIDC Core`, `OIDC Discovery`, `FAPI 2.0`, `CIBA`, `OID4VP`, `Shared Signals Framework`. `FAPI 1.0` is its two parts.

**A version is named by its page first**: `errata1`, `final`, `id3`, `02`. The list calls Back-Channel Logout its second errata set, and the page says it is the first. A draft without a number is named by its date.

**`versions()`** is the pages on the list, and the earlier ones it leaves out: the addresses of lower errata sets, of `-final`, and of lower Implementer's Drafts follow one pattern. Each page is read for its date, up to 10 requests. Two pages of one day are one text. In 15 specifications the page without a suffix and the one of the last Implementer's Draft are such a pair: both versions are the latest, so that a citation of either is current.

**A page that only says its specification was renamed** (`fapi-grant-management`) has no text. `detail()` gives the new one as `supersededBy`.

### Currency

| Heading on the list | `isCurrent` | `isDraft` | `status` |
|:--|:--|:--|:--|
| Final Specifications | true | false | `Final` |
| Errata Corrections | true | false | `Final, incorporating errata` |
| Implementer's Drafts | true | true | `Implementer's Draft` |
| Obsolete Drafts | false | false | `Obsolete` |

A page listed under several headings takes the first of Errata, Final, Implementer's, Obsolete. A `-final` page beside an errata set is an earlier version of the same entry. `newerInSeries` compares numbers within `series`.

### Fetch

`https://openid.net/specs/{file}.html`, allowed for background reads. The page with no suffix changes when an errata set is approved; `openid-connect-core-1_0-errata2.html` is the same page fixed in place. **404** is a 125 KB HTML page: no such file.

### Parse

- **`xml2rfc-legacy`**, by the page's generator. Version 1 (OpenID Connect Core, Discovery, Registration) has `h3` headings holding number and title, after `<a name="rfc.section.3.1.3.2">` and often a named anchor. Version 2 has `h1` headings, and so has version 3 where it names itself `xml2rfc version 3.9.0`. All sections stand at one tag, so the number gives the level. `id` is the number. `anchor` is the last named one, else `rfc.section.…`. Layout tables (`summary="layout"`) are not tables, a caption in a table of its own is a paragraph, and each reference is a `definition`.
- **`xml2rfc`** (FAPI 2.0 and other newer ones): as for RFCs. `section-note-*` sections are body text: FAPI 2.0's "Notational conventions" is one.
- `legal` is the `Notices` section.

### Keywords and definitions

Convention: as for RFCs, or, for specifications in ISO style, a block with "shall" and "ISO Directive". FAPI 2.0 is the example: `caseRule` is `any`, and it names "shall", "should", "may", and "can". Its lowercase "required" and "recommended" are prose, and don't count. No keyword is tagged. Definitions: `definition` blocks under `Terminology` (Core § 1.2).

### Traps

| Rule | Example |
|:--|:--|
| A reference link repeats the reference in a hidden tooltip | Core: 18,766 characters |
| The two Core pages are one specification | `openid-connect-core-1_0.html` incorporates errata set 2, `…-final.html` is the 2014 text |

## OpenAPI

### Catalog

`GET https://spec.openapis.org/oas/`, `/arazzo/`, and `/overlay/`, a list each. Daily. The date of a release is on its own page, for `detail()`. Links to `v{x.y.z}.html`, and `v2.0`: 11 releases of OpenAPI, 3 of Arazzo, 3 of Overlay. Ignore links under `/schema`, `/meta`, and `/dialect`, and a release candidate (`v3.3.0-rc1.html`). Arazzo and Overlay share the host, the licence, and the parser.

`id` is `OPENAPI-3.1.1`, `ARAZZO-1.1.0`, `OVERLAY-1.2.0`; `series` the part before the version; `seriesDefault` the highest; aliases `OAS 3.1.1`, `OpenAPI 3.1` for the newest patch. All are `indexable`.

### Currency

| Entry | `isCurrent` | Relations |
|:--|:--|:--|
| Newest patch of its minor version (2.0, 3.0.4, 3.1.2, 3.2.1) | true | `newerInSeries`: the newest patch of each later minor |
| Earlier patch (3.1.1) | false | `editionInForce`: that newest patch, also in `newerInSeries` with the newest patch of each later minor. `supersededBy` is empty |

`status` is `Published`. `isDraft` is false.

### Fetch and parse

`https://spec.openapis.org/{family}/v{x.y.z}.html`. `latest.html` is the same page as the highest version and is not used. **404**: no such version.

`respec`. `id` is the section id, `number` is printed. Every "Fixed Fields" heading has its own id. The Reference Object section is body text. The version's licence line is in § Version, and the copyright line in `front`.

Convention under § Version (BCP 14, `upper`). Tagged keywords: `em.rfc2119`, 392 in 3.2.1. Definitions: under § Definitions, where a version has one, each heading is a term and its first paragraph the definition (3.0.3 § 3). 3.2.1 has none.

## JSON Schema

### Catalog

`GET https://json-schema.org/specification-links`. Daily. Links to `.html`, `.pdf`, and `.txt` under `/draft…`, grouped by the heading above them: 26 documents, 18 in HTML, 6 PDF, 2 text.

`id` is `JSONSCHEMA-{CORE|VALIDATION|HYPERSCHEMA}-{release}`, release `2020-12`, `2019-09`, `draft-07`, and down to `draft-00`. The part comes from the file name: `validation`, `hyperschema` or `hyper-schema`, else core. `series` is the id without the release. PDF and text ones have no `textUrl` and are not `indexable`. The list prints no titles: `title` is `JSON Schema Core Draft 2020-12` until the document has been read, which gives its title, date, and abstract.

### Currency

- The release of the first heading (2020-12) is current and is the `seriesDefault`. Every other one is not, with `editionInForce` and `newerInSeries` pointing at the same part of the current release and `supersededBy` empty. Hyper-Schema has none in 2020-12: its last, 2019-09, stays current and is its series' default.
- **Group:** `JSONSCHEMA-2020-12` is the Core and Validation documents of that release, and so for each release that has both.
- Documents under an "Obsolete Draft … Documents" heading are versions of the entry with the same release and part, not entries. The one in force has the release as its version, `2020-12`, and the others their file name, `draft-bhutton-json-schema-00`, with the status `Obsolete`. An address of one leads to that version.
- `status` is the release's own name, `Draft 7`. These are drafts by name only: `isDraft` is false for a published release.

### Fetch and parse

Drop `.html` from the link: the site answers 308 to the address without it. **404**: no such document. Relative links on the list page start with `../`.

`xml2rfc` for 2020-12, `xml2rfc2` for draft-04 to 2019-09 and for 2020-12's first printing, `xml2rfc1` for draft-01. A page must print its own file name. In `xml2rfc2` every heading is `h1`, so level comes from the number. `id` is the number. Comments marked `[CREF5]` have their text in a tooltip and are left out.

Convention § 2 (RFC 2119, `upper`). No keyword is tagged. Definitions: `definition` blocks and §§ 3 to 4. Under "Definitions" and "Core Terminology" a heading is a term and its first paragraph the definition, unless the heading names several.

## GraphQL

### Catalog

`GET https://spec.graphql.org/`. Daily. Links `./{Month}{Year}` with a date beside each (8 releases, July 2015 to September 2026), and `./draft`.

`id` is `GRAPHQL-2026-09` and `GRAPHQL-draft`; aliases `GraphQL September 2026`, `September2026`; `series` `GRAPHQL`; `seriesDefault` the latest release; `published` the date given. All are `indexable`.

### Currency

The release that the list marks "Latest Release" is current. The others are not: `editionInForce` is the marked one, which is also in `newerInSeries`, and `supersededBy` is empty. The draft is current and a draft, and is in the newest release's `newerInSeries`. `status` is `Release` or `Working Draft`.

### Fetch and parse

`https://spec.graphql.org/{Month}{Year}/` and `/draft/`, with the final slash: the address without it answers 301. **404**: no such release.

`spec-md`. A section is a `section`; `id` is its id (`sec-Names`), and the number is in `.spec-secid`. `h6` headings under `section.subsec` have no number and are sections. Until 2018 these are paragraphs in bold ("Semantics"). The contents list is a `nav` whose heading is `div.title`.

- `.spec-production` is `code`, one alternative per line, the rows of a "one of" table included. The items of `.spec-algo` and `.spec-semantic` are `algorithm` steps (496 in September 2026).
- **The style sheet prints words that carry meaning.** Without them, "any character but not a quote" reads as a character and then a quote. They are in the text as a browser shows them: `one of`, `but not … or …`, `[lookahead ≠ …]`, `[if not Const]`, the brackets and commas of parameters, and the colons after a name.
- `.spec-note` is an informative note.
- **`pre.spec-counter-example` shows what is invalid.** Its label, "Counter Example № 28", is the first link inside the `pre`. Emit it as its own informative paragraph before the code, as for examples, so the code is exact, and set `label: 'counter-example'` on both (§ Block Strings).

### Keywords and definitions

The releases of 2015 and 2016 carry the 3-clause BSD text, and `licence` says so for them. `copyright` has both holders' lines.

Convention: Appendix: Conformance. `caseRule` is `any`: "These key words may appear in lowercase and still retain their meaning". Steps have the requirement level of their algorithm. Definitions: `dfn` elements, 34 in September 2026 and 3 in October 2021, and the headings themselves.

## Counts to check against

For each page: sections, numbered and informative ones, blocks by kind, tagged keywords, and terms marked with `dfn`. *Visible* and *Kept* are characters other than whitespace on the page and in sections and blocks. The gap is the title and the items under § Left out of the text. Living pages (WHATWG, `tc39.es`, drafts) were read on 2026-12-23.

| Page | Sections | Numbered | Informative | paragraph | list_item | definition | note | code | table | Keywords | Terms | Visible | Kept |
|:--|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| RFC 1 | 22 | 5 | 0 | 35 | 12 | 0 | 0 | 26 | 0 | 0 | 0 | 12,752 | 12,332 |
| RFC 768 | 9 | 0 | 0 | 16 | 5 | 0 | 0 | 4 | 0 | 0 | 0 | 3,700 | 3,478 |
| RFC 791 | 21 | 16 | 0 | 275 | 15 | 40 | 0 | 55 | 0 | 0 | 0 | 59,918 | 57,769 |
| RFC 959 | 50 | 47 | 0 | 426 | 13 | 7 | 0 | 72 | 0 | 0 | 0 | 90,245 | 86,082 |
| RFC 1035 | 74 | 71 | 0 | 246 | 75 | 58 | 0 | 120 | 0 | 0 | 0 | 82,951 | 78,835 |
| RFC 1149 | 7 | 0 | 0 | 8 | 0 | 0 | 0 | 2 | 0 | 0 | 0 | 2,314 | 2,218 |
| RFC 2119 | 12 | 9 | 0 | 14 | 0 | 0 | 0 | 2 | 0 | 0 | 0 | 3,455 | 3,272 |
| RFC 2616 | 262 | 256 | 0 | 981 | 214 | 66 | 0 | 167 | 0 | 0 | 0 | 316,683 | 305,983 |
| RFC 3986 | 84 | 74 | 0 | 236 | 38 | 5 | 0 | 115 | 0 | 0 | 0 | 103,182 | 98,599 |
| RFC 5280 | 117 | 110 | 0 | 557 | 262 | 1 | 0 | 352 | 0 | 0 | 0 | 253,636 | 241,820 |
| RFC 6749 | 125 | 119 | 0 | 355 | 151 | 100 | 0 | 54 | 0 | 0 | 0 | 120,374 | 116,108 |
| RFC 7230 | 107 | 100 | 0 | 518 | 66 | 4 | 0 | 97 | 0 | 0 | 0 | 157,199 | 149,598 |
| RFC 7231 | 157 | 150 | 0 | 563 | 103 | 14 | 0 | 88 | 0 | 0 | 0 | 177,332 | 169,016 |
| RFC 8174 | 11 | 5 | 0 | 18 | 3 | 0 | 0 | 5 | 0 | 0 | 0 | 4,343 | 4,080 |
| RFC 8446 | 140 | 133 | 0 | 631 | 237 | 8 | 0 | 266 | 0 | 0 | 0 | 242,632 | 232,572 |
| RFC 8650 | 33 | 26 | 10 | 115 | 42 | 35 | 0 | 19 | 5 | 26 | 0 | 31,826 | 31,434 |
| RFC 9000 | 218 | 211 | 0 | 1,055 | 372 | 205 | 8 | 49 | 7 | 556 | 0 | 306,134 | 304,637 |
| RFC 9110 | 310 | 302 | 0 | 1,210 | 518 | 574 | 33 | 161 | 12 | 445 | 0 | 378,365 | 376,158 |
| RFC 9111 | 75 | 67 | 0 | 255 | 148 | 74 | 5 | 12 | 2 | 114 | 0 | 64,559 | 64,024 |
| RFC 9112 | 82 | 74 | 0 | 279 | 112 | 155 | 3 | 38 | 3 | 149 | 0 | 84,046 | 83,448 |
| RFC 9293 | 90 | 83 | 0 | 523 | 361 | 223 | 0 | 19 | 8 | 152 | 0 | 167,027 | 165,968 |
| RFC 9700 | 85 | 78 | 0 | 273 | 171 | 57 | 0 | 12 | 0 | 124 | 0 | 97,103 | 96,519 |
| RFC 9846 | 144 | 137 | 0 | 526 | 302 | 247 | 0 | 89 | 5 | 511 | 0 | 252,419 | 251,411 |
| RFC 10107 | 20 | 13 | 0 | 34 | 18 | 15 | 0 | 0 | 0 | 0 | 0 | 8,809 | 8,672 |
| draft-ietf-httpapi-idempotency-key-header-07 | 30 | 22 | 0 | 77 | 78 | 18 | 0 | 9 | 0 | 38 | 0 | 17,555 | 17,230 |
| …-key-header-00.txt | 28 | 22 | 0 | 77 | 53 | 0 | 0 | 16 | 0 | 0 | 0 | 16,589 | 16,447 |
| draft-ietf-tls-rfc4346-bis-00.txt | 117 | 105 | 0 | 408 | 83 | 166 | 0 | 242 | 0 | 0 | 0 | 171,481 | 161,892 |
| /TR/WCAG20 | 99 | 80 | 8 | 161 | 164 | 97 | 132 | 0 | 0 | 0 | 0 | 78,293 | 75,936 |
| /TR/WCAG21 | 131 | 117 | 14 | 342 | 428 | 166 | 296 | 0 | 0 | 7 | 96 | 121,709 | 107,471 |
| /TR/WCAG22 | 142 | 128 | 16 | 377 | 441 | 183 | 328 | 0 | 0 | 7 | 101 | 131,073 | 114,976 |
| /TR/did-core | 120 | 104 | 39 | 387 | 239 | 165 | 47 | 48 | 10 | 226 | 70 | 194,209 | 178,101 |
| /TR/json-ld11 | 130 | 122 | 89 | 830 | 341 | 245 | 122 | 358 | 88 | 212 | 100 | 308,046 | 302,571 |
| /TR/wai-aria-1.2 | 256 | 106 | 20 | 961 | 908 | 239 | 182 | 37 | 167 | 444 | 90 | 356,054 | 342,457 |
| /TR/trace-context-1 | 59 | 55 | 11 | 153 | 122 | 18 | 0 | 16 | 0 | 95 | 1 | 39,374 | 39,223 |
| /TR/activitypub | 71 | 67 | 15 | 197 | 102 | 45 | 30 | 17 | 0 | 134 | 0 | 59,052 | 59,040 |
| /TR/css-grid-2 | 112 | 92 | 15 | 378 | 705 | 99 | 95 | 73 | 14 | 0 | 147 | 158,721 | 158,696 |
| /TR/webauthn-3 | 230 | 219 | 49 | 746 | 2,091 | 496 | 125 | 111 | 17 | 0 | 465 | 513,826 | 510,025 |
| /TR/xml | 72 | 67 | 10 | 358 | 98 | 56 | 20 | 39 | 39 | 193 | 69 | 104,484 | 104,438 |
| /TR/html401 | 7 | 0 | 0 | 11 | 413 | 8 | 0 | 0 | 0 | 0 | 0 | 12,449 | 12,344 |
| Infra | 52 | 40 | 0 | 336 | 623 | 30 | 42 | 0 | 2 | 0 | 210 | 70,438 | 70,433 |
| URL | 46 | 33 | 0 | 213 | 1,041 | 28 | 71 | 13 | 9 | 0 | 232 | 90,208 | 90,094 |
| Fetch | 85 | 62 | 7 | 510 | 2,504 | 229 | 213 | 43 | 7 | 0 | 541 | 244,976 | 244,749 |
| DOM | 94 | 82 | 0 | 704 | 2,979 | 249 | 134 | 58 | 2 | 0 | 1,067 | 277,866 | 276,636 |
| HTML `forms.html` | 14 | 13 | 9 | 116 | 88 | 39 | 7 | 24 | 1 | 0 | 41 | 45,166 | 39,505 |
| ECMA-262 17.0 | 2,267 | 2,260 | 27 | 3,241 | 15,410 | 0 | 1,599 | 1,714 | 103 | 0 | 388 | 1,801,997 | 1,691,487 |
| ECMA-262 draft, `indexed-collections.html` | 158 | 158 | 0 | 229 | 1,719 | 0 | 174 | 0 | 2 | 0 | 24 | 205,317 | 121,128 |
| ECMA-402 draft | 384 | 380 | 10 | 583 | 3,036 | 0 | 131 | 9 | 35 | 0 | 83 | 339,045 | 322,264 |
| openid-connect-core-1_0 | 189 | 185 | 0 | 455 | 370 | 273 | 0 | 59 | 5 | 0 | 0 | 219,750 | 199,650 |
| openid-connect-core-1_0-final | 187 | 183 | 0 | 447 | 356 | 245 | 0 | 59 | 5 | 0 | 0 | 210,863 | 190,913 |
| fapi-security-profile-2_0-final | 53 | 46 | 0 | 129 | 185 | 37 | 0 | 0 | 1 | 0 | 0 | 44,234 | 43,815 |
| OpenAPI 3.2.1 | 271 | 267 | 0 | 660 | 365 | 50 | 0 | 190 | 50 | 392 | 0 | 224,559 | 224,532 |
| OpenAPI 3.1.1 | 213 | 209 | 0 | 450 | 259 | 44 | 0 | 194 | 50 | 299 | 0 | 158,558 | 158,031 |
| OpenAPI 3.0.3 | 144 | 140 | 0 | 226 | 183 | 29 | 0 | 151 | 39 | 233 | 0 | 90,840 | 90,563 |
| JSON Schema Core 2020-12 | 139 | 132 | 0 | 434 | 249 | 80 | 0 | 22 | 0 | 0 | 0 | 114,116 | 113,279 |
| JSON Schema Validation 2020-12 | 76 | 69 | 0 | 188 | 141 | 56 | 0 | 3 | 0 | 0 | 0 | 43,951 | 43,468 |
| JSON Schema Core draft-07 | 54 | 47 | 0 | 129 | 113 | 59 | 0 | 8 | 0 | 0 | 0 | 33,216 | 31,859 |
| GraphQL October 2021 | 319 | 163 | 0 | 945 | 982 | 0 | 43 | 422 | 6 | 0 | 3 | 193,626 | 191,574 |
| GraphQL September 2026 | 350 | 182 | 0 | 1,070 | 1,232 | 0 | 67 | 466 | 8 | 0 | 34 | 235,013 | 232,477 |
| GraphQL draft | 350 | 182 | 0 | 1,071 | 1,233 | 0 | 67 | 466 | 8 | 0 | 35 | 235,245 | 232,709 |

Checks beyond counts:

- Fetch: 545 of 545 webref ids found, each under the heading webref names. CSS Grid 2: 148 of 148.
- Errata: 1,006 of 1,011 cited sections found in 80 RFCs from 1969 to 2018.
- ECMA-262: computed step numbers equal the printed ones in 13,645 of 13,645 places of edition 16, and 14,195 of 14,218 of edition 17.

## Decisions

| Decision | Why |
|:--|:--|
| One tokenizer and one stack machine for all HTML | It agrees with parse5 on every page tried at half the CPU, and a tree of the largest page costs three times the memory |
| Profiles by generator, not by publisher | OpenID and JSON Schema switched tools between versions |
| Read RFC HTML, not XML or text | HTML covers all but seven RFCs, XML 1,422. XML names appendices differently and holds cross-references as attributes |
| Read W3C documents from dated URLs | Short URLs move to another version or another publisher |
| Superscripts take `^`, or `**` in ECMAScript | Without a mark the number is wrong, and both forms are the publishers' own |
| A term and its description share one block's text | Each block reads correctly alone |
| A failed classification between `paragraph` and `code` only changes line breaks | Every character of a paged RFC's lines is kept in either |
| Arazzo and Overlay are listed under OpenAPI | Same host, licence, and markup |

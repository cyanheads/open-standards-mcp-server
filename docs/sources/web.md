# Web sources

How the server lists, dates, fetches, and parses IETF RFCs, Internet-Drafts, W3C, WHATWG, Ecma TC39, OpenID, OpenAPI, JSON Schema, and GraphQL. The rules they share come first, then each body.

Types are in `src/domain/model.ts` and `src/services/sources/source-adapter.ts`. The delays and `robots.txt` rules of each host are in `src/services/http/host-client.ts`, and the licences in `src/domain/bodies.ts`. Counts are from December 2026.

## HTML parser

Every HTML page is read with the `Tokenizer` of `htmlparser2`, driven by one stack machine: `shared/html-walk.ts` for elements and text, `shared/html-reader.ts` for blocks and sections. There is no DOM, and no regular expression runs over markup but for a few checks of a page's head.

- **Decoding.** Strict UTF-8 first, then the charset in `Content-Type`, then the one in a `<meta>` in the first 1,024 bytes, then Windows-1252.
- **Implied end tags** matter on real pages. The DOM Standard leaves out 2,909 `</li>`.
- **A stray end tag** is ignored when nothing it names is open, or when it would close a list or a table around it.
- **At most 256 elements** are tracked in depth. The deepest page read reaches 28.
- **In HTML `<a/>` opens an element.** `/` closes one only inside `svg` and `math`.

### From tags to blocks

A profile per markup family says what an element means (`Meaning` in `html-reader.ts`). The reader does the rest.

- **`list_item`** is the first text in an `li`. A second paragraph in it is a `paragraph` with the item's `depth`.
- **`definition`** is a `dt` with the first text of its `dd`: the term, a newline, the description. Several `dt` in a row share one block. The kind describes shape only. Which ones define a term is decided by section.
- **`dl.switch`** (Bikeshed) holds the branches of an algorithm, and each pair is a `list_item`. So is each pair of `dl.olPercent` (xml2rfc), an ordered list with numbers such as `(a)` or `REQ1.`.
- **`code`** keeps line breaks and indentation, with a tab as 8 spaces. Everywhere else a run of white space is one space.
- **`table`** has a row per line and a tab between cells. A cell covered by a span is empty, a nested table is flattened into its cell, and the caption is a paragraph before the table.
- **`note`** is a paragraph in a note. Lists, code, and tables in a note or an example keep their kind and are `informative`.
- **Struck text** (`del`, `s`, `strike`) stands between `~~`, as in Markdown, in every block, cell, and heading. Without the mark withdrawn text reads as live. A struck term is not in `defines`.
- **Superscripts.** Flattening turns 2⁶² into 262. A raised number, sign, or one-letter variable right after a letter, digit, or closing bracket is a power: `2^62-1`, `2^(-57)`. Words over a number that stands alone are one too: `0x10^(length − 1)`. ECMAScript's pages use `**`. `®`, `th`, and marks such as `[4]` are flattened, and subscripts are plain text. Every reader in the server uses this rule (`shared/superscript.ts`).
- **MathML** is written as text by `shared/formula.ts`: powers `x^2`, fractions `a/(b+c)`, roots `√(a+b)`, limits `∑_(i=0)^(n-1)`, matrices `[a, b; c, d]`. An index is joined to a name of one letter, `x1`, and follows a longer one after `_`. White space between the elements is dropped, and a space parts two words or numbers.
- **Dropped characters:** U+200B, U+2060, U+FEFF, U+00AD, and control characters other than tab and newline. RFC 674 holds a NUL.

Those marks are the only characters the parser adds. The words that GraphQL's style sheet prints are the publisher's.

### Sections

1. **A section element** (`section`, `emu-clause`, a success criterion's `div`) becomes a section when its first heading arrives. When it closes, later text belongs to the section around it.
2. **A heading without a waiting section element** opens a section by its level. In a note or an example it opens none: the Verifiable Credentials Data Model 2.0 has 36 such headings, "Claim: type" among them.
3. **Text before the first heading** goes to the section `front`, and so does text after the last section element has closed.
4. **Numbers.** Where a family marks numbers with an element, a heading without it has none: "404 Not Found" is not section 404. Elsewhere the heading's text is matched. `heading` never holds the number.
5. **Every `id` in the text is kept** on its block or section, because a cited fragment is often a term's id and not a heading's (`#cors-preflight-request`). Ids that a tool generates are skipped (`ref-for-`, `iref-`).
6. **One id on several headings** belongs to the first, which is where a link leads. SP 800-63B-4 has `introduction` three times. A heading without an anchor links to the section around it.

### How shared fields are filled

| Field | Holds |
|:--|:--|
| `ids` | in a paged RFC also `page-12`, on the first block of each page |
| `marker` | the number of a list item as the publisher shows it (`4.`, `b.`), since HTML prints it outside the text and people cite "Step 4.b" |
| `defines` | terms marked with `dfn` or a like element. One whose whole text is a link to another document is left out, unless it is in a definition list or a sentence in its block says what it is. The HTML Standard's "Dependencies" lists about 1,650 of those. Their ids stay in `ids` |
| `keywords` | the tagged keywords as written, in lowercase where the document writes them so |
| `language` | from a class `lang-` or `language-`. A highlighter's own class is a guess: on DID Core it calls JSON CSS |
| `label` | what kind of informative block it is. A `counter-example` shows invalid syntax |

### Roles

`shared/section-roles.ts` gives a section its role by its whole heading. A match on the first words would be wrong on real documents: OpenAPI "Reference Object", WCAG 3.2.5 "Change on Request", JSON Schema "References to Possible Non-Schemas". Subsections take the parent's role, except `toc`.

A numbered section inside one of text can be about the thing itself and is then `body`: IndexedDB § 2.6 "Index", RFC 1459 § 4.4.2 "Notice", and RFC 822 § 4.6.3 "References", a header field. A section of references with a requirement keyword in its heading is about references (SAML Core § 5.4.2).

### Informative

`informative` is true when any of these holds:

- the family marks the element (`section.informative` in ReSpec, a top-level `emu-annex` without `normative`);
- the heading says "(Non-Normative)" or "(Informative)", or begins "Non-normative";
- one of the section's first three blocks says it of the whole section: "This section is non-normative", "This section contains a non-normative overview …" (ECMA-262), or "(non-normative)" alone.

Subsections inherit it. `section.normative`, "This section is normative", and the heading "Conformance" end it. DID Core needs the last one: its § 1.4 has the keyword convention, inside an introduction that isn't normative.

### Markup families

One profile each in `shared/profiles/`, but for `pagetext`, which is `shared/page-text.ts`. The family comes from the page's `<meta name="generator">` and then from its elements, not from the publisher.

| Profile | Recognised by | Used by | Tagged keyword |
|:--|:--|:--|:--|
| `xml2rfc` | generator `xml2rfc` with a version number | RFC 8650 and later, Internet-Drafts, JSON Schema 2020-12, newer OpenID | `span.bcp14` |
| `pagetext` | `pre.newpage`, or a `.txt` file | RFC 1 to 8649, drafts without HTML | none |
| `xml2rfc-legacy` | generator `xml2rfc version 2` or `xml2rfc v1` | most OpenID pages, JSON Schema up to 2019-09 | none |
| `respec` | generator `ReSpec` | W3C, OpenAPI | `em.rfc2119` |
| `bikeshed` | generator `Bikeshed`; `html.spec.whatwg.org` | W3C, WHATWG, Ecma (ECMA-426 1st edition) | none |
| `xmlspec` | none of the others, on a W3C page | W3C before about 2010, SVG 2 | `em.rfc2119` |
| `ecmarkup` | `emu-clause`; Ecma's hosts | Ecma | none |
| `spec-md` | `.spec-secid` | GraphQL | none |

### Left out of the text

The document title, page furniture (menus, self links, term and browser-support panels, printed step numbers), form controls, and hidden elements. Each profile lists its own. An image gives its caption only, and an `object` not its fallback text. Everything else on a page is kept.

## Shared fetch rules

- **The address after redirects is compared with the one asked for.** Another host or short name is another document: `/TR/dom40/` lands on `dom.spec.whatwg.org`, and `/TR/did-core/` on `/TR/did/`.
- **A page must be the document asked for, and whole.** Each adapter checks what the page calls itself and that its end is there.
- **`fetchPage()` and `requirePage()`** (`shared/fetch-page.ts`) make the conditional request and compare the address. A 304 is `unchanged`, and a 404 is `broken_link`. RFCs and Internet-Drafts don't use them, since the number or name printed on their pages says which document it is.

| List | Validator |
|:--|:--|
| `rfc-index.json`, `errata.json`, webref files | `ETag` |
| `all_id2.txt`, WHATWG standards, `spec.graphql.org` | `Last-Modified` |
| W3C API | none: `Last-Modified` is the time of the request |
| `tc39.es` | none usable: two servers give one file different dates and tags |

**A keyword convention** is the first passage that says the keywords are "to be interpreted" in some way, and otherwise the first that names at least two and what they mean (`shared/document-notices.ts`). `caseRule` is `any` when the document gives lowercase the same weight (RFC 2865, "whether capitalized or not"), or defines the words in lowercase and says nothing of case. One that begins "In this section" is not the document's (XSL 1.1 § 8), and one in the comment of a program is that program's.

## IETF RFCs

### Catalog

`https://www.rfc-editor.org/api/v1/rfc-index.json`, daily, at least 9,000 records.

- **Dates.** Every record up to April 2002 has day 01, which stands for an unknown day. So `published` is a month before 2002-05.
- **`url`** is the HTML page. For the seven RFCs without one (8, 9, 51, 418, 500, 530, 598, which are scans) it is `https://www.rfc-editor.org/info/rfc{n}/`, because `rfc{n}.html` is a 404.
- **A subseries number is a set**, so it is a group and not an alias: BCP 14 is RFC 2119 and RFC 8174.
- **Never issued.** `rfc-index.xml` lists the numbers that were given to no document. It is read weekly as `ietf-never-issued`. A number in neither index is assigned and not yet published.
- **Fallback.** When the JSON index can't be read, `rfc-index.xml` gives the same RFCs with dates mostly to the month, and no group for those that came from an area.

**Errata** are `/api/v1/errata.json`, daily. `/errata.json` redirects there, and a conditional request needs the address without a redirect. `section` is free text ("8.2, p.67", "In Section 4"), and `ietf-rfc/errata.ts` reads the places it begins with. About one in ten has none (`GLOBAL`, `Page 89`), and stays on the document. The submitter's name is not stored.

An erratum number resolves through this list, including rejected reports. Each reference keeps its own report even when several belong to one RFC. The first locatable section in report order supplies the section address. A bare number or `RFC 7138` does not select an erratum.

### Currency

- `isCurrent` is false when `obsoleted_by` has an entry or the status is Historic. "Unknown" counts as current: nobody classified it, and nothing replaced it.
- `supersededBy` is the end of the chain. RFC 2616 ends at 9110, 9111, and 9112, and the longest chain has 32 steps.
- `updatedBy` can name an RFC that is itself obsoleted, and carries its status. RFC 5280 has nine.

### Parse

RFC text never changes, so a parsed RFC is read again only when the parser changes. RFC 8650 and later are `xml2rfc`: ids come from `section-15.6.4` and `appendix-B.3`, and `aside` is a note. A page must print the number asked for. RFC 6312 prints 6212.

**RFC 1 to 8649** are plain text inside a `pre` per printed page, with some headings in `span.h1` to `span.h6`. The unit is the line. `shared/page-text.ts` and the `printed-*.ts` files hold the rules, and these are the documents that made them necessary:

| Rule | Example |
|:--|:--|
| A heading span is not always a heading | RFC 768 marks "28 Aug 1980" as section 28; RFC 1035 § 4.2 marks "25 (SMTP). If this bit" |
| Most headings can lack a span | RFC 959 has 8 spans and 47 numbered sections, RFC 1123 has 8 and 149 |
| A wrapped heading has two spans, the second without an anchor | RFC 6749 § 10.16 |
| A numbered heading can go on in a line that isn't marked | RFC 1122 § 4.2.2.8 to § 4.2.2.16 |
| Only the table of contents tells some headings, and it can print a number the text doesn't | RFC 2046 § 9, listed twice |
| Roman parts have sections that begin again at 1, cited as `III.B.3` | RFC 733 |
| Numbered sections resume after the appendices | RFC 5322 § 7 |
| Nothing is numbered, and headings stand left of the text or centred in capitals | RFC 854, 1149, 739, 1340 |
| A name that stands alone more than three times is a label | "OTHER REFERENCES:" in RFC 1011 |
| Text follows the heading on its line | RFC 2119 § 1, "MUST" |
| A page header can sit outside the grey span, and grey can be text | RFC 791 page 11; RFC 197, 283, 905 |
| Every line is followed by a blank one | RFC 783, 789, 814, 827, 852, 878 |
| A table drawn in text is `code` | RFC 5246, cipher suites |
| "-" at a line's end joins without a space, except before "and", "or", "nor", or "to" | "security- or privacy-sensitive", RFC 7540 § 6.8 |

A section without an anchor links to the page it starts on, `#page-12`.

Where a page doesn't tell two things apart, the text is whole and its division can be wrong. RFC 733 has two running headers marked as headings, RFC 675 lists references as items 8 to 14 that read as sections, and titles in the column of the text are paragraphs (RFC 734, 828).

**Definitions** come from sections whose heading names terminology, by the rule in [`design.md`](../design.md#definitions). RFC 791, 1035, and 3986 declare no keyword convention, and RFC 2181 says that it doesn't use the words.

## IETF Internet-Drafts

### Catalog

`https://www.ietf.org/id/all_id2.txt`, daily: tab-separated, about 45,000 rows. Columns are read by position, and any past the seventeenth ignored. The last line is `# end`, and without it the file was cut off.

- **Drafts aren't indexed.** Every read of one is for a caller.
- **`detail()`** reads `https://datatracker.ietf.org/doc/{name}/doc.json` for the abstract, the exact expiry date, and the revisions. Its history also has entries under other names: of a draft that was replaced, or the RFC it became. Only those under the draft's own name are its revisions. The e-mail addresses there are not read.
- **A draft can change its name.** `draft-ietf-httpapi-idempotency-key-header` began as `draft-idempotency-header`.

### Currency

| State | `isCurrent` | `isDraft` | `supersededBy` |
|:--|:--|:--|:--|
| Active | true | true | |
| Expired, Withdrawn | false | true | |
| RFC | false | false | the RFC, or the end of its chain |
| Replaced | false | true | the first draft in the chain that isn't replaced, or its RFC |

`expiresOn` is the date plus 185 days, and only for an active draft whose IESG state starts `I-D Exists`. The IESG and the RFC Editor stop the clock while they work on one. `Active` can outlive that date.

### Fetch and parse

`https://www.ietf.org/archive/id/{name}-{NN}.html`, then `.txt` on a 404, since early revisions have text alone. The error page is a long HTML document, so the status is tested and never the body. Some drafts of the 1990s are missing from the archive (`broken_link`). HTML is `xml2rfc`, and text is `pagetext`.

## W3C

### Catalog

`https://api.w3.org/specifications`, daily, at least 1,500 records.

`editor-draft` addresses identify candidates only. The catalog stores them separately from publication URLs because the draft text can differ. An exact published address wins, then the full draft address, then a guess from the first folder. Shared addresses keep the highest level of each series. The server never requests the submitted draft URL.

- **Superseded specifications are left out of the list.** 41 of them, such as `dom40` and `vocab-dcat-2`, are named only by the ones that supersede them. They are the weekly list `w3c-superseded`.
- **`id`** is the short name, with `w3c-` before one that has only letters (`w3cId()` in `src/domain/reference/urls.ts`). The API and the page can differ: `did-1.0` is at `/TR/did-core/`.
- **`version`** is W3C's `series-version`. For SOAP and XML Schema that is the number of the part, and the version is in the title: `soap12-part1` is 1.2.
- **`url`** is the short address. Eight entries share one in pairs (`png-1` and `png-2`): the newer has it, and the older gets the page of its publications. `https://api.w3.org/specification-series` is read alongside `specifications` to detect undated `/TR/<series>/` addresses that W3C moved to a later edition (`current-specification`, or the series default when that one is a draft): the old holder gets its `/standards/history/<shortname>/` page, and the moved address and alias attach to the target.
- **`seriesDefault`** is the highest Recommendation, then the highest Candidate Recommendation, then the rest that aren't Retired. Of several parts it is Part 1. Webref's `currentSpecification` is not used, since it names drafts (`webauthn-4`).
- **Indexed:** Recommendations, Statements, Candidate Recommendations, and Working Drafts, without those whose series is WHATWG's.

### Currency

- **Retired** is the one status that isn't current. A Retired document whose dated address holds `SPSD-` calls itself a Superseded Recommendation (HTML 4.01).
- **W3C's `html` and `dom` series are WHATWG's.** `/TR/html52/` and `/TR/dom/` redirect there. Their entries take the WHATWG entry as `series` and `editionInForce`, so the list `whatwg` is needed first.
- **`supersededBy`** comes from the API's `supersedes` records, which name no successor for most Retired specifications. 25 of those say on their last publication, or by where their short address leads, that a WHATWG standard carries them on: `w3c-cors` is in `whatwg-fetch`. They are in the table `CARRIED_ON` in `w3c.ts`. The status stays W3C's own.
- **`newerInSeries`** compares numbers, then the level that ends a short name (`pointerevents4`), then dates (PNG 1 before PNG 3). A part is compared only with the same part, and a year only with years: the `css` series mixes levels with snapshots (`css-2026`). WCAG 2.0 has newer versions and nothing that supersedes it.

### Fetch

- **Documents are read from their dated address**, which the API gives in `uri`. It never redirects and its text never changes. The short address can move to another version or another publisher.
- **Several pages.** Specifications before about 2010 can be split, and their contents link the other pages: up to 100, in the same directory. HTML 4.01 has 31. Links can lack an extension (`refs` in SVG Tiny 1.2). One section is read from its own page, and `partial` is set.
- **The keyword convention decides what is a requirement on every page.** So the first chapter and those on conformance or terminology are read too, and every page when those say nothing.
- **A chapter fails** when it has none of the places and none of the headings that the contents name on it. A page that was cut off fails.
- **Pace.** `www.w3.org` states no delay, and answers two requests a second with 429 after a minute. Background reads are 3 seconds apart.

### Parse

A page without a generator is told by its markup (`w3c/page-survey.ts`). `id` is the anchor (`grid-concepts`), since numbers change between versions. In a specification of several pages a section whose anchor is on more than one takes its number: SVG 1.1 has sixteen `#Introduction`.

- **`xmlspec`** covers the old pages, each with ways of its own. XML 1.0 marks the word "Definition" and has the term in a link's `title`. Keywords are also `em.RFC2119` (OWL 2), `span.rfc2119` (XML Schema 1.1), and `span.verb`, which XSLT 3.0 writes in lowercase and shows in capitals. The names above the productions of XML 1.0 are paragraphs, so that § 4.3.3 keeps its text. A single capital before a heading is a number only in the back matter.
- **`bikeshed`**: `.note`, `.example`, and `.issue` are informative. `.advisement` is a `note` that isn't.
- **HTML 4.01 prints no numbers.** § 17.6 is found by counting the lists of its contents.
- **WCAG.** A success criterion is a section numbered `1.4.11`. `conformanceLevel` is its own level, and `profiles` every level whose claim includes it: `AA` gives `AA` and `AAA`. Criterion 4.1.1 has no level in 2.2 and is `withdrawn`. WCAG 2.0 declares no keyword convention.
- **Licence.** The copyright paragraph can link the document licence, the software licence, or both. With both the text is under the document licence. CSS Grid 2 links the software licence alone. W3C's terms require the status and date line, which is `statusText`.
- **Steps.** `algorithm` is true for ordered items inside `.algorithm` or `[data-algorithm]`, and for an ordered list introduced by a block that ends in a colon and speaks of steps, an algorithm, or a procedure.
- **The CSS modules' convention** says the words "do not appear in all uppercase letters", so its `caseRule` is `any`.

### Definitions from webref

`https://raw.githubusercontent.com/w3c/webref/main/`, `ed` for editors' drafts and living standards and `tr` for what W3C has published. Each file is a part of the list `webref`: `webref/ed/fetch`, `webref/tr/css-grid-2`.

- WHATWG's and Ecma's living texts are read from `ed`, and W3C's from `tr`, finished standards first. The other files are for documents the catalog doesn't hold.
- Webref has the id of a term and no text. The text is the block that holds the id, with the list after it when the block ends in a colon.
- A specification webref lacks uses its own `dfn` elements, or `<a id title>` in `xmlspec`.
- A `type` can be `constructor`, so lookups use a `Map`.

## WHATWG

### Catalog and currency

The entries of webref's `ed/index.json` whose organization is WHATWG: 27, daily, at least 20. A Living Standard is current and no draft. `bluetooth-scanning`, a page of Web Bluetooth's repository, is a `Draft Community Group Report`.

The index has no commit for the HTML Standard. It is read from the snapshot link on the first page.

### Fetch

| Version | Address |
|:--|:--|
| Now | `https://{spec}.spec.whatwg.org/` |
| A commit | `/commit-snapshots/{40-hex sha}/`. Short hashes are looked up first |
| A Review Draft | `/review-drafts/{YYYY-MM}/` |
| A date | the last commit up to the end of that day, by the date it was committed. The author's date can be earlier |

- **Snapshots and Review Drafts are for callers only.** `robots.txt` asks crawlers to leave them alone, so only a version that a call names, or a date a comparison was given, is read.
- **The HTML Standard** is read from `/multipage/`, about 60 pages. `/multipage/fragment-links.json` gives the page of every id, so one section takes one page, with `partial` set. A snapshot of it is one page of about 13 MB.
- **Stated changes** are the commits between two versions, at most 100. With 100 back and the older commit not reached, `more` is the comparison on GitHub and `limited` reports the cut and the oldest commit date so `standards_compare_versions` warns the caller.

### Parse

`bikeshed`. The HTML Standard has another generator that writes the same classes.

- **Convention.** A standard that says nothing of its keywords uses the Infra Standard's, which applies to "any document that uses this standard". Its text is a constant in `whatwg.ts`, and `caseRule` is `any`.
- **Steps** are requirements without a keyword, by the rule under W3C. Items that the markup leaves unmarked stay unmarked.
- **Definitions** come from webref. The HTML Standard's "Dependencies" section only lists terms that other standards define, and gives none.
- **A term's id and a heading's can differ by a suffix**: Fetch `#cors-preflight-fetch` is § 4.8, and `#cors-preflight-fetch-0` the term in it.

## Ecma TC39

### Catalog and currency

Ecma publishes no list of editions. The known ones are in `STANDARDS` in `ecma.ts` (`parserVersion: 3`):

- **Yearly standards (`kind: 'yearly'`):** ECMA-262 (from 5.1) and ECMA-402 (from 1st), published each June under `https://262.ecma-international.org/{n}.0/` and `https://402.ecma-international.org/{n}.0/`. Once a day the next edition number is asked for until a 404. `id` is `ECMA262-2026` / `ECMA402-2026`. The year of an edition is `2009 + number` for ECMA-262 (from the sixth on) and `2013 + number` for ECMA-402 (from the second on). "ES5" means 5.1.
- **Dated standards (`kind: 'dated'`):** ECMA-426 (`Source map format specification`), published without a yearly cadence under `https://tc39.es/ecma426/<year>/`, starting from the 1st edition (`ECMA426-2024`, December 2024). Because non-yearly standards can have 404 years between editions, `loadList()` probes every year from the year after the latest known edition through the current UTC year without stopping on a 404.
- The latest edition of each standard is current (`seriesDefault: true`, `indexable: true`), and earlier ones have it in `editionInForce`. The drafts on `tc39.es` (`ECMA262-draft`, `ECMA402-draft`, `ECMA426-draft`) are entries of their own (`indexable: false`).
- `https://262.ecma-international.org/` alone serves the latest edition, so it is no versioned address.

### Fetch

- **An edition of ECMA-262 or ECMA-402** is one page, 8.3 MB for the seventeenth. Ecma's `ecma-international.org` hosts ask for 10 seconds between requests.
- **The draft of ECMA-262** is read from `https://tc39.es/ecma262/multipage/`, whose menu links 38 pages. The menu shortens "Static Semantics:" to "SS:", so headings are compared with the link's `title`. An id that isn't in the menu is looked up in the script with which the pages send on old links (`multipage.js`). If that is gone or has another form, every page is read.
- **ECMA-402's draft (`https://tc39.es/ecma402/`), ECMA-426's 1st edition (`https://tc39.es/ecma426/2024/`), and ECMA-426's draft (`https://tc39.es/ecma426/`)** are each one page on `tc39.es`.

### Parse

- **Profile selection.** `<meta name="generator">` picks the profile: `ECMA426-2024` is Bikeshed (`bikeshed`), while `ECMA426-draft` and all ECMA-262 and ECMA-402 pages are Ecmarkup (`ecmarkup`). Bikeshed pages omit `</body>` and `</html>`, so completeness checks `</main>`/trailing `<script>` and the last TOC heading, and title-page verification checks `Stage 4: Finished, <date>`, `ECMA-426, 1st edition` in the Introduction, and exact `<title>` and `<h1>` match.
- **Step numbers are computed**: `1.`, `a.`, `i.` by nesting, for six levels. They equal every number that the sixteenth edition prints, and all but 23 of the seventeenth's 14,218.
- **Editions print step numbers and exponent signs in hidden spans, and the draft doesn't.** The spans are skipped and `**` is written in both, so that the two compare equal.
- **`emu-grammar`** as a block is `code`. Some editions leave the space between two symbols to a style sheet, and the reader puts it there.
- **Annex B is normative**, and its subclauses carry no attribute. A nested annex inherits from the one around it.
- **"Normative Optional" and "Legacy"** stand above a clause's heading and become its first paragraph.
- **The full copyright notice** must be viewable. ECMAScript 2015 prints it on the title page.
- **Per-document licence.** `BODIES.ecma` holds Ecma's Alternative Copyright Notice and Copyright License. Editions whose parsed `legal` section instead carries Ecma's standard Copyright License and Disclaimer — including `ECMA426-2024`, `ECMA262-2015`, `ECMA262-2016`, and `ECMA-402` editions — set a per-document `licence` (`Ecma copyright notice and disclaimer`) pointing to that edition's copyright section (or page URL when on the title page).
- **Keywords.** No convention is declared. The text uses lowercase "must" and "shall", and its algorithm steps are the requirements.
- **Definitions** are webref's `ed` files for the three drafts (`ecmascript` → `ECMA262-draft`, `ecma-402` → `ECMA402-draft`, `ecma-426` → `ECMA426-draft`), and each edition's own `dfn` elements.

## OpenID

### Catalog

`https://openid.net/developers/specs/`, daily, at least 75 pages. The `h4` above a link says what the page is. A link with a fragment is a citation in another specification's description.

**An entry is a numbered specification, and its pages are its versions.** `id` is the file name without `-final`, `-ID3`, `-errata1`, or `-03`.

- **The page without a suffix changes when errata are approved.** `openid-connect-core-1_0.html` incorporates errata set 2, `…-errata2.html` is the same text fixed in place, and `…-final.html` is the text of 2014. So it is the text in force only once the list has it as finished. Before that the highest suffix is.
- **A version is named by its page first.** The list calls Back-Channel Logout its second errata set, and the page says it is the first.
- **The list names only the newest of each kind.** `versions()` also asks for lower errata sets and Implementer's Drafts, whose addresses follow one pattern. Two pages of one day are one text, so a citation of either is current.
- **Dates and some titles** are on the page only, and `detail()` reads them.
- **A page that only says its specification was renamed** (`fapi-grant-management`) has no text. `detail()` gives the new one as `supersededBy`.

### Currency

| Heading on the list | `status` | `isCurrent` | `isDraft` |
|:--|:--|:--|:--|
| Errata Corrections | `Final, incorporating errata` | true | false |
| Final Specifications | `Final` | true | false |
| Implementer's Drafts | `Implementer's Draft` | true | true |
| Obsolete Drafts | `Obsolete` | false | false |

A page under several headings takes the first of these.

### Parse

- **`xml2rfc-legacy`.** All sections stand at one heading tag, so the number gives the level. The anchor is the last named one, else `rfc.section.…`. A reference link repeats the reference in a hidden tooltip, which is left out.
- **`xml2rfc`** for FAPI 2.0 and other newer ones. `section-note-*` sections are body text: "Notational conventions" is one.
- **ISO wording.** FAPI 2.0's convention names "shall", "should", "may", and "can" and the ISO Directives, so `caseRule` is `any`. Its lowercase "required" and "recommended" are prose.
- **A 404** is a long HTML page.

## OpenAPI

A list each for `https://spec.openapis.org/oas/`, `/arazzo/`, and `/overlay/`, daily. Release candidates (`v3.3.0-rc1.html`) are ignored. Arazzo and Overlay share the host, the licence, and the markup.

- **The date of a release** is on its own page. `detail()` reads it once, and an entry that has its date is completed without a request.
- **Currency.** The newest patch of each minor version is current. An earlier patch has it in `editionInForce`, and a later minor version is only in `newerInSeries`.
- **`latest.html`** is the page of the highest version, and is not used.
- **Definitions.** Under "Definitions", where a version has that section, each heading is a term and its first paragraph the definition (3.0.3 § 3).

## JSON Schema

`https://json-schema.org/specification-links`, daily: 26 documents. `id` is `JSONSCHEMA-{CORE|VALIDATION|HYPERSCHEMA}-{release}`. Eighteen are pages, six are PDFs (Core draft-03, the three of draft-05, and the first printings of Core and Validation draft-07), and two are text files (Core draft-00 and draft-02).

- **Currency.** The newest release that has a part is current. That is 2020-12, except for Hyper-Schema, whose last is 2019-09.
- **Releases are not drafts**, though they are Internet-Drafts in form and called "Draft 7".
- **Corrected printings.** Documents under "Obsolete Draft … Documents" are earlier versions of the entry with the same release and part, named by their file: `draft-bhutton-json-schema-00`.
- **Group:** `JSONSCHEMA-2020-12` is Core and Validation together.
- **Addresses** lose their `.html`, which the site redirects.
- **Titles, dates, and abstracts** are in the document only. `detail()` reads them there.
- **Parse.** `xml2rfc` for 2020-12, and `xml2rfc-legacy` for the others and for 2020-12's first printing. Under "Definitions" and "Core Terminology" a heading is a term and its first paragraph the definition, unless the heading names several. Comments marked `[CREF5]` are left out.
- **PDFs and text files** go through the readers of [`documents.md`](documents.md) and of the RFCs (`readPdf()`, `readPagedText()`). Their title page gives the title, which ends with the draft's name, and the date, which can stand beside the line on when the draft expires. The PDFs show an Internet-Draft page by page, so the foot of each (`Wright Expires April 16, 2017 [Page 4]`) is left out, and so is draft-03's second copy of every heading, with `TOC` after it. Code in them comes out on one line.

## GraphQL

`https://spec.graphql.org/`, daily: eight releases since July 2015, and the draft. The one marked "Latest Release" is current, and the others have it in `editionInForce`.

- **The style sheet prints words that carry meaning.** Without them, "any character but not a quote" reads as a character and then a quote. They are in the text as a browser shows them: `one of`, `but not … or …`, `[lookahead ≠ …]`, `[if not Const]`, the brackets and commas of parameters.
- **`pre.spec-counter-example` shows what is invalid.** Its label is a link inside the `pre`. It becomes a paragraph of its own, so that the code is exact, and both have the label `counter-example`.
- **`h6` headings** have no number and are sections. Until 2018 they are paragraphs in bold.
- **Licence.** The releases of 2015 and 2016 carry the BSD text on their title page.
- **Convention:** "These key words may appear in lowercase and still retain their meaning", so `caseRule` is `any`.

## Counts to check against

After a change to a reader, parse a few of these and compare. Living pages (WHATWG, `tc39.es`, drafts) were read on 2026-12-23 and have moved since. *Terms* are those in `defines`.

| Page | Sections | Numbered | Informative | paragraph | list_item | definition | note | code | table | Keywords | Terms |
|:--|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| RFC 1 | 22 | 5 | 0 | 35 | 12 | 0 | 0 | 26 | 0 | 0 | 0 |
| RFC 768 | 9 | 0 | 0 | 16 | 5 | 0 | 0 | 4 | 0 | 0 | 0 |
| RFC 791 | 21 | 16 | 0 | 275 | 15 | 40 | 0 | 55 | 0 | 0 | 0 |
| RFC 959 | 50 | 47 | 0 | 426 | 13 | 7 | 0 | 72 | 0 | 0 | 0 |
| RFC 1035 | 74 | 71 | 0 | 246 | 75 | 58 | 0 | 120 | 0 | 0 | 0 |
| RFC 1149 | 7 | 0 | 0 | 8 | 0 | 0 | 0 | 2 | 0 | 0 | 0 |
| RFC 2119 | 12 | 9 | 0 | 14 | 0 | 0 | 0 | 2 | 0 | 0 | 0 |
| RFC 2616 | 262 | 256 | 0 | 981 | 214 | 66 | 0 | 167 | 0 | 0 | 0 |
| RFC 5280 | 117 | 110 | 0 | 557 | 262 | 1 | 0 | 352 | 0 | 0 | 0 |
| RFC 8446 | 140 | 133 | 0 | 631 | 237 | 8 | 0 | 266 | 0 | 0 | 0 |
| RFC 8650 | 33 | 26 | 10 | 115 | 42 | 35 | 0 | 19 | 5 | 26 | 0 |
| RFC 9000 | 218 | 211 | 0 | 1,055 | 372 | 205 | 8 | 49 | 7 | 556 | 0 |
| RFC 9110 | 310 | 302 | 0 | 1,210 | 518 | 574 | 33 | 161 | 12 | 445 | 0 |
| RFC 10107 | 20 | 13 | 0 | 34 | 18 | 15 | 0 | 0 | 0 | 0 | 0 |
| draft-ietf-httpapi-idempotency-key-header-07 | 30 | 22 | 0 | 77 | 78 | 18 | 0 | 9 | 0 | 38 | 0 |
| …-key-header-00.txt | 28 | 22 | 0 | 77 | 53 | 0 | 0 | 16 | 0 | 0 | 0 |
| WCAG 2.0 | 99 | 80 | 8 | 161 | 164 | 97 | 132 | 0 | 0 | 0 | 0 |
| WCAG 2.2 | 142 | 128 | 16 | 377 | 441 | 183 | 328 | 0 | 0 | 7 | 101 |
| DID Core | 120 | 104 | 39 | 387 | 239 | 165 | 47 | 48 | 10 | 226 | 70 |
| CSS Grid 2 | 112 | 92 | 15 | 378 | 705 | 99 | 95 | 73 | 14 | 0 | 147 |
| XML 1.0 | 72 | 67 | 10 | 358 | 98 | 56 | 20 | 39 | 39 | 193 | 69 |
| Fetch | 85 | 62 | 7 | 510 | 2,504 | 229 | 213 | 43 | 7 | 0 | 541 |
| DOM | 94 | 82 | 0 | 704 | 2,979 | 249 | 134 | 58 | 2 | 0 | 1,067 |
| ECMA-262, 17th edition | 2,267 | 2,260 | 27 | 3,241 | 15,410 | 0 | 1,599 | 1,714 | 103 | 0 | 388 |
| ECMA-402 draft | 384 | 380 | 10 | 583 | 3,036 | 0 | 131 | 9 | 35 | 0 | 83 |
| OpenID Connect Core 1.0 | 189 | 185 | 0 | 455 | 370 | 273 | 0 | 59 | 5 | 0 | 0 |
| FAPI 2.0 Security Profile | 53 | 46 | 0 | 129 | 185 | 37 | 0 | 0 | 1 | 0 | 0 |
| OpenAPI 3.1.1 | 213 | 209 | 0 | 450 | 259 | 44 | 0 | 194 | 50 | 299 | 0 |
| OpenAPI 3.0.3 | 144 | 140 | 0 | 226 | 183 | 29 | 0 | 151 | 39 | 233 | 0 |
| JSON Schema Validation 2020-12 | 76 | 69 | 0 | 188 | 141 | 56 | 0 | 3 | 0 | 0 | 0 |
| JSON Schema Core draft-07 | 54 | 47 | 0 | 129 | 113 | 59 | 0 | 8 | 0 | 0 | 0 |
| GraphQL October 2021 | 319 | 163 | 0 | 945 | 982 | 0 | 43 | 422 | 6 | 0 | 3 |
| GraphQL September 2026 | 350 | 182 | 0 | 1,070 | 1,232 | 0 | 67 | 466 | 8 | 0 | 34 |

## Decisions

| Decision | Why |
|:--|:--|
| One tokenizer and one stack machine for all HTML | It agrees with parse5 on every page tried at about half the CPU, and a tree of the largest page takes three times the memory |
| Profiles by generator, not by publisher | OpenID and JSON Schema switched tools between versions |
| Read RFC HTML, not XML or text | HTML covers all but seven RFCs, XML 1,422. XML names appendices differently and holds cross-references as attributes |
| Read W3C documents from dated addresses | Short ones move to another version or another publisher |
| Superscripts take `^`, or `**` in ECMAScript | Without a mark the number is wrong, and both forms are the publishers' own |
| A term and its description share one block's text | Each block reads correctly alone |
| A wrong choice between `paragraph` and `code` only changes line breaks | Every character of a paged RFC's lines is kept in either |
| Arazzo and Overlay are listed under OpenAPI | Same host, licence, and markup |

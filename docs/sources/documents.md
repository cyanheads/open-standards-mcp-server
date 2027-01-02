# Document sources

How the server lists, dates, fetches, and parses NIST, OASIS, and CommonMark. MCP, CloudEvents, OCI, and OpenTelemetry are in [`markdown.md`](markdown.md), and the other publishers in [`web.md`](web.md).

Types are in `src/domain/model.ts` and `src/services/sources/source-adapter.ts`. HTML goes through the reader described in [`web.md`](web.md) § HTML parser, so this file gives only what each publisher adds to it. The rules for reading a PDF's layout are in the comments of `src/services/sources/shared/pdf/`. Here are the files that made them necessary.

## Shared rules

- **Refresh:** weekly for NIST and OASIS, daily for CommonMark. Each list has a row check. A list that fails it is an error, so the stored one stays.
- **Dates** are the ones the publisher prints, never a timestamp of the file or the request.
- **Character sets:** Word exports on `docs.oasis-open.org` declare `windows-1252` and are not valid UTF-8. The bytes are tried as UTF-8 first, then in the declared set (`src/services/http/decode-text.ts`).
- **Pace:** `csrc.nist.gov` asks for 10 seconds between requests and `www.oasis-open.org` for 5. Background reads keep to both.
- **PDFs are downloads:** `nvlpubs.nist.gov` can stall part-way through a file and accepts ranges, so a retry asks only for the missing bytes.

### Licences

| Body | Terms | Where they come from |
|:-----|:------|:---------------------|
| NIST | No US copyright; NIST asks for a credit line | `src/domain/bodies.ts` |
| OASIS | Copies in whole or in part, unmodified and with the notice | The document's own `Notices` section, or what its title page prints from "Notices" on (AMQP 1.0, DITA 1.1, UBL 2.0). The footnotes of a Word page are left out of it |
| CommonMark | CC BY-SA 4.0 | `src/domain/bodies.ts` |

## PDF text

NIST publishes FIPS and most SP 800 documents only as PDF. So are SAML 2.0 and 38 other OASIS documents.

**Library.** `unpdf`, called directly through `getDocumentProxy`. The framework's `pdfParser.extractText` returns one string per page, without outline, font, position, or tags. Font names are known only after `page.getOperatorList()` has run, in a document opened with `fontExtraProperties`.

**Limits.** 25 MB and 1,000 pages per file, and one PDF at a time. Past either the document is link only (`too_large`, `too_long`). SP 800-53 Rev. 5, with 492 pages, takes about 3.5 s of CPU and 260 MB at its peak. Pages are read one by one, and the caller's signal is checked between them.

**Tagged or not.** A file is read by its tags when they hold most of the text of a sample of its pages, and by its layout otherwise. OASIS's files are always read by layout, since their tags call numbered headings list items.

**Scans are not read.** SP 800-16 is one: pictures with invisible text from character recognition laid over them, much of it wrong ("ACQUISmON"). A file whose sampled pages mostly have only invisible text gives `no_text`. A single page that is a picture gives nothing: nine of the 72 pages of SP 800-92, with § 4.3 and Appendix C.

Every block has its page, counted from 1 in the file, and a section links to `#page={n}`. A character that can't be read is U+FFFD, and the tools then tell the caller to open the page.

### Tagged files

Nearly every NIST PDF is tagged on every page. SP 800-92 and the AI RMF (NIST AI 100-1) are not. The tags have gaps and errors that the reader works around:

| What a file does | Seen in |
|:-----------------|:--------|
| Text in no tag, in the middle of a tagged line or paragraph | FIPS 180-4, SP 800-207 |
| Labels of a drawing marked as artifacts, as headers and footers are. An artifact is dropped only in the outer inch of the page or when another page has the same one at the same place | FIPS 198-1, page 11 |
| A table given whole on every page it touches, with empty cells for the other pages | all, by `getStructTree()` |
| Lines of a formula drawn out of order. One line is put in order; a formula that stacks several stays jumbled | FIPS 180-4, pages 24 to 28 |
| Letters of the `Symbol` font as private-use characters, mapped through Adobe's encoding | FIPS 180-4 |
| A formula font that gives every letter twice, and many of them wrong. Each pair becomes U+FFFD | FIPS 186-5, `0 < k < n` |
| A ligature lost from the text, so that the outline spells a heading better than the page | FIPS 197, "Defnitions" |
| A soft hyphen in the tag's `alt` at a divided word | FIPS 203 |
| Footnotes with no tag but `P`, told by the raised number they begin with | FIPS 197, FIPS 203 |
| The tag of a contents line on 125 paragraphs of the body | SP 800-53 Rev. 4 |
| Numbered items tagged as paragraphs, about 300 of them | FIPS 186-5 |
| One tag around a whole list | SP 800-82 Rev. 3, FIPS 201-3 |

A raised number is a footnote's mark after a word or the end of a sentence, and an exponent after a number. Marks leave the text, and the footnote follows the block that has its mark.

### Sections

An outline of five or more entries gives the sections, and otherwise the contents list and the heading tags do (FIPS 180-4, 200, 202). Things to know before changing `pdf/headings.ts`:

- An entry can lead to the page before or after its heading (FIPS 203 § 2.4.3), and titles are compared by letters and digits only.
- Word often tags the number of a heading as a list label and its title as the heading: 35 of 41 entries of SP 800-38D.
- An entry whose title stands only in a table cell is no section (seven in FIPS 140-2).
- The outline can lack numbered headings that the page has. FIPS 201-3 has 22, such as § 4.1.4.1.
- FIPS 200 tags only four of its seven headings, and its contents list names the rest.
- SP 800-22 tags pieces of its formulas as headings. Where there is a contents list, a tagged heading it lacks counts only with a number.
- In a file read by layout the contents list wins when it finds more: the outline of the AI RMF leads to the wrong page for a third of its chapters.

### Files read by layout

- **Line numbers.** OASIS numbers the lines in the left margin, most often through the whole document. The numbers go to `ids` (`line-401`), because errata cite them. Numbers that begin again on every page are no addresses (EDXL-DE).
- **A row without a line number** is part of a table or a drawing, except for captions and boxed programs (the RBAC profile of XACML 2.0).
- **Tables** are found by the borders of their cells in OASIS's files, and elsewhere by a bold row of column names or a list in two columns. The names in the boxes of a drawing are no table.
- **Columns.** The contents of DITA 1.0 stand in two columns, whose lines are at different heights.

## NIST

### Catalog

`csrc.nist.gov/publications/fips` and `/publications/sp800`, neither with a validator. The table states its own number of rows in `data-total-records`. The rows read must equal it, with at least 10 FIPS and 200 SP 800.

**`id` and `series` come from the `href`, not from the number column.** Three rows are all numbered `800-73-5` and two `800-38A`. `nistPublication()` in `src/domain/reference/urls.ts` reads the path:

| Path part | `id` | In `series` |
|:----------|:-----|:--|
| `/pubs/fips/186-5/` | `FIPS186-5` | `FIPS186` |
| `/pubs/sp/800/53/` | `SP800-53` | yes |
| one letter, `/63/b/` | `SP800-63B` | yes |
| `pt1`, `v2` | `SP800-57pt1`, `SP800-160v2` | yes |
| a bare number after those, `/63/b/4/` | `SP800-63B-4` | no |
| `r5`, `ver2` | `SP800-53r5`, `SP800-45ver2` | no |
| `sup` | `SP800-38A-sup` | yes |
| `upd1`, `final`, `final-(1)` | nothing: the entry is the newest printing | no |
| any other last part | `-ipd`, `-fpd`, `-2prd` | no |

- **`version`** is the revision number that ends the id, and a first edition has none. An update shows only in `published`. The version of a text is the catalog's own for controls (`5.2.0`), and otherwise the entry's `version` or its date.
- A legacy CSRC detail address can include a volume and revision together (`vol-1-rev-1`), a revision with an update (`rev-1a`), Revision A of SP 800-27 (`rev-a` → `SP800-27R`), an addendum (`addendum` → `-sup`), a second edition (`second-edition` → `-e2`), or a terminal `draft` stage (`ipd`). Only a genuinely revisionless address names the first edition, and an unrecognized qualifier offers the catalog's entries for that number as candidates without selecting an edition.
- **Groups.** A number that NIST gave only to parts or volumes stands for all of them: `SP800-57` is Parts 1, 2, and 3. So does one whose only document of its own is a draft: `SP800-60` is Volumes 1 and 2 until Rev. 2 is final.
- **Drafts** are listed and can be read, but are not indexed.
- **Two fixed entries** have controls as data and are in neither list: `CSF2.0` and `AIRMF1.0`.

### Publication page

The page behind `url` has what the list lacks: the abstract, keywords, authors, PDF address, withdrawal, replacement, and planning note. `detail()` reads it. Until then the result says that the page was not read.

- The PDF is the first `pub-local-download-link` whose address ends in `.pdf`. FIPS 186-5 has an errata spreadsheet under the same id. The address can't be built from the number, since older files are under `/nistpubs/Legacy/SP/` with other names.
- A page without a PDF is link only (the second preliminary draft of SP 800-38D Rev. 1).
- `publisherNote` is `pub-planning-note` up to the next heading. The paragraphs in most notes end the one around them, and with it the element that has the id.
- An obsolete draft names its replacement in `pub-obsoleted-message`, where others have `pub-superseded-container`.

### Currency

| Source value | `isCurrent` | `status` |
|:-------------|:--|:--|
| list `Final` | true | `Final` |
| list `Draft` | true, with `isDraft` | the stage in brackets, "Initial Public Draft" |
| page names a replacement, without a withdrawal | false | as listed |
| page has a withdrawal | false | `Withdrawn` |
| page has another message about its standing | unknown | the message |

- **Superseded and still listed as final.** FIPS 140-2 is one: only its page names FIPS 140-3. So the list isn't done until the page of every final with a later final in its series has been read.
- **Withdrawn publications are in neither list.** Their address is built from the id with the table above and `/final`. When that is a 404, `/upd1/final` and `/upd2/final` are tried, since a first printing can be gone when its updates are not.
- **Each update withdraws the printing before it under the same name.** `/pubs/sp/800/53/r4/final` says "Superseded by SP 800-53 Rev. 4". The chain is followed while the id stays the same, and the last page is the publication that a citation means. `supersededBy` holds the ends of the rest of the chain.
- **Unlisted publications walked along a replacement chain are kept.** `detail()` returns the other publications read along the chain (each at its newest printing, with its own reachable `supersededBy` ends) in `also`, and `CatalogService` stores them without overwriting `listed` rows. That lets plain-number citations to an all-withdrawn series (such as `SP 800-67` or `SP 800-64`) resolve to the newest withdrawn edition, and lets `superseded_by` carry the replacement's title, URL, and status.

### Text sources

| Document | Read from |
|:---------|:----------|
| SP 800-53 r4 and r5, 800-171 r3, 800-172 r3, 800-218, CSF 2.0, AI RMF 1.0 | OSCAL catalog, with the chapters around the controls from the PDF |
| SP 800-63-4, 63A-4, 63B-4, 63C-4 | `pages.nist.gov/800-63-4/` |
| everything else | the PDF |

A 404 makes the document link only.

### PDF documents

- **Front matter and announcements.** A FIPS opens with an announcement numbered from 1, so FIPS 140-3 has two sections 1. The body keeps the number as its id, and the announcement takes the `~2` form. `withFipsAnnouncement()` in `src/services/sources/nist/pdf.ts` gives the announcement `role: 'body'` (splitting it out of `front` or `Keywords` into an `announcement` section, or promoting existing announcement sections on FIPS 140-3, 198-1, and 201-3) so its requirements are searched and listed while the title page, foreword, abstract, and keywords keep their roles.
- **Security requirements in PDFs.** In §§ 3.1 to 3.14 of SP 800-171 Rev. 1 and 2 (`3.x.y`) and SP 800-172 of 2021 (`3.x.ye`), `withSecurityRequirements()` turns each requirement paragraph and its discussion into an addressable section and marks the requirement sentence with its `requirement_id` so it can be cited, listed, and paired with Rev. 3.
- **Numbers** can lack the space after them ("1.1Security Level 1") or have one inside ("4. 11 Mitigation of Other Attacks", § 4.11 of FIPS 140-2).
- **Definitions.** Under a heading with glossary, definitions, terms, acronyms, abbreviations, or symbols, a table with text in two columns gives a `definition` per row. A row with an empty first cell continues the one above, also over a page break. FIPS 197 has a row for every printed line. A glossary can also pair a term paragraph with the meaning below it, as in SP 800-61 Rev. 3 Appendix B. Attached lists and notes stay with the definition. The glossary export covers only some of these terms.
- **Keywords.** A glossary entry, a table row or an explicit statement in prose can declare a keyword. The words a definition uses to explain a term need not themselves be defined. The declaration stays available as evidence and is excluded from the list of requirements.
- **Keywords.** NIST uses lowercase "shall". FIPS 186-5 § 2.1 defines "Shall" and "Should" without a case, so only those two count there in lowercase. FIPS 201-3 says that its capitals alone count. SP 800-52 Rev. 2 says that "need", "can", and "may" are not normative. A document that defines no keyword has no `convention`, and every lowercase keyword in it counts.

### OSCAL catalogs

`raw.githubusercontent.com/usnistgov/oscal-content`, one file per publication, up to 10.4 MB, with `ETag`. `src/services/sources/nist/oscal.ts` prints each control the way the publication does, so that a quotation matches the PDF.

| Part of the file | Becomes |
|:-----------------|:--------|
| groups and controls | a section each. The `label` without a class is the `number`: `AC-2(3)` |
| `statement` and its items | blocks with a requirement each. The part's id (`ac-2_smt.a`) is in `ids` and in `requirements`, which is what gives a statement the basis `control` |
| `guidance`, `example`, effects on an adversary (800-172), suggested actions (AI RMF) | `informative` paragraphs |
| `overview` | the text of an AI RMF subcategory, which is its statement. Elsewhere an introduction |
| links `related` and `reference` | the lines printed below a control: "Related Controls: AC-3, AC-5.", "References: [SP 800-162]." The AI RMF's are the reading list of its playbook, and are left out |
| parts named `assessment…` or `objective…` | nothing. They are SP 800-53A, another publication |

- **Parameters** are printed as `[Assignment: organization-defined time period]` and `[Selection (one or more): …]`. "organization-defined" is added only when the label lacks it, and `usage` goes before `label`. A choice can hold parameters.
- **Withdrawn controls** keep their section, with `replacedBy`. The link's `rel` is `incorporated-into` in one catalog and `incorporated_into` in another, and `addressed_by` in a third. Its target can be a control, an item of one, or a bare id. Rev. 4 links three to the whole publication, which is no target. In 800-172 a bare number is a requirement of 800-171. CP-10(3) and SC-19 of Rev. 5 name none.
- **Baselines** are files of their own and fill `profiles`. One that names none of its catalog's controls fails the read, since every control would look like one that no baseline asks for.
- **Rev. 5's version** is `metadata.version`. The title of its HIGH profile still says 5.1.1.
- **Chapters** come from the PDF, unless every address asked for is a control's. What the PDF says of the controls themselves is left out, and a family gets the number of its PDF section in `ids` (3.1 for "Access Control"). When the PDF can't be read at all, the document is the controls alone and says why.
- **Links.** A control links to the publication's page. The data has no address for a control.

| Catalog | Sections | Controls | Withdrawn (with a target) | Blocks | Informative blocks |
|:--------|--:|--:|--:|--:|--:|
| 800-53 r5 (5.2.0) | 1,216 | 1,196 | 182 (180) | 3,914 | 1,991 |
| 800-53 r4 | 940 | 922 | 96 (94) | 2,877 | 1,291 |
| 800-171 r3 | 147 | 130 | 33 (27) | 545 | 264 |
| 800-172 r3 | 132 | 115 | 12 (12) | 1,299 | 1,158 |
| CSF 2.0 (subcategories) | 225 | 185 | 91 (87) | 576 | 363 |
| 800-218 (tasks) | 65 | 42 | 0 | 305 | 240 |
| AI RMF 1.0 (subcategories) | 95 | 72 | 0 | 1,039 | 944 |

Baselines: Rev. 5 low 149, moderate 287, high 370, privacy 96; Rev. 4 low 124, moderate 261, high 343.

### SP 800-63-4 pages

- **Numbers are counted.** A style sheet prints them, and the page has only the chapter in `data-section`. An `h2` to `h4` counts within its parent. Nearly every numbered cross-reference in the four volumes agrees with the count, and the rest are old numbers in NIST's own text.
- **Anchors repeat.** Two headings of 63B and four of 63C have the id of an earlier one, so they link to the chapter around them.
- **`informative`** comes from what a chapter says of itself, and then from § 1.2 "Document Structure": "Section 1 introduces the document. This section is informative."
- **63A has two appendices B.** The second is `B~2`, and the sentence about Appendix B in § 1.2 means that one.
- **Keywords** count in capitals only (§ 1.1). NEED NOT is one of them. CAN and CANNOT, which § 1.1 defines too, state what is possible and are not counted.
- **Footnotes** stand at the end of a chapter in the page, and are moved behind the block that has their mark.

### Glossary

`csrc.nist.gov/csrc/media/glossary/glossary-export.zip`, with `ETag`. One JSON file, up to 32 MB unpacked, behind a byte order mark. It must hold as many terms as it states, and at least 8,000.

- **Terms that mean the same are under one heading.** What publications define as "Authentication" is under "authenticate", and "Password" under "memorized secret". So a definition stands under the term its source prints (`underTerm`), and a second time under the heading, with the printed term in `definedFor`. By the heading alone, about 2,000 definitions could not be found by their own name.
- **One row per source.** Names come in two styles, `NIST SP 800-160 Vol. 1 Rev. 1` and `NIST SP 800-160v1r1`. The row has the id made from the name whether or not the catalog has it, and the store keeps whichever leads somewhere.
- **`sourceStatus`** is `Superseded` or `Withdrawn` from the source's note, and the row is then not current.
- About a third of the sources are neither FIPS nor SP 800 (NISTIR, CNSSI) and have no catalog entry. Two definitions have no source at all, and theirs is `NIST CSRC Glossary`.
- Definitions can be HTML or plain text, and nothing says which, so a `<` that starts no tag is text.
- When the export and a terminology section give the same term and meaning in one document, the section supplies the more precise citation. Whitespace runs can differ. Preserve notation, aliases and distinct source status.

## OASIS

### Catalog

`www.oasis-open.org/standards/`, one page. Its `Last-Modified` is the time of the request, so it can't be used to skip a read. Each approval is a `<details>`. There must be at least 400, with at least 180 of the class `standard_type-oasis-standard`.

**An entry is an approval, not a document.** MQTT 5.0 has three, one per stage, and OData 4.01 is one with two parts. So entries are built from the files that an approval links on `docs.oasis-open.org` and `docs.oasis-open-projects.org`:

1. Below the stage folder, files in folders for schemas, examples, documentation, or models are skipped. Above it such a name is part of the title: `/tag/model/v1.0/os/` is the Test Assertions Model. Copies with the changes marked (`-diff`) and pages at a namespace's address are skipped too.
2. `readOasisFile()` in `src/domain/reference/oasis-files.ts` reads the id and the stage from a path, for the list and for an address a caller pastes. `mqtt-v5.0-os` is stage `os` of `MQTT-5.0`. The folders give what a name lacks: `/dita/v1.1/OS/archspec/archspec` is `DITA-1.1-ARCHSPEC`.
3. `-errata01-os-complete` is the standard with its corrections merged in, and a version of it. Older names for the same are `-os-01-e1` and `-spec-errata-os`. `-errata01-os` alone is the list of corrections, a document of its own.
4. About 30 files were renamed between two stages in ways no rule covers. They are in the table `SAME_DOCUMENT`.
5. Files with one id are versions of one entry. HTML is preferred to PDF.

`version` is the last dotted number in the id, or the one that ends the title. `series` is the id without it and without a `-SPEC` right after it: `XACML-3.0-RBAC-1.0` is version 1.0 of `XACML-3.0-RBAC`. `seriesDefault` prefers the highest OASIS Standard, then the highest finished specification, then a draft.

**A row can cite several documents**, each with a name in brackets, a title, and an address. Any of the three can be missing, so whatever follows an address begins the next citation.

**Not everything has text:**

- 32 approvals link nothing that is read, such as a ZIP or a page on `www.oasis-open.org`. Each is a link-only entry whose id comes from its title (`RELAX-NG-SPECIFICATION`). It has no `series`, so that a bare "XACML" or "DocBook" can't lead to one.
- The approvals of CAP 1.1 and OpenDocument 1.0 link the text of their corrections alone. The standard has a link-only entry beside that of the list.
- DITA 1.0 and WebCGM 2.0 and 2.1 are HTML pages behind an index. Their PDF is read, and `url` stays the index page.
- Akoma Ntoso 2.0 Part 2 is 47.7 MB (`too_large`). The fonts of the SAML Token Profile 1.0 don't say which letters they show (`no_text`: fewer than half of its characters are letters).
- AMQP 1.0's complete edition repeats the parts, so it is not indexed.

The approvals page gives 535 entries: 454 with HTML, 46 with a PDF, and 35 with a link. The 310 indexed ones are OASIS Standards and their errata.

The weekly `oasis-committee` list is deferred and runs on the `fill` lane, starting from the approved documents’ version directories. It reads higher editions at the highest committee stage (`cs`, `csd`, `csprd`), including the numbered parts of OData. Marked-up comparisons and review metadata are excluded. While it has not finished (loading or after a failure), calls use the approvals without turning misses into `unavailable`, disclose that newer committee editions aren't covered yet on misses and OASIS matches, omit namesake notices on unrelated matches, and keep OASIS listed in reference, coverage, fill, and group checks. Scan progress checkpoints every five roots and on abort or failure into `meta` (`oasis-committee:scan`, keeping `SCHEMA_VERSION = 1`) so interrupted runs resume remaining roots across restarts without re-reading finished directories, discarding checkpoints older than the weekly interval or a newer server version and re-scanning any root whose approved baseline moved. A failed directory read leaves the previous list in place; completion atomically replaces `oasis-committee` (protecting newer approvals in `oasis`) and clears the checkpoint. The catalog combines both lists when computing the default edition and `newerInSeries`, so each can refresh independently.

### Currency

- **`isCurrent` is always true.** OASIS publishes no supersession and no withdrawal, and the status meanings say so.
- **`isDraft`** is true only at a draft stage. A committee specification is finished work that is not an OASIS Standard. The one draft on the approvals page is the errata of WS-Reliability 1.1, "Committee Draft 1.0", which was never approved.
- **The type comes from the class of the row.** The words "OASIS Standard:" stand above the file links of every approval.
- **The stage comes from the file name, then "Cite as", then the folder.** The citation for "Subject-based Profiles for SAML V1.1 Assertions" says 02 where its title page and file name say 01. Four citations have no number, eContracts 1.0 among them, and `status` is then "Committee Specification".
- **Order of stages:** the text with corrections merged in, then the OASIS Standard, then the highest stage number.
- **`newerInSeries` crosses series.** OASIS renames files between versions, so a later version can be in another series: XACML 2.0 to 3.0, STIX 1.2.1 to 2.1, OpenDocument 1.2 to 1.3, SAML 1.1 to the eight parts of 2.0. Documents with the same title or acronym count when they are later than every version of the entry's own series and of no other part. PKCS #11 3.1 replaces two series, which only its text says (`GOES_ON_IN` in `oasis/list.ts`).
- **`updatedBy`** names an errata list only while no text has its corrections merged in.
- **"Latest version" can name another version.** TAXII 2.1 gives the address of TAXII 2.0, so it is never used.

### Fetch

- **Versions.** The folder above a stage lists the other stages, drafts included, which the list of approvals omits. Stages from before the corrections are one folder up: `/v3.1.1/os/` beside `/v3.1.1/errata01/os/`. The listing of each stage's folder says what its file is called, since names changed: `ws-trust-1.4-spec-os.html` became `ws-trust-1.4-errata01-os-complete.html`.
- **The page must be the document asked for, at its stage.** The first address of the document on the title page is its own, under "This version".
- **`no_text`** for a page with more contents than text and no numbered section, which only leads to other pages, and for a sheet from Excel (EML 5.0's data dictionary has 240,000 cells).
- **A page fails** when it lacks more than a quarter of the numbered sections that its own contents name, since its headings were not recognised. Fewer can be the publisher's: TOSCA 2.0 and WSRP 2.0 misprint a number each, and CAP 1.2 has 8 of 47 as rows of a table. Lines that link to another file don't count (OpenDocument 1.2).
- **Validators.** HTML files have `Last-Modified` and no `ETag`.

**DITA 1.1 to 1.3** is a page for each topic, up to 982. A caller gets the topics asked for, with those below them when they are no more than 24 pages, or the page with the contents, and `partial` is set. The background fill reads all of them in up to nine minutes. DITA 1.1 prints the numbers of its topics in the contents only. DITA 1.3 puts red marks (`►`, `◄`) around what its errata changed, inside of sentences and headings. They are left out, as in its contents, so that a changed sentence can be found and compared.

### HTML exports

| Family | Documents | Read by |
|:-------|:----------|:--------|
| Word (also through HTML Tidy), OpenOffice, LibreOffice | MQTT, STIX, SARIF, XACML, KMIP, PKCS #11, OpenDocument, ebMS | `rewriteWordHtml()`, then the `word-export` profile |
| Generated pages | CSAF (pandoc), AMQP (XML), CMIS (TeX4ht) | the `word-export` profile |
| ReSpec | OSLC, whose sections are cited by number | the `respec` profile |
| DocBook XSL | UBL, XLIFF 2, DocBook | the `docbook` profile |

A word processor marks lists, code, notes, and appendix headings only by class, font, and margin. `rewriteWordHtml()` turns the page into the HTML its look stands for, and its comment lists what becomes what. The quirks behind it:

- Appendix headings are often paragraphs (12 at level 1 in SARIF). BIAS 1.0 sets 83 of its 168 numbered headings as bold text without a class, which only its contents show to be headings.
- MQTT 3.1.1 sets 56 captions as `h5`.
- STIX has no class for code, only the font. Whatever the font of the spaces around it, a line whose letters are all in a typewriter font is code.
- A heading in OpenOffice's pages can lack its number, which the contents have.
- A letter in a symbol font is the symbol it shows, and a table of one cell is a frame.
- `blockquote` is a note, except in DocBook's pages, where UBL has rules in it.

**Sections.** The parent is the section with the number one level shorter, whatever the size of the heading. Anchors change between editions, so `id` is the printed number. 17 headings of XACML have no anchor and link to the section around them. In DocBook's pages a heading without a number has the level of its element, so "References" after the last appendix isn't inside it.

**Definitions.** Under a terminology heading, bold text that opens a paragraph or a list item is a term, and so is each row of a table of two columns.

**Keywords** count in capitals only, except in DocBook 4.5, where "these words are not capitalized in this document".

### MQTT

- A requirement is highlighted and followed by its id: `[MQTT-3.1.0-2]`. The highlighted text is the statement when it has a keyword, and otherwise the sentence with the id is. An id after "the requirements of" is cited there and numbers nothing.
- A block can have up to four ids. An id alone on a line after a list numbers every item of it. MQTT-3.1.3-5 spans two paragraphs, and both have it.
- **Appendix B repeats the requirements, not always in the same words.** For MQTT-3.1.2-9 the body requires the "Will Payload" field and the appendix the "Will Message" field. The appendix is marked non-normative. It has the role `back-index`, and its ids are used only when the body lacks them, as with MQTT-3.2.2-8.
- **Misprinted ids** are stored in the usual form: `[MQTT-3.1.2.7]`, `[MQTT-3.3.1.-1]`, and `[MQTT-3-8.3-4]` in 3.1.1, `[MQTT-4.2-1]` in 5.0.
- "Non-normative comment" and "Non-normative example" are bold, indented paragraphs. They and the indented ones after them are notes.

### SAML 2.0

The list has one approval, which links a ZIP and the errata. The eight documents are fixed entries (`SAML-CORE-2.0` and so on) in the group `SAML-2.0`, each a PDF under `https://docs.oasis-open.org/security/saml/v2.0/`. They have neither tags nor an outline. Lines are numbered through the whole document, 1 to 3595 in Core, and the errata cite those numbers.

Paragraphs that begin "Note:" are informative, by § 1 of each part. The whole of Security and Privacy Considerations is, by its own abstract.

**Approved errata** (`sstc-saml-approved-errata-2.0.html`) are the list `oasis-errata`, so that a failure of this page leaves the list of documents alone. 85 items give 102 records, one for each document that an item changes: `SAMLCore-E12`. The class of a paragraph says whether it has the old or the new wording, except in E74, where only the line above it does. Struck-out words are left out of a new wording. Nine records have no wording, since the page only describes the change.

## CommonMark

- **Catalog.** `spec.commonmark.org/` lists every version with its date, back to 0.5. There must be at least 20, and the newest must be the one named "Latest version". The rest have the status "Version", with `editionInForce` set to the newest. Only the newest is indexed.
- **Examples.** The page shows a tab as `→` and drops a blank line at the end of an example, and spaces at the end of a line mean something in Markdown. So the code of an example comes from `/{version}/spec.json`, with `→` for each tab. No example has a `→` of its own. An example that differs from the test file, but for white space at its end, fails the read.
- **Versions up to 0.12** have no `spec.json`, though the list links one for 0.11 and 0.12. For a later version a 404 is a failure.
- **Stated changes** are `/changelog.txt`, back to 0.13. It names versions that have no page, such as 0.31.1.
- **Keywords:** none, so there is no `convention`. Requirements are stated as definitions, and the examples are the testable part.

## Counts to check against

After a change to a reader, parse a few of these and compare. A keyword block is a block in a `body` section, with neither of them informative, that is no note or code and has at least one match of `findKeywords()`. Only matches in capitals count when the document's `caseRule` is `upper`.

| Document | Sections | Blocks | Paragraph | List item | Definition | Note | Code | Table | Keyword blocks |
|:---------|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| FIPS 186-5 | 88 | 1,311 | 632 | 567 | 91 | 17 | 0 | 4 | 196 |
| SP 800-207 | 70 | 402 | 227 | 141 | 22 | 9 | 0 | 3 | 134 |
| SP 800-38D | 43 | 491 | 333 | 112 | 42 | 2 | 0 | 2 | 73 |
| SP 800-61r3 | 17 | 258 | 191 | 64 | 0 | 0 | 0 | 3 | 27 |
| SP 800-63B-4 | 146 | 958 | 472 | 291 | 171 | 19 | 0 | 5 | 253 |
| MQTT 5.0 (`os`) | 297 | 1,782 | 939 | 586 | 15 | 179 | 4 | 59 | 255 |
| MQTT 3.1.1 | 169 | 1,033 | 533 | 369 | 9 | 61 | 3 | 58 | 144 |
| STIX 2.1 (`os`) | 314 | 2,150 | 1,318 | 497 | 25 | 0 | 160 | 150 | 290 |
| SARIF 2.1.0 (`errata01`) | 551 | 2,991 | 1,232 | 970 | 91 | 511 | 182 | 5 | 779 |
| CSAF 2.0 | 316 | 2,380 | 808 | 966 | 73 | 197 | 333 | 3 | 268 |
| OData 4.01 Part 1 | 216 | 1,605 | 970 | 504 | 0 | 0 | 127 | 4 | 550 |
| XACML 3.0 (`errata01`) | 240 | 2,182 | 1,380 | 559 | 43 | 13 | 170 | 17 | 366 |
| AMQP 1.0 Transport | 70 | 435 | 278 | 8 | 43 | 0 | 86 | 20 | 102 |
| SAML errata | 93 | 738 | 593 | 133 | 0 | 2 | 10 | 0 | 148 |
| SAML Core 2.0 (`os`) | 162 | 1,296 | 818 | 357 | 0 | 10 | 110 | 1 | 259 |
| CommonMark 0.31.2 | 46 | 2,782 | 1,310 | 113 | 0 | 0 | 1,359 | 0 | 0 |

Lines of a contents list are list items.

## Decisions

- **NIST's PDF structure comes from the file's tags.** They separate page furniture from text without guessing at positions.
- **`unpdf` directly, not the framework's wrapper.** The wrapper returns text only and would add `pdf-lib`.
- **Controls from OSCAL, printed the way the publication prints them.** The placeholders read as in the PDF, so a quotation matches it.
- **SP 800-53A's assessment parts are left out.** They ship in the same file and are another publication. Under SP 800-53 they would repeat every statement.
- **OASIS documents are built from file names.** The list has one entry per approval, and titles vary between stages of the same document.
- **MQTT requirements come from the body.** The appendix that lists them is marked non-normative, and its wording differs in places.

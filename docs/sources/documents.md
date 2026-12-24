# Document sources

How the server lists, dates, fetches, and parses NIST, OASIS, and CommonMark. Each body's section is complete on its own; the parts they share come first. The Model Context Protocol, CloudEvents, and OCI are in [`markdown.md`](markdown.md).

Types are the ones in [`../design.md`](../design.md) § Shared Model. HTML pages go through the machine in [`web.md`](web.md) § HTML parser; this file gives each publisher's profile for it.

## Shared rules

### Lists

- A parsed list replaces the cached one only when it passes its row check, given per body. Otherwise the cached list stays, with its own `checkedAt`, and the failure is logged once per refresh.
- A failed refresh serves the cached list. With no cached list, the body is unavailable: retryable, and the error names the source.
- Refresh is weekly for NIST and OASIS, daily for CommonMark.

### Text

- Decode by the charset the page declares. Every OASIS export made with Word that was checked declares `windows-1252`, and none of them is valid UTF-8.
- Runs of whitespace, `&nbsp;` included, become one space, except in `code`.
- Superscripts follow the rule in [`web.md`](web.md) § From tags to blocks: `2<sup>128</sup>` is `2^128`.
- Table text is tab-separated cells and newline-separated rows.
- Section ids that repeat take `~2`, `~3` in document order.
- Dates are read from the text the publisher prints, never from a timestamp.

### Fetching

- One queue per host. `csrc.nist.gov` publishes `Crawl-delay: 10` and `www.oasis-open.org` publishes `Crawl-delay: 5`; background reads keep to both. A read a caller is waiting for goes ahead of the background queue.
- A body shorter than its `Content-Length` is a failed read, even with status 200, when it was sent uncompressed. `nvlpubs.nist.gov` can stall part-way through a file and accepts ranges, so the retry resumes with `Range`.
- `www.oasis-open.org/committees/download.php` and `csrc.nist.gov/publications/search` are disallowed by those sites' `robots.txt`. The server requests neither.

### How shared fields are filled

| Field | PDF | OSCAL | OASIS HTML |
|:------|:----|:------|:-----------|
| `depth` | nested `L` tags | nested item parts | enclosing `ul` and `ol`. For Word paragraphs, an item with a larger left margin than the open one is a level deeper, and one with an earlier item's margin returns to its level |
| `marker` | the `Lbl` text, unless it is a bullet | the item's label, `a.` or `(1)` | the number or letter before the spacer |
| `headerRows` | leading rows made only of `TH` | — | leading rows inside `thead`, made only of `th`, or in which every cell is bold (148 of 150 tables in STIX 2.1) |
| `terms` | the first cell of a definition row | — | `dt` or `p.Definitionterm` |
| `page` | the page of the file, from 1 | never | never |

`text` never holds the marker. A definition's `text` is the term, a newline, and the description. `authors` is absent except for NIST, whose publication page lists them in `pub-author-{n}`.

### Attribution

| Body | Licence | Address |
|:-----|:--------|:--------|
| NIST | No US copyright; NIST asks for a credit line | `https://www.nist.gov/open/copyright-fair-use-and-licensing-statements-srd-data-software-and-technical-series-publications` |
| OASIS | OASIS copyright notice: copies in whole or in part, with the notice and unmodified | the document's own `Notices` section, or what its title page prints from "Notices" on (AMQP 1.0, DITA 1.1, UBL 2.0), without the footnotes of a Word page |
| CommonMark | CC BY-SA 4.0 | `https://creativecommons.org/licenses/by-sa/4.0/` |

`copyright` is the line starting "Copyright ©" in OASIS Notices. NIST and CommonMark documents have none.

## PDF text

NIST publishes FIPS and most SP 800 documents only as PDF, and SAML 2.0 is PDF only.

### Library

`unpdf` 3, called directly. The framework's `pdfParser.extractText` returns one string per page: no outline, font size, position, or tag. `getDocumentProxy` from the same package gives all of them.

| Need | Call |
|:-----|:-----|
| Outline with page and height | `getOutline()`, `getDestination()`, `getPageIndex()` |
| Text with position, size, and tag | `page.getTextContent({ includeMarkedContent: true })` |
| Tag tree | `page.getStructTree()` |
| Font names | open with `fontExtraProperties: true`, run `page.getOperatorList()`, then `page.commonObjs.get(fontName).name` |

Pages are read one at a time, so the adapter checks the caller's signal between pages. The slowest page measured took 238 ms of CPU and the median page 4 to 7 ms.

| Document | Pages | CPU Node / Bun | Peak memory Node / Bun |
|:---------|--:|--:|--:|
| FIPS 186-5 | 86 | 0.82 / 0.73 s | 119 / 107 MB |
| SP 800-207 | 59 | 0.62 / 0.58 s | 102 / 91 MB |
| SP 800-38D | 39 | 0.44 / 0.43 s | 95 / 86 MB |
| SP 800-61r3 | 48 | 0.61 / 0.63 s | 111 / 91 MB |
| SAML Core 2.0 | 86 | 0.60 / 0.59 s | 121 / 74 MB |
| SP 800-34r1 | 149 | 0.84 / 0.87 s | 128 / 110 MB |
| SP 800-53r5 | 492 | 3.52 / 3.33 s | 260 / 237 MB |

Limits: 25 MB and 1,000 pages per file, one PDF parse at a time. Past either, the document is link only and the result says which limit it met.

### Tagged PDFs (NIST)

26 of the 28 NIST PDFs checked are tagged on every page: the file itself says which text is a heading, list item, table cell, footnote, or page furniture. Read the tag tree there, not the layout. NIST AI 100-1, the AI RMF, has no tags either. SP 800-92 has no tags and no outline, and SP 800-16 is a scan with a few. SP 800-32 and SP 800-38A have tags and no outline.

1. Each text item sits in a marked-content run. A run whose id is in the page's tag tree belongs to that tag. An artifact outside the tree is dropped when it is within an inch of the top or bottom edge, or when another page has the same one at the same place, whatever its numbers: a running header, footer, or page number. One without a letter or digit, such as a bullet, is dropped too. Any other becomes a paragraph before the first block below it. An `Artifact` tag inside the tree is a drawing, and its labels are kept (FIPS 198-1, page 11). Text in neither is kept and joined to the block before it: SP 800-207 has a footnote mark and the words ") hosting the enterprise resource." there. Text in no tag and no artifact goes into the line it stands on, else with the text drawn before it: FIPS 180-4 has "Ch(x, y, z)" in no tag and "= (4.2)" of the same line in one.
2. Blocks come out in tag-tree order.

| Tag | Block |
|:----|:------|
| `P`, `Caption`, `BibEntry`, `BlockQuote`, `Figure`, `Artifact` | `paragraph`; a figure gives the labels inside it |
| `LI` | `list_item`, label and body joined; nested lists follow as their own items |
| `Note` | `note`, `informative: true` |
| `Table` | `table`, one row per `TR` |
| `TOCI` | `list_item` in the `contents` section, role `toc` |
| `H`, `H1`…`H9` | a heading |
| `P` holding other block tags | a container: each child is its own block (FIPS 203, Algorithm 1) |

3. **Tables across pages.** `getStructTree()` returns the whole table on every page it touches, with empty cells for the other pages. Drop rows that are empty on this page. A table that starts a page continues the one before it when both trees have the same row count.
4. **Paragraphs across pages.** Join when the first block has no end mark (`. : ; ? !`, a closing bracket or quote), its last line reaches the right edge, no other block goes on with that line, and the second block is in the same column or fills its line and begins with a lowercase letter, a digit, or an opening bracket. A capital counts only after a word no sentence ends with ("in ⏐ Appendix A.4.1"). A block that begins with a list mark is never joined.
5. **Line ends.** Lines join with a space. After a line-end hyphen: drop it when the tag's `alt` is U+00AD (FIPS 203). Otherwise join without the hyphen if the unbroken word occurs more often in the document than the hyphenated one, and keep the hyphen in every other case.
6. **Lines.** A file can draw a line in any order: FIPS 180-4 draws the brackets of a formula first, then its letters. Pieces on one baseline that don't lie over each other are one line, read from left to right. A piece drawn after later lines goes back only into a gap about as wide as itself. Formulas that stack several lines stay jumbled (FIPS 180-4, pages 24 to 28). Superscripts are items under 85% of the block's main size whose baseline is raised by more than 15% of it. In a cell the main size is that of its table.
7. **Symbol fonts.** Code points U+F020 to U+F0FF in a font named `Symbol` map through Adobe's Symbol encoding (FIPS 180-4 has 466: U+F0C5 is ⊕, U+F0D9 is ∧). U+F8E6 to U+F8FE are bracket pieces and map to U+239B and following. Look up the font name only on pages that hold such a character.
8. **A font that gives every formula letter twice** gives many of them wrong: FIPS 186-5's `0 < k < n` reads as two d's. Each pair becomes U+FFFD, so that the caller is told to open the page.
9. **Characters.** U+0000 is dropped, and other control characters become U+FFFD.
10. **Footnotes** follow the block that holds their mark, and the mark leaves the text. After a word or an end mark, a raised number is a mark. After a bracket or a document number it is one only when it is the sole candidate on the page, and so is a number of 10 or more after a single letter. After a plain number it is an exponent and stays. A paragraph that begins with a small raised number is a footnote when the page has its mark (FIPS 197, FIPS 203).
11. **Contents lines** are a contents list only on a page where at least half of them end with a page number. SP 800-53 Rev. 4 gives their tag to 125 paragraphs of its body.
12. **Items without a tag of their own.** Paragraphs are list items when their numbers follow each other at one place on the page. FIPS 186-5 has about 300. One tag can also hold a whole list, as 473 bullets of SP 800-82 Rev. 3 and 177 of FIPS 201-3 do: a line that begins with a bullet, or with the number after the last one, begins an item. A dash doesn't, since a line of running text can begin with one. An item whose mark is missing has the depth of the item with its text in the same column (FIPS 140-2 § 4.5).

### Sections from an outline

An outline of five or more entries gives the sections. Find each entry's heading on the page it points to, or on the one before or after it (FIPS 203 § 2.4.3), by the first rule that fits. Compare text with everything but letters and digits removed.

1. One block equals the title.
2. Consecutive blocks joined equal it. Word often tags the number as a list label and the title as the heading: 35 of the 41 entries in SP 800-38D.
3. A block equals the title with a number in front (FIPS 140-2 "Physical Security", printed "4.5 Physical Security").
4. The title is only inside a table cell: not a section (7 entries in FIPS 140-2).
5. A paragraph starts with the title: the section starts there and the paragraph keeps its text (FIPS 140-3 "1. Name of Standard").
6. A heading block within 60 points below the target height. When it has other words than the title, the section starts there and the page keeps its text.
7. A block that has a numbered title behind other words: the section starts there and the block keeps its text (SP 800-171 Rev. 3, Appendix A).

The heading is the matched block's text. When that has fewer letters than the outline title, or spaces inside its words, use the title: FIPS 197 prints "Definitions", and its text layer holds "Defnitions".

A numbered heading that the outline lacks is added when the contents list names it, or when its tag and number put it under the current section. FIPS 201-3 has 22, such as § 4.1.4.1.

| Document | Outline entries | Matched on the right page |
|:---------|--:|--:|
| FIPS 186-5 | 86 | 86 |
| SP 800-207 | 69 | 68; the other is the document title |
| SP 800-38D | 41 | 41 |
| SP 800-61r3 | 15 | 15 |
| SP 800-53r5 | 358 | 356; the others are the document title and a second entry for PS-1 |
| SP 800-34r1 | 79 | 79 |
| SP 800-88r2 | 54 | 54 |

**No outline** (FIPS 180-4, 200, 202): a section starts at each heading-tagged block after the last contents entry, and at each block whose text equals a contents entry with its leader dots and page number removed. FIPS 200 tags only four of its seven headings; the contents supply "4 Security Control Selection", tagged as a paragraph, and two appendices. A caption that the contents list names is no section. Where there is a contents list, a tagged heading that isn't in it counts only with a number, since SP 800-22 tags pieces of its formulas. "A Security" and "B Examples" are numbered A and B when the letters run in order.

### Untagged PDFs (OASIS, SP 800-92, the AI RMF)

Everything comes from where the text stands, its size, and its font.

- **Rows** are the pieces of text at one height, with the smaller ones a little above or below that stand in their gaps, such as exponents. A header or footer is a row that many pages have at one height of their margin, whatever its numbers. The last lines of WebCGM 2.0 run into its footer and are kept apart from it.
- **A block** begins where the gap to the row above is over 1.3 times the text size, and over 1.15 times the usual distance between lines of that size, or where the font changes to or from one whose letters all have one width. Those rows are `code`, with their line breaks and the indentation of the page.
- **A contents list** has leader dots and page numbers that end in one column. A line that ends there with a number is one of the list, too, however few its dots. A list in two columns is read one column after the other, also when their lines stand at different heights (DITA 1.0).
- **A table** needs proof: a bold row of column names over text that keeps to the columns, or a list in two columns with at least three rows. A name of two lines can begin above the others, and a larger bold text below the table is the next heading. In a glossary the second kind gives definitions, and terms set apart by commas are several terms. The names in the boxes of a drawing are no table.
- **A header or footer** is a text that many pages have at one height of a margin, whatever its numbers. Where half of the pages have one, any other text at that height is one, too, such as the title of a short chapter.
- **Sections** come from the outline, or from the contents list when that finds more: the outline of the AI RMF leads to the wrong page for a third of its chapters.
- **OASIS's PDFs** other than SAML's are read this way also when they have tags, since those call numbered headings list items. Numbers in one column of the left margin count the lines and go to `ids`, unless they begin again on every page (EDXL-DE). A row without one is part of a table or a drawing, but for the caption of either, and for a program in a box, which its font shows (the RBAC profile of XACML 2.0). A table is found by the borders of its cells, whose ends can be cut at an angle (WebCGM), and goes on over a page break when its columns stay where they are, also with the rest of one row alone. Names that the next page has again are left out, whether they are bold or not. Two cells that nearly touch come from PDF.js as one piece of text, which is divided where the border goes through a gap by the font's own widths. A table in a cell of another one follows it. A line that leaves room for the first word of the next one ends its paragraph.
- **A scan is not read.** SP 800-16 is one: its pages are pictures, with the letters that a program took them for laid over them, invisible. Many are wrong ("ACQUISmON"), so they aren't NIST's words. A file whose sampled pages mostly have invisible text and no other gives `no_text`.
- A page that is only a picture has no text: nine of the 72 of SP 800-92, with § 4.3 and Appendix C.

### What the reader is told

Every passage from a PDF carries its page and this notice: "Text extracted from the publisher's PDF. Formulas, tables, and special characters can differ from the printed page; check page N." A block that still holds U+FFFD or a private-use character says so. FIPS 186-5 § 2.1 "Bias" is one: the formula's text layer is unreadable in the file.

## NIST

### Catalog

Two requests: `csrc.nist.gov/publications/fips` and `/publications/sp800`. Neither sends `ETag` or `Last-Modified`.

Rows are in `table#publications-results-table`; `data-total-records` states how many. Cells carry ids ending in the row number.

| Field | Source |
|:------|:-------|
| `title`, `url` | `pub-title-link-{n}`: text and `href` |
| `published` | `pub-release-date-{n}`, `M/DD/YYYY` |
| status | `pub-status-{n}`: `Final` or `Draft` |
| stage | the bracketed words in `pub-full-display-sm-{n}` |
| `aliases` | `pub-full-display-sm-{n}` without the stage, with and without "NIST", and `Rev. 5` also as `r5` and `Revision 5` |

Row check: rows parsed equal `data-total-records`, with at least 10 FIPS and 200 SP 800. On 2026-12-23 there were 13 and 232.

**`id` and `series` come from the `href`, not the number column.** Three rows are all numbered `800-73-5` and two `800-38A`.

| Path part | `id` | In `series` |
|:----------|:-----|:--|
| `/pubs/fips/186-5/` | `FIPS186-5` | `FIPS186` |
| `/pubs/sp/800/53/` | `SP800-53` | yes |
| one letter, `/63/b/` | `SP800-63B` | yes |
| `pt1`, `v2` | `SP800-57pt1`, `SP800-160v2` | yes |
| a bare number after those, `/63/b/4/` | `SP800-63B-4` | no |
| `r5`, `ver2` | `SP800-53r5`, `SP800-45ver2` | no |
| `sup` | `SP800-38A-sup` | yes |
| `upd1` | nothing: the entry is the newest update | no |
| `final`, `final-(1)` | nothing | no |
| any other last part, of a FIPS too | `-ipd`, `-fpd`, `-2prd` | no |

**`version`** is the revision number that ends the id: `5` for `SP800-53r5` and `FIPS186-5`, `2` for `SP800-45ver2`, `4` for `SP800-63B-4`. A first edition has none. An update shows in `published`, which is its date, and not in `version`. The version of the text that was read is the catalog's `metadata.version` for OSCAL (`5.2.0`), and otherwise the entry's `version`, or its `published` date when it has none.

**Groups.** A number with parts or volumes and no document of its own is a group of them, each at its series default: `SP800-57` is Parts 1, 2, and 3. So is one whose only document of its own is a draft: `SP800-60` is Volumes 1 and 2 until Rev. 2 is final.

This gives 245 distinct ids in 212 series. `indexable` is true for the 208 finals and false for the 37 drafts.

Two OSCAL publications are not in either list and are fixed entries: `CSF2.0` and `AIRMF1.0`.

### Publication page

The page behind `url` holds what the list lacks. Read it when a caller asks about the document and when the index reaches it. Fields by element id:

| Element | Field |
|:--------|:------|
| `pub-local-download-link` | `textUrl`: the first whose `href` ends in `.pdf`, resolved against the page. FIPS 186-5 lists an errata spreadsheet under the same id |
| `pub-withdrawn-date` | `withdrawnOn` |
| `pub-superseded-by-{n}` | the replacement, as a path. An obsolete draft has a `pub-obsoleted-message` with a plain link instead |
| `pub-supersedes-{n}` | what this one replaced |
| `pub-detail-abstract-all`, `pub-keyword-{n}` | `abstract`, `keywords` |
| `pub-release-date` | the printed date, with its "includes updates as of" note |

The PDF address can't be built from the number: older documents are under `/nistpubs/Legacy/SP/` with other file names. A page with no PDF link is link only (SP 800-38D Rev. 1, second preliminary draft).

### Currency

| Source value | `isCurrent` | `isDraft` | `status` |
|:-------------|:--|:--|:--|
| list `Final` | true | false | `Final` |
| list `Draft` | true | true | the stage words |
| page has `pub-superseded-by` and no withdrawal date | false | as listed | `Final` |
| page has `pub-withdrawn-date` | false | as listed | `Withdrawn` |
| page has another message about its standing | unknown | as listed | the message |

Stages in the lists: Final 208, Initial Public Draft 22, Initial Preliminary Draft 7, Initial Working Draft 4, Final Public Draft 2, 2nd Public Draft 1, 2nd Preliminary Draft 1.

- The lists alone give 245 current documents, 37 of them drafts. They state no supersession. The publication page is the adapter's `detail()`. Until it has been read, `supersededBy` is empty and the result says the page was not read.
- **Superseded without being withdrawn.** FIPS 140-2 is listed as Final. Its page names FIPS 140-3 as its replacement and gives no withdrawal date. So `loadList` reads the page of every final that has a later final in its series, 5 today, before it returns the list.
- `newerInSeries` holds later finals of the same series, for 5 rows (FIPS 140-2, SP 800-126 Rev. 1, 2, and 3, and SP 800-126A), and later drafts. 28 rows have only a later draft.
- `seriesDefault` is the newest final of a series, or its newest draft when it has no final.
- `publisherNote` is `pub-planning-note` on the page, up to the next heading: in 9 of 12 captured pages the note's own `p` ends the paragraph around it, and with it the element that has the id. FIPS 186-5's says that known errors will be corrected in a later update.

**Withdrawn documents** are in neither list. Build the page address from the printed number with the table above, ending in `/final`. That address exists for 428 of 434 distinct printed numbers of final documents. On a 404, try `/upd1/final`, then `/upd2/final`; after that the reference is `not_found`.

**Follow the chain of updates.** `/final` is the first printing, and each update withdraws the one before it under the same name. `/pubs/sp/800/53/r4/final` says "Withdrawn on May 07, 2013. Superseded by SP 800-53 Rev. 4". Follow `pub-superseded-by` while the target has the same id: that last update is the document the citation means, so SP 800-53 Rev. 4 was withdrawn on September 23, 2021. Keep following for `supersededBy`: Rev. 5, whose own first printing leads to `/r5/upd1/final`. It holds the end of the chain, since the catalog has none of the withdrawn publications between.

### Text sources

| Document | `textUrl` |
|:---------|:----------|
| SP 800-53 r4 and r5, 800-171 r3, 800-172 r3, 800-218, CSF 2.0, AI RMF 1.0 | OSCAL catalog |
| SP 800-63-4, 63A-4, 63B-4, 63C-4 | `pages.nist.gov/800-63-4/sp800-63.html`, `sp800-63a.html`, `sp800-63b.html`, `sp800-63c.html` |
| everything else | the PDF |

A 404 on a PDF or catalog makes the document link only. Where the controls come from a catalog, a PDF that can't be read leaves the controls alone, and the result says why. PDFs send `ETag` and `Last-Modified`; use both. A section's link is the PDF with `#page={n}`. A control's is the publication page, since the catalog is a data file and no page has an address for each control.

### PDF documents

Read them as in [PDF text](#pdf-text). Further rules:

- **Number:** leading digits and dots, `Appendix X`, or `X.1`. A space can be missing ("1.1Security Level 1") or extra ("4. 11 Mitigation of Other Attacks", § 4.11 of FIPS 140-2). With a number, `level` is its depth; without one, the outline's.
- **Front matter:** text before the first section is one section with id and role `front`. A section that starts before the last contents entry also has role `front`. A FIPS opens with an announcement numbered 1 to 14, so FIPS 140-3 has two sections 1. The body keeps the number as its id and the announcement takes the `~2` form.
- **Informative:** "(Informative)" in the heading, or alone in the first paragraph (FIPS 186-5 Appendix C). Subsections inherit it.
- **Definitions:** a table with text in two columns, whatever others are empty from top to bottom, under a heading with glossary, definitions, terms, acronyms, abbreviations, or symbols becomes one `definition` per row. A row with an empty first cell continues the row above. FIPS 197 has a row for every printed line, so a word can go on in the next row. Lists set as alternating paragraphs (SP 800-61r3 Appendix A) stay paragraphs; the glossary export covers them.

**Keywords.** FIPS and the cryptographic SPs use lowercase "shall". FIPS 186-5 § 2.1 defines "Shall" and "Should" and gives them no case, so its `caseRule` is `any`, and in lowercase only the words it defines count: its "may" and "required" are prose. FIPS 201-3 says that only its capitals count, and SP 800-52 Rev. 2 that "need", "can" and "may" aren't normative, which ends the quote. Documents that define no keyword, such as SP 800-207 and SP 800-38D, have no `convention`, and every lowercase keyword in them counts.

### OSCAL catalogs

`raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov/…/json/…_catalog.json`, one request per document, with `ETag`. The JSON body is up to 10.4 MB; parsing it and building sections takes about 50 ms of CPU.

| Part of the file | Becomes |
|:-----------------|:--------|
| `groups[]` | level 1 section: `ac`, "Access Control" |
| `controls[]`, nested | a section each: `ac-2`, `ac-2.3` |
| `props[]` `label` with no `class` | `number`: `AC-2(3)` |
| part `statement` and its `item` parts | blocks: `list_item` with its label ("a.", "(1)"), else `paragraph`. The part id (`ac-2_smt.a`) goes in `ids`. It is no fragment of the publication page, so it is not the `anchor` |
| part `guidance`, `example`, an effect on an adversary (800-172), an action the playbook suggests (AI RMF) | `paragraph`, `informative: true`, split at blank lines |
| part `overview` | the text of an AI RMF subcategory, which is its statement. Elsewhere an introduction |
| links `related` and `reference` | the lines the publication prints below a control, `informative: true`: "Related Controls: AC-3, AC-5." and "References: [SP 800-162]." in SP 800-53 r5, "References: FIPS Publication 199; NIST Special Publication 800-47." in r4, "Source Control: AC-03" and "Supporting Publications: SP 800-162" in 800-171 and 800-172, "References: BSAFSS: PD.1-3; ISO30111: 7.1.7" in 800-218. The AI RMF's are the reading list of its playbook, and are left out |
| links `related` of a part `guidance` | in 800-53 r4 alone, a line at the end of the guidance: "Related controls: AU-2, AU-12." |
| `props[]` `marking` of class `protection_strategy` | in 800-172, a line below the requirement: "Protection Strategy: PRA, DLO" |
| parts whose name starts with `assessment` or `objective`, and `objects` | sections of SP 800-53A, not of SP 800-53 |

- **Ids in 171 and 172** drop the prefix: `SP_800_171_03.01.13` is `03.01.13`.
- **Parameters.** `{{ insert: param, ac-02.03_odp.01 }}` renders as the publication prints it: `[Assignment: organization-defined time period]`. A choice renders as `[Selection (one or more): organization-level; system-level]`, and a choice can hold parameters. Add "organization-defined" only when the label lacks it. A parameter's `usage` goes before its `label`. 1,783 of the 1,920 rendered statement items of Rev. 5 occur word for word in the PDF, 114 differ only in a parameter's label, and 21 are of controls newer than the PDF.
- **Links in prose.** `[AC-16a](#ac-16_smt.a)` is written `AC-16a`, and a link to the list of references in brackets, `[SP 800-63-3]`, as in the PDF. 171 blocks of Rev. 5 have one.
- **Withdrawn controls.** `status` is `withdrawn` in some catalogs and `Withdrawn` in Rev. 4. The replacement is a link whose `rel` is `incorporated-into` or `moved-to` in 800-53, and `incorporated_into`, `moved_to`, or `addressed_by` elsewhere. The target can be a control, a statement item (`#ac-2_smt.k` is AC-2 k), or a bare id (`03.13.08`). It goes in `replacedBy`. In 800-172 a bare number under `external_reference` is a requirement of 800-171. Some name none: CP-10(3) and SC-19 in Rev. 5.
- **Baselines.** `…_LOW-`, `_MODERATE-`, `_HIGH-`, and, for Rev. 5, `_PRIVACY-baseline_profile.json` list control ids under `imports[].include-controls[].with-ids`. Put them in `profiles`. Read the version from `metadata.version`: the title of the HIGH profile says 5.1.1 and its version is 5.2.0.
- **Requirements:** each `statement` part and each of its items with text of its own is one. Its block has `requirements: [{ id, text }]` with the part id and the block's whole text. An id that is in both `requirements` and `ids` is what gives a statement the basis `control`: part ids differ by catalog (`ac-1_smt.a`, `SR-03.01.01.a`, `GV.OC-01_statement`), so their form can't.
- Chapters and appendices outside the catalog come from the PDF, read only when a caller names one or the index reaches the document.

| Catalog | Sections | Controls | Withdrawn (with a target) | Blocks | Informative blocks |
|:--------|--:|--:|--:|--:|--:|
| 800-53 r5 (5.2.0) | 1,216 | 1,196 | 182 (180) | 3,914 | 1,991 |
| 800-53 r4 | 940 | 922 | 96 (94) | 2,877 | 1,291 |
| 800-171 r3 | 147 | 130 | 33 (27) | 545 | 264 |
| 800-172 r3 | 132 | 115 | 12 (12) | 1,299 | 1,158 |
| CSF 2.0 (subcategories) | 225 | 185 | 91 (87) | 576 | 363 |
| 800-218 (tasks) | 65 | 42 | 0 | 305 | 240 |
| AI RMF 1.0 (subcategories) | 95 | 72 | 0 | 1,039 | 944 |

Baselines: Rev. 5 low 149, moderate 287, high 370, privacy 96; Rev. 4 low 124, moderate 261, high 343. Every id is in its catalog and none is withdrawn. All 922 Rev. 4 ids exist in Rev. 5.

### SP 800-63-4 pages

One request per volume. `Last-Modified` only.

- **Numbers are not in the page.** Each heading has `data-section="3"`, the chapter; the printed number comes from counting. An `h1` is the chapter, and each `h2` to `h4` counts within its parent. 146 of the 147 cross-references whose link text gives a number agree with the count. The other is `#export`, printed as "Sec. 3.2.12" and counted as 3.2.13. In the other volumes 38 of 39, 148 of 155, and 236 of 247 agree, and the rest are old numbers in NIST's own text, such as "Sec. 13.15.1".
- `id` is the number, `anchor` the heading's own id. Two headings of SP 800-63B-4 and four of SP 800-63C-4 have the id of an earlier one, so they have no `anchor` and link to the chapter around them. `Abstract`, `Keywords`, `Preface`, and `References` have no `data-section` and take slugs.
- `blockquote` and `div.footnotes` are `note`, `informative: true`.
- "Document Structure" (§ 1.2) says which chapters are normative: "Section 1 introduces the document. This section is informative." Set `informative` from those sentences.
- **Keywords** count in capitals only (§ 1.1 Notations). NEED NOT is one of them. CAN and CANNOT, which it defines too, state what is possible and not what is asked for, so they aren't counted.
- A footnote follows the block that holds its mark, as in the PDFs, and the mark leaves the text: "240 meters.³" would read "240 meters.3".
- SP 800-63A-4 has two appendices B. The second gets the id `B~2`, and what "Document Structure" says of Appendix B is about that one.
- Left out: site menu, single-page switch, heading link icons, footnote marks and return links, and `\clearpage`, a command for the PDF in a `div` with `latex-literal`.

### Glossary

`csrc.nist.gov/csrc/media/glossary/glossary-export.zip`, 0.8 MB, with `ETag`. Read the single member ending in `.json`, up to 32 MB unpacked. It starts with a byte order mark, which `JSON.parse` rejects.

9,149 terms: 3,898 with definitions, 6,456 with an expansion in `abbrSyn`. 7,779 definitions with 11,002 sources; 1,177 terms have more than one distinct text.

| Field | Source |
|:------|:-------|
| `term` | a source's `underTerm`, without "under", or else `term`, tags removed (`<em>X\|Y</em>`) |
| `text` | `definitions[].text`, HTML converted by the text rules. 86 have markup |
| `definedFor` | the term the source prints, in the row under the heading |
| document | `sources[].text`, one definition row per source |

- **The export files terms that mean the same under one heading.** What publications define as "Authentication" is under "authenticate", "Password" is under "memorized secret", and neither is a heading. So a definition stands under the term its source prints, and a second time under the heading when that is another term: 12,577 rows, 3,294 of them under a heading of another name. By the heading alone, 2,083 definitions could not be found by their own name.
- Two definitions have no source. Theirs is `NIST CSRC Glossary`.

- Source names come in two styles: `NIST SP 800-160 Vol. 1 Rev. 1` and `NIST SP 800-160v1r1`, plus `Rev.1` with no space. Resolve both to the catalog id. The adapter can't know which ids the catalog has, so it gives the id and the printed name, and the store keeps whichever leads somewhere.
- `note` can be ` [Superseded]` (1,732), ` [<p>Superseded</p>]` (369), or ` [Withdrawn]` (174). It fills `sourceStatus`, and the row is not current, whatever the catalog says.
- About a third of the sources are neither FIPS nor SP 800 (NISTIR, CNSSI) and have no catalog entry. Keep the definition, with the printed name in `source` and the source's own link as `url`.

## OASIS

### Catalog

One request: `www.oasis-open.org/standards/`, 1.7 MB. `Last-Modified` is the time of the request, so it can't be used to skip a read.

Each entry is a `<details>`.

| Field | Source |
|:------|:-------|
| title | `data-title` |
| `published` | `time.standard__date`, "Approved: 07 Mar 2019" |
| type | class `standard_type-…` |
| `group` | class `project_committee-…`; absent on 43 |
| `abstract` | `.standard__description` |
| files | links in `.standard__grid--links` and `.standard__grid--cite-as` |

Row check: at least 400 `<details>` and at least 180 of type `oasis-standard`. On 2026-12-23 there were 451 and 203.

**An entry is an approval, not a document.** MQTT 5.0 has three, one per stage; OData 4.01 is one entry with two parts. Build catalog entries from the files:

1. Take links to `.html`, `.htm`, and `.pdf` on `docs.oasis-open.org` and `docs.oasis-open-projects.org`. Read `http:` and `//` addresses as `https:`. Below the stage folder, skip folders named for schemas, examples, documentation, or models. Above it such a name is part of the title: `/tag/model/v1.0/os/` is the Test Assertions Model. Skip a copy with changes marked (`-diff`) and the page at a namespace's address (`-namespace`).
2. Remove the stage from the file name: `mqtt-v5.0-os` gives `mqtt-v5.0`. Stages are `os`, `cosNN`, `csNN`, `csprdNN`, `csdNN`, `psNN`, `psdNN`; `cs1` and `cs-01` are `cs01`. A name can begin with its stage (`cs-UBL-2.0-idd01`). The folder names it when the file doesn't. Remove `-en` and `-index` from the end too: with them one document stood under two ids.
3. A name with `-errata01-` that ends in `-complete` is the standard with its errata merged: remove both. `…-errata01-os` without `complete` is the errata list, a document of its own.
4. `id` is the result in capitals without the `v`: `MQTT-5.0`, `ODATA-4.01-PART1-PROTOCOL`. A file whose name lacks its specification or its version takes them from the folders: `/oslc-op/core/v3.0/os/discovery` is `OSLC-CORE-3.0-DISCOVERY`, and `/dita/v1.1/OS/archspec/archspec` is `DITA-1.1-ARCHSPEC`. A leading `oasis-` is dropped, the three spellings of WS-Security's parts are one, and a table in `oasis-files.ts` joins about 30 files that were renamed between two stages. The version is the last dotted number in the id, or the one at the end of the title when the id has none, and `series` is the id without it and without a `-SPEC` right after it: `XACML-3.0-RBAC-1.0` is version 1.0 of `XACML-3.0-RBAC`, and `DOCBOOK-4.5-SPEC` is in one series with `DOCBOOK-5.2`.
5. Files with the same id are versions of one entry. HTML is preferred to PDF.

A row can cite several documents, each with a name in brackets, a title, and an address. Any of the three can be missing, and the mark-up of the first two too, so whatever follows an address begins the next citation. A title loses OASIS's own number and a comma or colon at its end: "Web Services Security v1.0 (WS-Security 2004) [OASIS 200401]".

`readOasisFile()` in `domain/reference/oasis-files.ts` is the one place that reads a file name, for the list and for an address a caller pastes.

**Text comes from HTML, and from the PDF where there is none.** Both are read from `docs.oasis-open.org` and `docs.oasis-open-projects.org`. 38 documents have only a PDF there, besides SAML 2.0's eight. DITA 1.0 and WebCGM 2.0 and 2.1, whose HTML is a set of pages behind an index, are among them: `textUrl` is the PDF, and `url` stays the index page. Two of the 38 can't be read: Akoma Ntoso 2.0 Part 2 is 47.7 MB (`too_large`), and the fonts of the SAML Token Profile 1.0 don't say which letters they show (`no_text`: fewer than half of its characters are letters).

Of the 203 OASIS Standards, 176 have text. Most of the other 27 are ZIP files or stand on `www.oasis-open.org`. CAP 1.1 and OpenDocument 1.0 have text for the list of their corrections alone.

`seriesDefault` is the highest version that is an OASIS Standard, or the highest of any type when none is.

451 approvals give 501 documents, SAML's eight among them. `textUrl` is set on 500 of the entries: 454 with HTML and 46 with a PDF. `indexable` is true for 310, the OASIS Standard documents among them. AMQP 1.0's complete edition is not, since it repeats the parts, which are. 32 approvals link no file of a kind that is read. Each is an entry with a link only, whose id comes from its title (`RELAX-NG-SPECIFICATION`) and which has no `series`, so a bare "XACML" or "DocBook" can't lead to one while another document has the name. Two approvals, of CAP 1.1 and OpenDocument 1.0, link the text of their corrections alone: the standard has an entry with a link beside that of the list. That makes 535 entries. A name that a standard shares with the list of its corrections means the standard.

`aliases` are the title, the name in brackets in "Cite as" (`mqtt-v5.0`, on about 300 entries), and the file name.

### Currency

| Class | `status` | Entries | `isDraft` |
|:------|:---------|--:|:--|
| `standard_type-oasis-standard` | OASIS Standard | 203 | false |
| `standard_type-oasis-committee-project-specification` | the stage named in "Cite as", "Committee Specification 02" | 243 | false |
| `standard_type-tech-memo` | Technical Memorandum | 4 | false |
| none | the stage named in "Cite as", "Committee Specification 01" | 1 | false |

- The current version of an entry is the highest errata with the text merged in, then the OASIS Standard, then the highest stage number.
- `isDraft` is true only for a file at a draft stage: `csd`, `csprd`, `psd`, `cnd`, `wd`. A committee specification is finished work that is not an OASIS Standard, and `status` says so.
- `isCurrent` is always true: OASIS publishes no supersession and no withdrawal. `meaning` in the `statuses` topic says so.
- `newerInSeries` lists higher versions in the same series. 88 documents have one: MQTT 3.1.1 has MQTT 5.0.
- An errata list goes in `updatedBy` when no merged text exists. That of WS-Reliability 1.1 was never approved: its status is "Committee Draft 1.0", and it is the one entry that is a draft.
- `statusText` is the status with the date that the title page prints beside or below it: "OASIS Standard, 12 October 2006".
- The words "OASIS Standard:" above the file links are on every entry, committee specifications included. Read the type from the class, and the stage from the file name, then "Cite as", then the folder. The citation for "Subject-based Profiles for SAML V1.1 Assertions" says 02, where its title page and file name say 01. Four citations name a committee specification without its number, eContracts 1.0 among them, whose title page has none either: `status` is then "Committee Specification", and eContracts takes its version name from the folder.
- "Latest version" can point at another version: TAXII 2.1 gives the address of TAXII 2.0. Never take the version from it.

### Fetch

- Current text: the dated address of the current version. Named version: the file of that stage. A document is one page, except DITA's. A page with more contents than text and no numbered section leads to other pages, and gives `no_text`. So does a sheet from Excel: EML 5.0's data dictionary has 240,000 cells and no heading.
- **DITA** 1.1 to 1.3 is a page for each topic, up to 982, behind one with the contents. A caller gets the topics asked for with those below them, or the page with the contents, and `partial` is set. The background fill reads the whole, in up to nine minutes. DITA 1.1 prints the numbers of its topics in the contents only. DITA 1.3 puts red marks, `►` and `◄`, around what its errata changed, inside of sentences and headings. They are left out, as the contents leave them out, so that a changed sentence can be found and compared.
- `https://docs.oasis-open.org/{committee}/{spec}/{version}/` lists the stage folders and gives versions the standards list omits. The stages before corrections were merged are one folder up: `/v3.1.1/os/` beside `/v3.1.1/errata01/os/`. The listing of a stage's folder says what its file is called, since names changed between stages: `ws-trust-1.4-spec-os.html` became `ws-trust-1.4-errata01-os-complete.html`. A stage without a page isn't a version.
- A page whose text lacks more than a quarter of the numbered sections that its own contents name fails, since its headings were not recognised. TOSCA 2.0 and WSRP 2.0 misprint one number each, and CAP 1.2 has 8 of 47 as rows of its data dictionary. A line that links to another file doesn't count: the contents of OpenDocument 1.2 go on with those of its three parts, each a document of its own.
- `ETag` is absent on HTML files; use `Last-Modified`.
- 404 means that stage was never published there, and the entry is link only until the list is read again.
- Links use the dated address and the page's own anchor.

### HTML exports

Four families, told apart by the page's markup. A word processor's export (Word, also through HTML Tidy, OpenOffice, LibreOffice: MQTT, STIX, SARIF, XACML, KMIP, PKCS #11, OpenDocument, ebMS) is rewritten first. Generated pages (CSAF by pandoc, AMQP from XML, CMIS by TeX4ht) and the rewritten ones share a profile. OSLC's are ReSpec, with section numbers as ids, and UBL's, XLIFF 2's, and DocBook's are DocBook XSL. In a rewritten page a letter in a symbol font becomes the symbol it shows, a table of one cell is the frame around its text, and a heading without its number takes it from the contents, as in OpenOffice's.

| Markup | Meaning |
|:-------|:--------|
| `h1`…`h6` | heading |
| `p.AppendixHeading1`, `2`, `3` | heading of that level. Word exports often set appendix headings as paragraphs: 12 at level 1 in SARIF |
| a paragraph that a line of the contents links to, with the same number and words | heading. BIAS 1.0 sets 83 of its 168 numbered headings as bold text without a class |
| a heading starting "Figure 2.1" or "Table 2.1" | `paragraph`. MQTT 3.1.1 sets 56 captions as `h5` |
| `p.MsoToc1`…`5`, `p.MsoTableofFigures` | `contents` section, role `toc` |
| a paragraph before section 1 that ends in a page number and otherwise equals a heading | the same. STIX has 311 |
| `p.Code`, `Codesmall`, `SourceCode`, `WW-PlainText`, `Example`, `Examplesmall`, `pre` | `code`. Consecutive ones are one block, a line each |
| a paragraph whose letters are all in Consolas or Courier | `code`, the same way, whatever the font of the spaces around them. STIX has no code class |
| `li`, `p.MsoListParagraph…`, `p.MsoListBullet`, `p.List1` | `list_item` |
| a short marker followed by a `font:7.0pt "Times New Roman"` spacer | `list_item`. Bullet glyphs are removed, numbers and letters kept |
| `p.Note`, and `blockquote` outside DocBook, where UBL has rules in it | `note`, `informative: true` |
| `p.Definitionterm` with `p.Definition`, `dt` with `dd` | `definition` |
| under a terminology heading: bold text that opens a paragraph or a list item, and a table of two columns | `definition` for each term. The mark between the term and its text is left out, and so is the header "Term", "Definition" |
| `a.toc` holding "←" | left out |
| AMQP's `table.pre` and `table.signature` | `code`: the layout of the lines carries the meaning |
| text in `display:none` | left out: the page numbers Word hides in the contents |

Word marks lists, code, notes, and appendix headings only by class, font, and margin. `rewriteWordHtml()` first turns a Word export into the HTML its look stands for, and the shared reader reads that.

- **Number and parent.** The number is in the heading text, AMQP included ("2.1.1 Conceptual Model"). The parent is the section with the number one level shorter, not the enclosing heading level. In a DocBook page a heading without a number has the level of its element, so "References" after the last appendix isn't in it, and the sections of an appendix that count from 1 again are.
- **`anchor`** is the first anchor in the heading. Anchors change between editions, so `id` is always the printed number. 17 XACML headings have none; their link is the parent's.
- **`informative`:** "(non-normative)" or "(Informative)" in the heading or at the start of the text, a heading that begins "Non-normative", or a first sentence that says so. Subsections inherit it. So are XLIFF's notes and warnings, by its own Section 1.
- **`role`:** sections before number 1 are `front`; Notices are `boilerplate`; references, acknowledgements, and revision history by heading, with their subsections. In DITA only the first chapter and the appendices have such headings: "4.01 reference" and "9.07 copyright" are about elements.
- **Keywords:** `convention` is the paragraph starting "The key words". Capitals only, except in DocBook 4.5, where "these words are not capitalized in this document".
- **Left out:** bullet glyphs and AMQP's back links. Nothing else: the characters kept equal the characters visible on all nine pages.

### MQTT

- A requirement is highlighted (`background:yellow`) and followed by its id in brackets: `[MQTT-3.1.0-2]`. The highlighted text is the statement when it contains a keyword. Otherwise the statement is the sentence holding the id. MQTT-3.1.3-5 has a highlight broken into pieces. An id after "the requirements of" is cited there, and numbers nothing (MQTT 3.1.1 § 7.1.1).
- 30 paragraphs of MQTT 5.0 hold two or three ids, and one paragraph of MQTT 3.1.1 holds four.
- **Appendix B repeats the requirements, and not always in the same words.** Of 240 highlighted statements in the body, 187 match their appendix sentence. For MQTT-3.1.2-9 the body requires the "Will Payload" field and the appendix the "Will Message" field. The appendix heading says "(non-normative)". It has role `back-index` and sets no `requirementId`. MQTT-3.2.2-8 exists only there; a lookup of it answers from the appendix and says so. The body prints MQTT-4.2.0-1 as `[MQTT-4.2-1]`, and each id leads to where it is printed.
- MQTT 3.1.1 has 141 ids. Three are misprinted (`[MQTT-3.1.2.7]`, `[MQTT-3.3.1.-1]`, `[MQTT-3-8.3-4]`) and are stored in the usual form. Four stand alone after a list, and each numbers every item of it. MQTT-3.1.3-5 spans two paragraphs in both versions, and both carry it.
- "**Non-normative comment**" and "**Non-normative example**" are indented bold paragraphs. That paragraph and the indented ones after it are `note`, `informative: true`, up to a heading or a paragraph with no left margin.

### SAML 2.0

The list entry links a ZIP and the errata, not the documents. They are fixed entries, each at `https://docs.oasis-open.org/security/saml/v2.0/saml-{part}-2.0-os.pdf`: `core`, `bindings`, `profiles`, `metadata`, `authn-context`, `conformance`, `sec-consider`, `glossary`. `id` is `SAML-CORE-2.0` and so on, `status` and `published` are those of the "SAML v2.0" approval, and `updatedBy` names the approved errata. The group `SAML-2.0` holds all eight.

The PDFs have no tags and no outline. Checked on all eight:

1. Group text items into lines by baseline, then sort each line by position.
2. Drop the footer: lines under 9 points in the bottom 60 points of the page.
3. Lines are numbered in the left margin through the whole document, 1 to 3595 in Core. Remove a leading number of up to four digits that is under 9 points and continues the count, and keep it in the block's `ids`: `line-401`. It is no fragment, so it is not the `anchor`; the link is `#page={n}`. The errata cite these numbers.
4. A heading is a bold line of 12 points or more that starts with a number or "Appendix A". A bold line of that size right after it continues the title.
5. A new block starts where the gap to the line above is over 1.3 times the text size, or where the font changes to or from Courier. Courier lines are `code`, indented by their position.
6. Lines ending in leader dots and a number are contents.

The characters kept equal the page text minus footers and line numbers. Every section that a contents list names is found, in its order. Three lists leave out the two appendices.

Paragraphs that begin "Note:" are `note`, `informative: true`: § 1 of each part says that such notes are commentary. The whole of Security and Privacy Considerations is informative, by its own abstract.

**Approved errata** (`sstc-saml-approved-errata-2.0.html`): 85 items, one section each, "E1: Relay State for HTTP Redirect". The text names the document and place, "Change [SAMLBind] Section 3.4.3 at lines 551-553". `p.Erratatext-original` holds the old wording and `p.Erratatext-new` the new. The new reference of E74 has the class of the old one, so a wording below "New at …" is the new one whatever its class. What a new wording strikes through (`s`) is left out of it. Each item is an `Erratum` of the document named in the brackets, status `verified`, and eleven items change several documents: 102 records, with ids such as `SAMLCore-E12`. `notes` has the item's title. Nine have neither wording, since the page only describes the change. They are the list `oasis-errata`, so that a failure of this page leaves the list of documents alone.

## CommonMark

### Catalog and currency

`spec.commonmark.org/`: links named by version with a date, "0.31.2 (2024-01-28)", newest first, back to 0.5. Row check: at least 20; there are 27. `id` is `COMMONMARK-0.31.2`, `series` `COMMONMARK`. The first is current and is the `seriesDefault`. Its status is what the list prints beside it, "Latest version". The rest are listed under "All versions": their status is "Version", with `editionInForce` set to the newest, which is also in `newerInSeries`. `supersededBy` is empty. Only the newest is `indexable`. There are no drafts and no withdrawals.

### Fetch

`/{version}/` for the text, `/{version}/spec.json` for the examples, `/changelog.txt` for the stated changes, which go back to 0.13. All send `ETag` and `Last-Modified`. A 404 means there is no such version. Versions up to 0.12 have no `spec.json`, though the list links one for 0.11 and 0.12. It isn't asked for there. For a later version a 404 is a failure.

### Parse

- `h1` to `h4` are sections, with the number in the text and the anchor on the heading. The page title is not a section.
- `div.example#example-42` holds one numbered example: a `paragraph` "Example 42" with that anchor, then two `code` blocks, Markdown and HTML. Example 207 has no HTML.
- **`→` stands for a tab** in the page's examples. `spec.json` has the real characters; 13 of its 652 examples use one. An example's code comes from `spec.json`, with `→` for each tab as on the page: spaces at the end of a line mean something in Markdown, and the page drops a blank line at the end of examples 113 and 117. No example has a `→` of its own, so a tab in its place gives the exact input.
- `a.definition` marks a defined term: 88.
- Left out: the "Try It" link on each example, and the contents, which have no heading and are links to the sections.

**Keywords:** none, so there is no `convention`. Requirements are stated as definitions, and the examples are the testable part.

## Counts to check against

A keyword block is a block outside notes and code, in a normative body section, with at least one keyword that the document counts.

| Document | Sections | Blocks | Paragraph | List item | Definition | Note | Code | Table | Keyword blocks |
|:---------|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| FIPS 186-5 | 88 | 1,311 | 632 | 567 | 91 | 17 | 0 | 4 | 123 |
| SP 800-207 | 70 | 378 | 227 | 138 | 0 | 9 | 0 | 4 | 132 |
| SP 800-38D | 43 | 491 | 333 | 112 | 42 | 2 | 0 | 2 | 72 |
| SP 800-61r3 | 17 | 258 | 191 | 64 | 0 | 0 | 0 | 3 | 26 |
| SP 800-63B-4 | 146 | 958 | 472 | 291 | 171 | 19 | 0 | 5 | 253 |
| MQTT 5.0 | 297 | 1,782 | 939 | 586 | 15 | 179 | 4 | 59 | 255 |
| MQTT 3.1.1 | 169 | 1,033 | 533 | 369 | 9 | 61 | 3 | 58 | 144 |
| STIX 2.1 | 314 | 2,150 | 1,319 | 497 | 25 | 0 | 159 | 150 | 290 |
| SARIF 2.1.0 | 550 | 2,975 | 1,224 | 965 | 91 | 509 | 182 | 4 | 777 |
| CSAF 2.0 | 316 | 2,380 | 808 | 966 | 73 | 197 | 333 | 3 | 268 |
| OData 4.01 Part 1 | 216 | 1,605 | 970 | 504 | 0 | 0 | 127 | 4 | 550 |
| XACML 3.0 | 240 | 2,173 | 1,373 | 557 | 43 | 13 | 170 | 17 | 367 |
| AMQP 1.0 Transport | 70 | 435 | 278 | 8 | 43 | 0 | 86 | 20 | 102 |
| SAML errata | 93 | 738 | 593 | 133 | 0 | 2 | 10 | 0 | 148 |
| SAML Core 2.0 | 162 | 1,296 | 818 | 357 | 0 | 10 | 110 | 1 | 257 |
| CommonMark 0.31.2 | 46 | 2,782 | 1,310 | 113 | 0 | 0 | 1,359 | 0 | 0 |

In the NIST PDFs that is any lowercase keyword, "may" and a "required" that says something of a noun included, but only "shall" and "should" in FIPS 186-5. Contents lines are list items.

## Decisions

- **PDF structure comes from the file's tags.** Every NIST PDF checked has them, and they separate page furniture from text without guessing at positions.
- **`unpdf` directly, not the framework's wrapper.** The wrapper returns text only and would add `pdf-lib`.
- **Controls from OSCAL, printed the way the publication prints them.** The placeholders read as in the PDF, so a quotation matches it.
- **SP 800-53A gets the assessment parts.** They ship in the same file and are another publication; under SP 800-53 they would repeat every statement.
- **OASIS documents are built from file names.** The list has one entry per approval, and titles vary between stages of the same document.
- **MQTT requirements come from the body.** The appendix that lists them is marked non-normative and its wording differs in places.

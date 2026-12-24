# Fixtures

Excerpts of publishers' pages, cut in whole lines and kept byte for byte, with their charsets and line endings. The addresses of authors are left out. `tests/helpers/fixtures.ts` reads them.

## `ietf/`: pages of the RFC Editor for RFC 1 to 8649, and a text file

From `https://www.rfc-editor.org/rfc/rfc{n}.html`, and `https://www.ietf.org/archive/id/draft-ietf-tls-rfc4346-bis-00.txt`. Licence: [IETF Trust Legal Provisions](https://trustee.ietf.org/license-info).

| File | Excerpt | What it shows |
|:--|:--|:--|
| `rfc197.html` | Pages 1 and 2 | A line of text that the RFC Editor printed in grey |
| `rfc619.html` | Page 6 | Rows of a table marked as headings |
| `rfc640.html` | The first 29 lines | An empty first page; "NWG/RFC# 640" and no other number of its own |
| `rfc733.html` | The contents, and lines of 13 more pages | Numbers that start again in each part; running names marked as headings |
| `rfc739.html` | Lines of every page but the last | Centred headings, and the running name of the open section |
| `rfc768.html` | The whole document | "28 Aug 1980" marked as a heading; underlined headings |
| `rfc791.html` | The contents, and lines of ten more pages | Headers on either side of the page |
| `rfc821.html` | Lines of pages 42 to 46 | The title of an appendix below its letter |
| `rfc854.html` | Lines of pages 1, 4, 5, and 15 | Titles at the margin of a document without numbers |
| `rfc878.html` | The contents, and lines of six more pages | Figures listed with the numbers of sections; double-spaced text |
| `rfc905.html` | Lines of the contents and of pages 24, 25, and 90 | Entries of three lines; two pages that begin alike; an even right edge |
| `rfc987.html` | Lines of pages 1, 2, 3, and 9 | "Chapter 1 -- Overview" |
| `rfc1035.html` | § 3.4.2, from page 21 | "25 (SMTP)." marked as a heading |
| `rfc1058.html` | Pages 1 and 2 | A heading that the contents leave out; a list item over a page break |
| `rfc1122.html` | Headings and lines around them, to § 4.2.2.10 | Headings that go on in an unmarked line |
| `rfc1149.html` | Without the author's address | A whole short document |
| `rfc1305.html` | Lines of the contents and the headings they name | Page numbers after one space; headings without their numbers |
| `rfc1812.html` | § 1.1.2 | Terms behind bullets |
| `rfc2046.html` | Lines of the contents and of §§ 1, 8, and 9 | One number for two sections |
| `rfc2119.html` | Without the author's address | Headings with their text on the same line |
| `rfc2326.html` | Lines of the contents and of §§ 10 and C.1 | Contents with a bullet before each entry |
| `rfc2328.html` | § A.3.2, from pages 193 and 194 | A figure over a page break |
| `rfc2348.html` | The first 22 lines | "Request for Commments: 2348" |
| `rfc5246.html` | § C, from page 83 | A table whose rows are wider than 65 columns |
| `rfc6749.html` | §§ 10.15 and 10.16 | A heading in two marked lines |
| `rfc7541.html` | Lines of §§ A and B | A table over a page break |
| `rfc7994.html` | The contents and §§ 1, 4.2, and 4.3 | A section named "Table of Contents" |
| `rfc8446.html` | § 4.4.2.1, from page 66 | A paragraph that begins with a citation |
| `draft-2005.txt` | Lines of five pages of `draft-ietf-tls-rfc4346-bis-00` | A text file; numbers printed twice; the legal text of its time |

## `ietf/`: pages made by xml2rfc

From `https://www.rfc-editor.org/rfc/rfc{n}.html`, and `https://www.ietf.org/archive/id/draft-ietf-httpapi-idempotency-key-header-07.html`. Licence: [IETF Trust Legal Provisions](https://trustee.ietf.org/license-info). Whole elements are cut out, and the style sheets are left out.

| File | Excerpt | What it shows |
|:--|:--|:--|
| `rfc8650.html` | The title page, § 10, and the acknowledgments | The first RFC of its kind; an id that only says where a section stands |
| `rfc9110.html` | The title page and parts of §§ 1.4, 2.2, 5.6.2, 9.3.4, 15.5.5, 15.6.4, 19, and A to E | A table, tagged keywords, grammar, a list with letters, a note, references, an index |
| `rfc9293.html` | The title page and parts of §§ 3.4 and 3.9.2.3 | A list with printed numbers; a quotation; raised numbers |
| `rfc9846.html` | The title page and parts of §§ 5.2 and 5.5 | Raised numbers with a point and a sign |
| `rfc10107.html` | Without the author's address | A number of five digits; a whole short document |
| `draft-ietf-httpapi-idempotency-key-header-07.html` | The title page and parts of §§ 2.6, 2.7, and A to C | A note of the working group; code with its language; an empty section |

## `ietf/`: lists, records of the Datatracker, and what the archive of drafts holds

Whole records are cut out. E-mail addresses are emptied (`"email":""`, `Jane Doe <>`), and a test that needs one puts `somebody@example.org` there. Licence: [IETF Trust Legal Provisions](https://trustee.ietf.org/license-info).

| File | From | Excerpt | What it shows |
|:--|:--|:--|:--|
| `rfc-index.json` | `https://www.rfc-editor.org/api/v1/rfc-index.json` | 17 of 9,886 RFCs, each on a line of its own | Every status; a scan without HTML; several successors; an RFC that updates twice; days that are not known; an empty keyword; BCP 14, STD 6, STD 97, and FYI 36 |
| `rfc-index.xml` | `https://www.rfc-editor.org/rfc-index.xml` | The same RFCs, five sets, and five numbers that were never issued | The other form of the index; a set without an RFC; the title of an editor |
| `errata.json` | `https://www.rfc-editor.org/api/v1/errata.json` | 8 of 8,305 reports, each on a line of its own | Every status; line ends of CR LF; empty fields; sections in free text |
| `all_id2.txt` | `https://www.ietf.org/id/all_id2.txt` | The comments and 25 of 45,151 rows | Every state, and none; a successor that is no draft; a row without a date or authors; drafts that expire on 23, 24, and 25 December 2026 |
| `draft-ietf-httpapi-idempotency-key-header.json` | `https://datatracker.ietf.org/doc/{name}/doc.json` | Whole | An active draft that began under another name |
| `draft-idempotency-header.json` | the same | Whole | The draft it began as, which has the later one's revisions too |
| `draft-ietf-httpbis-semantics.json` | the same | With 6 entries of its history | A draft that became an RFC |
| `draft-allan-mpls-loadbal.json` | the same | Whole | A draft that was withdrawn |
| `draft-ietf-appleip-MacIP-02.txt` | `https://www.ietf.org/archive/id/draft-ietf-appleip-MacIP-02.txt` | Page 1 and the start of page 2 | A draft that doesn't print its name |
| `archive-404.html` | the same archive | The title and the message | The page for a file that isn't there |

## `w3c/`: pages made by ReSpec

From `https://www.w3.org/TR/did-core/`, `https://www.w3.org/TR/json-ld11/`, and `https://www.w3.org/TR/wai-aria-1.2/`. Copyright © W3C. Licence: [W3C Software and Document Licence](https://www.w3.org/copyright/software-license/). Whole elements are cut out, and the style sheets are left out.

| File | Excerpt | What it shows |
|:--|:--|:--|
| `did-core.html` | The title page, the contents, and parts of §§ 1, 2, 3.2, and 5.1.1 | Sections marked as informative, examples, a note, terms, a panel that opens over a term |
| `json-ld11.html` | Parts of §§ 3 and 3.1, with the address of the playground cut short, and a warning from § 4.1.5 | An example with tabs; a warning |
| `wai-aria-1.2.html` | One paragraph of § 3 | Keywords marked twice |

## `nist/`: pages cut from PDFs

From `https://nvlpubs.nist.gov/nistpubs/`, in `FIPS/`, `SpecialPublications/`, and `Legacy/SP/`. Works of the US government, without copyright in the United States: [NIST's statement](https://www.nist.gov/open/copyright-fair-use-and-licensing-statements-srd-data-software-and-technical-series-publications).

`cut-pdf.py` makes them, with the pages of the file counted from 1:

```sh
uv run tests/fixtures/cut-pdf.py NIST.FIPS.198-1.pdf tests/fixtures/nist/fips198-1.pdf 10 11
```

The operators that draw a page stay as they are, with the tags and the entries of the outline that belong to it. The programs of the fonts, the pictures, the links, and the properties of the file are left out. PDF.js gives the same pieces of text for an excerpt as for the whole file.

| File | Pages | What it shows |
|:--|:--|:--|
| `fips140-2.pdf` | 28, 47, 57 | "4.5 Physical Security", which the outline has without its number; "4. 11"; entries of the outline that stand only in tables; a bullet outside the tags |
| `fips140-3.pdf` | 4 to 10 | An announcement numbered from 1 before a body numbered from 1; titles that begin a paragraph; the contents; three items in one tag |
| `fips180-4.pdf` | 5, 10, 15 | No outline; characters of the font Symbol; formulas drawn out of order |
| `fips186-5.pdf` | 53 to 55 | Steps set as paragraphs; a sentence over a page break before a capital; a footnote's mark in a table |
| `fips197.pdf` | 10 | A glossary with a row for each printed line; letters missing from the text |
| `fips198-1.pdf` | 10, 11 | The labels of a drawing; a table with a header row |
| `fips200.pdf` | 6, 10, 12 | No outline, with a heading tagged as a paragraph; four footnotes of one paragraph |
| `fips203.pdf` | 45 | A footnote inside a paragraph; soft hyphens; a list inside a step |
| `sp800-16.pdf` | 20, 21 | A scan with invisible text over its pictures |
| `sp800-207.pdf` | 18 to 20 | Text that is in no tag; a line of text up the margin |
| `sp800-207-acronyms.pdf` | 54 | A list of acronyms with an empty column |
| `sp800-38d.pdf` | 8 to 10 | A list of figures; headings whose number is tagged as the label of a list |
| `sp800-88r2.pdf` | 21, 46 | Footnotes of a table; a form that isn't tagged |

## `nist/lists/`: NIST's lists and the pages of its publications

From `https://csrc.nist.gov/publications/fips`, `https://csrc.nist.gov/publications/sp800`, and the address of each publication below `https://csrc.nist.gov/pubs/`. Works of the US government, as above. A page keeps the part from its title to its history. The site's menus, the share buttons, the control families, the topics, and every e-mail address are left out.

| File | Excerpt | What it shows |
|:--|:--|:--|
| `fips.html` | The table, whole | 13 rows, with FIPS 140-2 still listed as final |
| `sp800.html`, `sp800.tsv` | The table with its first row, and the values of all 232 rows | Every stage of a draft; numbers that several publications share. `spList()` in `tests/helpers/nist-site.ts` puts the table back together, byte for byte |
| `fips140-2.html` | `fips/140-2/upd2/final` | Replaced and not withdrawn; the date of a change notice |
| `fips186-3.html`, `fips186-4.html` | `fips/186-3/final`, `fips/186-4/final` | A chain of two replacements |
| `fips186-5.html` | `fips/186-5/final` | A spreadsheet with the id of the PDF; a planning note set as a paragraph |
| `fips186-5-ipd.html` | `fips/186-5/ipd` | An obsolete draft |
| `sp800-16.html` | `sp/800/16/final` | A number of which every revision is withdrawn |
| `sp800-38d.html` | `sp/800/38/d/final` | A month where the list has a day |
| `sp800-38dr1-2prd.html` | `sp/800/38/d/r1/2prd` | A call for comments: "N/A" for an abstract, and no file |
| `sp800-53r4.html`, `sp800-53r4-upd3.html` | `sp/800/53/r4/final`, `sp/800/53/r4/upd3/final` | The first printing, withdrawn for an update of itself, and the last |
| `sp800-53r5.html`, `sp800-53r5-upd1.html` | `sp/800/53/r5/final`, `sp/800/53/r5/upd1/final` | The same for the revision in force |
| `sp800-63-2.html` | `sp/800/63/2/final` | Four replacements |
| `sp800-126r2.html` | `sp/800/126/r2/final` | A final with later finals and no replacement |
| `error-404.html` | The page for an address that isn't there | An error page |

## `nist/controls/`: NIST's controls as data

From `https://github.com/usnistgov/oscal-content`, below `nist.gov/`. Works of the US government, as above. Whole elements are cut out, in the layout of the files. A catalog keeps a few of its controls, the parameters they insert, the links among them, and the resources they cite. The assessment parts stay on AC-2(3) of Rev. 5 and on CA-3(3) of Rev. 4.

| File | Excerpt | What it shows |
|:--|:--|:--|
| `sp800-53r5.json` | AC-1, AC-2, AC-2(3), AC-2(10), AC-7, AC-13, SC-19, and the introduction to PM | Three lists inside each other; parameters in a choice; controls withdrawn for an item, for two controls, and for none |
| `sp800-53r4.json` | AT-5, CA-3, CA-3(3), CP-10, CP-10(3), RA-5, RA-5(5), SC-27, SC-29 | "Withdrawn" with a capital; labels that say who defines them; related controls in the links of the guidance |
| `sp800-53r{4,5}-{low,moderate,high,privacy}.json` | A few ids of each baseline | Baselines |
| `sp800-171r3.json` | 03.01.01, 03.01.08, 03.01.13, 03.01.14, 03.05.06 | Ids with a prefix; labels after the title; replacements by a bare number; links without words |
| `sp800-172r3.json` | 03.01.03E, 03.01.06E, 03.01.14E, 03.09.02E, 03.13.05E | Effects on an adversary; replacements in SP 800-171; a choice of one |
| `sp800-218.json` | PS, PS.3, PS.3.1 | Examples; places in other documents |
| `csf2.0.json` | GV.OC-01, ID.BE, ID.BE-04, PR.IP, RS.AN-04, and what is above them | Categories of CSF 1.1 that went elsewhere |
| `airmf1.0.json` | GOVERN, GOVERN 1, GOVERN 1.1 | A statement in a part named "overview"; the actions and the reading list of the playbook |

## `nist/pages/` and `nist/glossary-export.json`: publications that are web pages, and the glossary

From `https://pages.nist.gov/800-63-4/` and `https://csrc.nist.gov/csrc/media/glossary/glossary-export.zip`. Works of the US government, as above. A page keeps the headings that its section numbers are counted from.

| File | Excerpt | What it shows |
|:--|:--|:--|
| `pages/sp800-63.html` | Parts of §§ 1.2, 1.5, and 3.4, and Appendix C | A title with the number of the revision; headings with a number in their words |
| `pages/sp800-63a.html` | Parts of §§ 1.4, 2.1.1, and 3.13, and Appendices A to D | Two appendices B; an informative section in a normative chapter; footnotes in a list inside another; a table cell with several lines |
| `pages/sp800-63b.html` | Parts of §§ 1 to 4 and 6, the references, and Appendices A to E | Numbers that aren't printed; seven footnotes; a normative appendix; three headings with one id; a command for typesetting |
| `glossary-export.json` | 32 of 9,149 terms, each on a line of its own; "authenticate", "memorized secret", "accreditation", and "Capability, Security" with some of their definitions | Terms under another heading; two styles of source names; every kind of note; markup, formulas, and a list; definitions without a source; a term without a definition |

## `commonmark/`: the CommonMark specification

From `https://spec.commonmark.org/`. By John MacFarlane. Licence: [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The style sheets and scripts are left out.

| File | From | Excerpt | What it shows |
|:--|:--|:--|:--|
| `index.html` | `/` | The list, whole | 27 versions |
| `0.31.2.html`, `0.31.2.json` | `/0.31.2/`, `/0.31.2/spec.json` | Parts of §§ 1, 2, 4, and the appendix, with 7 of the 652 examples | Tabs shown as arrows; spaces and blank lines at the end of an example; an example whose HTML is empty; lists three deep |
| `0.21.html`, `0.21.json` | `/0.21/`, `/0.21/spec.json` | Parts of §§ 1 and 2, and the appendix, with 2 examples | Numbers in the text of the headings |
| `0.14.html`, `0.14.json` | `/0.14/`, `/0.14/spec.json` | Parts of §§ 1 and 2, with 2 examples | The language of an example on its `pre` |
| `0.5.html` | `/0.5/` | Parts of §§ 1 and 2, and the appendix, with 2 examples | A version without a test file; terms that aren't marked |
| `changelog.txt` | `/changelog.txt` | Entries of 8 versions | Versions without a page: 0.31.1 and 0.21.1 |
| `404.html` | `/0.12/spec.json` | The title and the message | The page for a file that isn't there |

## `markdown/`: files of three publishers, for the reader they share

Whole lines, from the files at the commits and tags in `docs/sources/markdown.md`. MCP and its extensions: <https://github.com/modelcontextprotocol>, Apache-2.0, or MIT for older contributions. CloudEvents: <https://github.com/cloudevents/spec>, Apache-2.0. OCI: <https://github.com/opencontainers>, Apache-2.0. The files of types end in `.txt`, so that no tool takes them for code of this project.

| File | From | What it shows |
|:--|:--|:--|
| `mcp-basic.mdx` | 2026-07-28 `basic/index` | Counted numbers; an `h5`; headings with a colon and with code |
| `mcp-subscriptions.mdx` | 2026-07-28 `basic/patterns/subscriptions`, whole | "Acknowledgment"; a table; a link defined on the last line |
| `mcp-tools.mdx` | 2026-07-28 `server/tools` | A note, a warning with a list, a section that is information only |
| `mcp-versioning.mdx` | 2026-07-28 `basic/versioning` | Terms in a list |
| `mcp-transports-2025-11-25.mdx` | `basic/transports` | An `h4` below an `h2`; a code span over two lines with a tag in it |
| `mcp-index-2025-11-25.mdx` | `index` | Cards |
| `mcp-authorization-2025-03-26.mdx` | `basic/authorization` | Repeated headings; a level left out; no counted numbers |
| `mcp-changelog-2025-03-26.mdx` | `changelog`, whole | A list whose items are all written `1.` |
| `sep-1577.mdx`, `sep-2322.mdx`, `sep-2567.mdx`, `sep-2663.mdx` | The proposals | Struck text and code in lists; `<details>`; footnotes; badges and a list in a cell |
| `mcp-tasks.md` | MCP Tasks 2026-07-28 | `:::`; a title that is a heading too |
| `mcp-apps-2026-01-26.mdx`, `mcp-apps-draft.mdx` | MCP Apps | A comment before the title; `[!WARNING]` and `[!NOTE]` |
| `mcp-schema-2024-11-05.txt`, `mcp-schema-2025-11-25.txt`, `mcp-schema-2026-07-28.txt`, `tasks-schema.txt` | `schema.ts` of three versions and of MCP Tasks | Types without categories; lines above a type; members at several depths; the comment of a file |
| `http-protocol-binding.md`, `cloudevents-protobuf-format.md` | CloudEvents 1.0.2 | Printed numbers; numbers that don't run 1, 2, 3 |
| `cloudevents-primer.md`, `cloudevents-spec.md` | CloudEvents 1.0.2 | A document that is information only; a section for each term |
| `runtime-config.md`, `runtime-glossary.md` | OCI Runtime 1.3.0 | Second names of headings; footnotes on neighbouring lines; a glossary |
| `distribution-spec.md`, `distribution-content-negotiation.md` | OCI Distribution 1.1.1 | Raised links; a page without a title; `<br />` in cells |
| `image-spec.md`, `image-manifest.md` | OCI Image 1.1.1 | Pictures; `json,title=…` after a fence |

## `mcp/`: the repositories of the Model Context Protocol

From <https://github.com/modelcontextprotocol>. The main repository is read at `fb2bcf7`, and an extension at the commit in its list of files. Licence: Apache-2.0, or MIT for older contributions; `ext-auth`: MIT. Whole lines, or whole elements of the JSON files in their layout. `tests/helpers/mcp-repository.ts` puts them at their addresses.

| File | From | Excerpt | What it shows |
|:--|:--|:--|:--|
| `lists/docs.json` | `docs/docs.json` | The tab `Specification`, whole; the first pages of the tabs before and after it; 22 of 125 redirects | Six versions; a second tab with the same version names; pages that moved, within their version and out of it |
| `lists/seps-index.mdx` | `docs/seps/index.mdx` | Whole | 46 proposals of two statuses; the marks of all eight |
| `lists/extensions-overview.mdx` | `docs/extensions/overview.mdx` | To "Ground Rules" | Six repositories, their tables of stages, and others that are only linked |
| `lists/ext-*-tree.json` | GitHub's list of the files of each repository | The specifications, the types, and a few other files. `ext-auth` and `ext-events` are whole | Folders among the files; `skills.md` beside `skills.mdx`; types elsewhere; a repository without a specification |
| `specification/{version}/` | `docs/specification/{version}/` | Whole, but for `2026-07-28/basic/index.mdx` | The keyword convention; an `h5`; five changelogs |
| `schema/{version}.txt` | `schema/{version}/schema.ts` | A few types | Internal types; types without categories |
| `seps/` | `docs/seps/` | SEP-990 to "Additional Context", SEP-3398 to "Motivation" | A Final proposal and an accepted one |
| `extensions/` | The files of MCP Tasks, OAuth Client Credentials, DPoP, and Workload Identity Federation | Their first sections | A title in the front matter, in a heading, and in both |

## `github/`: answers of GitHub's API, and two main files

| File | From | Excerpt | What it shows |
|:--|:--|:--|:--|
| `commits.json` | `https://api.github.com/repos/opencontainers/image-spec/commits?path=spec.md` | 3 of 26 commits, with every e-mail address emptied | A commit made the day after it was written; an author without an account |
| `releases.json` | `https://api.github.com/repos/opencontainers/distribution-spec/releases` | 4 of 15 releases, with one file of each | A marked candidate and one that isn't marked; notes with CR LF |
| `image-spec/` | OCI Image 1.1.1, Apache-2.0 | `spec.md` whole; the first paragraphs of the 11 files it links | Contents that leave out one of the files |
| `runtime-spec/spec.md` | OCI Runtime 1.3.0, Apache-2.0 | Whole | Contents that name the file itself; links above the contents |

## `openapi/`: the OpenAPI Initiative's lists and releases

From `https://spec.openapis.org/`. Copyright © the Linux Foundation. Licence: [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0.html). Whole elements are cut out, and the scripts, style sheets, and menus are left out. A release keeps the contents entries of the sections that are in the excerpt.

| File | From | Excerpt | What it shows |
|:--|:--|:--|:--|
| `oas.html`, `arazzo.html`, `overlay.html` | `/oas/`, `/arazzo/`, `/overlay/` | Every release, and the first schemas | 11, 3, and 3 releases; links to `latest.html` and to schemas |
| `oas-3.0.3.html` | `/oas/v3.0.3.html` | The title page and parts of §§ 1 to 4, A, and B | Terms as headings; "Fixed Fields" twice; a table with empty cells; a tab in code; "Reference Object" |
| `oas-2.0.html` | `/oas/v2.0.html` | The title page and parts of §§ 1 to 6 and A | A lowercase "should"; a list inside an item and inside a cell |
| `oas-3.2.1.html` | `/oas/v3.2.1.html` | The title page and parts of §§ 1, 2, 4, and H | A release without definitions; code in a heading; line breaks in a cell |
| `arazzo-1.0.0.html` | `/arazzo/v1.0.0.html` | The title page and §§ 1 to 3 and A | "The" before the title; keywords inside `code`; a page whose `body` is marked informative |
| `overlay-1.2.0.html` | `/overlay/v1.2.0.html` | The title page and §§ 1 to 3 and C | One term |

## `cloudevents/`: the CloudEvents repository

From <https://github.com/cloudevents/spec>, at `71ff3fe` for `main` and at the tag of each release. Licence: Apache-2.0. Whole lines are cut out.

| File | From | Excerpt | What it shows |
|:--|:--|:--|:--|
| `releases.json` | `https://api.github.com/repos/cloudevents/spec/releases` | All 8 releases, without their authors, files, and reactions | Two families of tags; names from before 1.0 that aren't marked as candidates |
| `README.main.md`, `README.{version}.md` | `README.md` on `main` and at `ce@v1.0.2`, `ce@v1.0.1`, `ce@v1.0` | The tables, whole | Rows for groups; `-`; "Not versioned"; a row that links only a tag; files at the root |
| `spec.1.0.2.md` | `cloudevents/spec.md` at `ce@v1.0.2` | Parts of all but two of its sections | `h1` headings after the title; terms as headings; lists two deep |
| `websockets-protocol-binding.main.md`, `websockets-protocol-binding.1.0.2.md` | `cloudevents/bindings/` on `main` and at `ce@v1.0.2` | §§ 1 to 4 without the handshake; the title and contents | A version in the title that was never released |
| `cesql.1.0.0.md` | `cesql/spec.md` at `cesql@v1.0.0` | Parts of §§ 1 to 6 | A release of its own; a section that calls itself non-normative; `^` in a table |
| `extensions/` | `cloudevents/extensions/` on `main` | The README with 3 of its 14 links, and most of those three pages | One convention on every page; a second `h1`; a paragraph and a list inside an item |
| `adapters/` | `cloudevents/adapters/` on `main` | The README with 2 of its 5 links, and parts of those two pages | Links that begin with `./` |
| `proprietary-specs.md` | `cloudevents/proprietary-specs.md` on `main` | Whole | A document without versions |
| `RELEASE_NOTES.md`, `RELEASE_NOTES.cesql.md` | `cloudevents/` and `cesql/` on `main` | Some lines of each release | "v1.0.0" for the release tagged `ce@v1.0` |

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

## `w3c/pages/`: W3C specifications of several pages

From the dated addresses below `https://www.w3.org/TR/`, a directory for each. Copyright © W3C. Licence: [W3C Document License](https://www.w3.org/copyright/document-license/), and for SVG 2 the [W3C Software and Document Licence](https://www.w3.org/copyright/software-license/). Whole lines and whole elements are cut out, the style sheets of SVG 2 and MathML 3 and every editor's address among them. `Overview.html` is the first page, and its contents name the chapters that are here, but for HTML 4.01.

| Directory | From | Excerpt | What it shows |
|:--|:--|:--|:--|
| `xhtml11/` | `2018/SPSD-xhtml11-20180327/` | All nine pages, the long ones cut | Quick and full contents that both link each chapter; links to the pages around each |
| `html401/` | `2018/SPSD-html401-20180327/` | The contents with the sections of chapters 1, 4, and 17, and parts of those three | Numbers that only the lists count; one fragment on two pages; an illegal example |
| `svg11/` | `2011/REC-SVG11-20110816/` | Chapters 1, 3, and 21, and appendices D, G, and Q | `#Introduction` on three pages; text after a chapter's own contents; a copy in one page |
| `svg2/` | `2026/CR-SVG2-20261006/` | Chapters 1 and 2, and appendix K | "Chapter 2: Conformance Criteria"; a decision of the working group beside the text |
| `mathml3/` | `2014/REC-MathML3-20140410/` | Chapters 1 and 4, and appendices A and C | "A Parsing MathML"; contents in lines; no keyword convention |

## `w3c/kinds/`: first pages of each kind of W3C specification

From the dated addresses below `https://www.w3.org/TR/`. Copyright © W3C. Licence: [W3C Document License](https://www.w3.org/copyright/document-license/), and for IndexedDB, WoT, P3P, and VoiceXML, whose notices link it, the [W3C Software and Document Licence](https://www.w3.org/copyright/software-license/). Whole lines are cut out, the style sheets and every editor's address among them. `xslt-30.html` and those after it are parts without a title page.

| File | From | Excerpt | What it shows |
|:--|:--|:--|:--|
| `ldp-acr.html` | `2014/NOTE-ldp-acr-20140916/` | Title page, contents, §§ 1 and 2 | ReSpec's marks without its name |
| `cors.html` | `2020/SPSD-cors-20200602/` | Title page, half of the contents, the start of §§ 1 and 2 | Marked numbers without sections; no `</html>` |
| `indexeddb-3.html` | `2026/WD-IndexedDB-3-20261030/` | Title page, parts of the contents, §§ 1 and Conformance | Bikeshed with a `section`; the software licence; no `</html>` |
| `wot-td11.html` | `2023/REC-wot-thing-description11-20231205/` | Title page, parts of the contents, the start of § 1 | HTML Tidy named before ReSpec |
| `xpath-31.html` | `2017/REC-xpath-31-20170321/` | Title page, parts of the contents, the start of § 1 | Marked numbers in the contents and none in headings; two links in one item |
| `uaag20.html` | `2015/NOTE-UAAG20-20151215/` | Title page and contents | A companion document linked above the title |
| `rif-bld.html` | `2013/REC-rif-bld-20130205/` | Title page, parts of the contents, a paragraph of § 1 | Contents in a table |
| `inkml.html` | `2011/REC-InkML-20110920/` | Title page, parts of the contents, §§ 1 and 2.1 | "Contents:" over what an element holds |
| `p3p.html` | `2018/OBSL-P3P-20180830/` | Title page, parts of the contents, the start of § 1.1 | CR LF; lists that count beside printed appendix numbers |
| `voicexml20.html` | `2004/REC-voicexml20-20040316/` | Title page, parts of both contents, the start of § 1 and Appendix A | Short and full contents under one heading; "Appendix A — Glossary of Terms" |
| `wd-proxy.html` | `WD-proxy-960221.html` | Title page | An address that names a file; a dated name above the title |
| `rec-smil.html` | `1998/REC-smil-19980615` | Title page, parts of the contents, §§ 1 and 2 | Tags in capitals; no box around the title page |
| `xml10.html` | `2008/REC-xml-20081126/` | Parts of §§ 1 to 4 and of appendices A to D | Terms in the titles of links; productions; a constraint; lettered appendices |
| `xslt-30.html` | `2017/REC-xslt-30-20170608/` | Three paragraphs of §§ 1.1 and 2.1 | Terms on empty links; keywords tagged in lowercase |
| `xquery-31.html` | `2017/REC-xquery-31-20170321/` | One list | Capitals and Roman numerals |
| `xmlschema11-1.html` | `2012/REC-xmlschema11-1-20120405/` | Parts of §§ G.1.4 and 1.5 | Lists in lists; a term in bold; keywords in `span.rfc2119` |
| `charmod.html` | `2005/REC-charmod-20050215/` | Parts of §§ 3.2 and 3.3 | Terms and keywords in spans |
| `sparql11-query.html`, `owl2-syntax.html` | `2013/REC-sparql11-query-20130321/`, `2012/REC-owl2-syntax-20121211/` | A few paragraphs each | A term in a span; keywords in `em.RFC2119` |

## `w3c/lists/`: answers of W3C's API, and pages of single publications

From `https://api.w3.org/specifications` and the addresses below it, and for `pages/` from the dated addresses below `https://www.w3.org/TR/`. Copyright © W3C. Licence: [W3C Document License](https://www.w3.org/copyright/document-license/). Whole records are cut out, in the layout of the answers, and `tests/helpers/w3c-api.ts` puts them at their addresses. The addresses of editors and authors are left out of the pages.

| File | From | Excerpt | What it shows |
|:--|:--|:--|:--|
| `specifications-1.json`, `specifications-2.json` | `?items=1000&page={n}&embed=1` | 27 and 14 of 1,726 specifications, without the links that repeat their names | All ten statuses; levels and years in one series; pairs with one short address; a later version that was retired; a short name that begins with "w3c-"; markup, entities, and a no-break space |
| `specification-series.json` | `/specification-series?items=1000&page={n}&embed=1` | 35 of 1,498 specification series matching the specifications excerpt plus moved and non-moved series | `current-specification` pointers for moved `/TR/<series>/` addresses (`wai-aria`, `png`, `rdf-concepts`, `json-ld`, `SVG`, `IndexedDB`) and newer-holder exclusions (`xml-names`, `rdf12-n-triples`, `performance-timeline`) |
| `supersedes/{short name}.json` | `/{short name}/supersedes?embed=1` | Whole | One, two, and nine older specifications; one that two others name; one with the short address of a newer; descriptions without words |
| `superseded/selectors-api.json`, `superseded/WCAG20.json` | `/{short name}/superseded?embed=1` | Whole | The newer specification of an older one; a list without rows |
| `records/selectors-api.json`, `records/did-1.0.json` | `/{short name}` | Whole | A retired specification; one whose address has another short name |
| `versions/WCAG22.json` | `/WCAG22/versions?embed=1` | Whole | Ten publications of six statuses |
| `versions/html5.json` | `/html5/versions?embed=1` | 4 of 20 publications | A superseded Recommendation; statuses of W3C's earlier process |
| `versions/{short name}-{date}.json` | `/{short name}/versions/{date}` | Whole | Dated names that begin with `SPSD`, `OBSL`, `DISC`, and `REC` |
| `pages/progress-events.html` | `2020/SPSD-progress-events-20200602/` | Without § 4 and most of the acknowledgments | A Recommendation that was superseded; a page that ends without `</html>` |
| `pages/P3P.html` | `2018/OBSL-P3P-20180830/` | The title page, the contents, and parts of §§ 1 to 1.3 | A Recommendation that was made obsolete; a notice that links two licences |

## `w3c/wcag/`: the Web Content Accessibility Guidelines

From the dated addresses below `https://www.w3.org/TR/`. Copyright © W3C. Licence: [W3C Document License](https://www.w3.org/copyright/document-license/). Whole elements are cut out, the style sheets, the editors, and the group's address for comments among them.

| File | From | Excerpt | What it shows |
|:--|:--|:--|:--|
| `wcag20.html` | `2008/REC-WCAG20-20081211/` | The title page, a part of the contents, criteria 1.1.1, 1.2.1, 1.2.4, 1.2.6, and 4.1.1, and parts of Conformance and the appendices | Criteria without headings, whose class other lines have too; the three levels; a reference whose link isn't closed |
| `wcag22.html` | `2024/REC-WCAG22-20241212/` | The title page, a part of the contents, criteria 1.4.3, 3.2.5, 3.2.6, and 4.1.1, and parts of §§ 5, 6, A, and C | A criterion that was removed; "Change on Request"; tagged keywords; a page whose body has the class "informative" |

## `whatwg/`: WHATWG's standards and the list of them

From the addresses below. The standards: copyright © WHATWG (Apple, Google, Mozilla, Microsoft), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). `scanning.html`: copyright © 2026 the Contributors to the Web Bluetooth Specification, [W3C Community Contributor License Agreement](https://www.w3.org/community/about/agreements/cla/). `index.json`: MIT. `tests/helpers/whatwg-site.ts` puts the pages of the HTML Standard at their addresses, and gives the pages that aren't here the headings that the contents place on them. No commit snapshot is here, since WHATWG asks crawlers to leave them alone: the tests change the commit and the date of the living page.

| File | From | Excerpt | What it shows |
|:--|:--|:--|:--|
| `index.json` | webref's `ed/index.json` | All 27 of WHATWG's rows and 2 of other publishers, one to a line | Both statuses; a standard without a commit; a second page on one host |
| `url.html` | `https://url.spec.whatwg.org/` | The title page, the contents, and parts of §§ 1, 1.1, 3, 3.7, 4, 4.7, 4.8 and the back matter | The cases of a switch; tables with spans and with paragraphs in a cell; an older id of a term |
| `fetch.html` | `https://fetch.spec.whatwg.org/` | The same, and parts of §§ 2.2.3, 3.3.4, 3.6.1, 4.6, 4.8, 4.10 and "Background reading" | Nested steps; an open issue that is a step; a term and a section with one name; a grammar; sections that are informative |
| `infra.html` | `https://infra.spec.whatwg.org/` | §§ 2.1, 3.1, and 4.3 | What the keywords mean in every WHATWG standard; powers |
| `dom.html` | `https://dom.spec.whatwg.org/` | Parts of §§ 2.1, 4.2.10.1, and 9 | An interface and its notes for developers; code that names its language; a critical note |
| `scanning.html` | `https://bluetooth.spec.whatwg.org/scanning.html` | Parts of §§ 1, 3, 4.3, 5.1, and the conformance section | A draft of a W3C group; a note among steps; a convention of its own. The addresses of its mailing list are left out |
| `html/index.html` | `https://html.spec.whatwg.org/multipage/` | Whole, with 66 lines of the contents: the first of each page and those around them | A title page in the markup of another generator |
| `html/forms.html`, `html/form-control-infrastructure.html`, `html/acknowledgements.html` | The same address, by name | Parts of §§ 4.10 to 4.10.3 and 4.10.18.3, and the copyright notice | Pages that begin below the top; ids of links; end tags that are left out; panels on browser support |
| `html/fragment-links.json` | The same address | 9 of 73,591 ids | The page of a term |
| `html/review-draft-2026-07.html` | `https://html.spec.whatwg.org/review-drafts/2026-07/` | The title page, 5 lines of the contents, §§ 1 to 1.3, and the copyright notice | A Review Draft |
| `url-commits.json` | `https://api.github.com/repos/whatwg/url/commits?per_page=30` | 10 of 30 commits, without signatures, e-mail addresses, and most links of their authors | A commit made four days after it was written; one without a body |

## `ecma/`: ECMA-262, ECMA-402, and ECMA-426

From the addresses below. Copyright © Ecma International. Each file keeps the start of the notice that its page prints, and the whole notice is in the document's own `Copyright & Software License`. The menus are cut to a few entries. The editors' addresses, and Ecma's postal address, are left out.

| File | From | Excerpt | What it shows |
|:--|:--|:--|:--|
| `262-5.1.html` | `https://262.ecma-international.org/5.1/` | The title page and parts of §§ 1, 8.12.8, 12.9, 15.9.1.15, A.1, C, and the bibliography | A page written by hand; code in a note; a bibliography in the class of an algorithm |
| `262-6.html` | `https://262.ecma-international.org/6.0/` | The title page, a part of the contents, and parts of §§ 1, 7.1.2, 7.3.14, 13.10, 20.1.2.6, 21.2.2.3, A.1, B, and C | Steps five levels deep; "(informative)" before the name of an annex |
| `262-7.html` | `https://262.ecma-international.org/7.0/` | The title page and parts of §§ 1, 13.10, A.1, B.3.3.2, and B.3.3.3 | No space between symbols; steps eight levels deep; no `</html>` |
| `262-16.html` | `https://262.ecma-international.org/16.0/` | Parts of the title page and of §§ B.3.2.6 and B.3.4 | Steps that replace others; CRLF line endings |
| `262-17.html` | `https://262.ecma-international.org/17.0/` | The title page and parts of §§ 2, 5.1.5, 6.1.6, 7.1.2, 14.10, 21.1.2, 21.1.3.2, 21.4.1.2, A.1, B.1.1, and the back matter | "Normative Optional" above a heading and on a step; grammars; hidden signs of powers; a table with spans |
| `402-13.html` | `https://402.ecma-international.org/13.0/` | The title page and parts of §§ 1, 6.5.1, 10.1, 11.1.1, C, and the notice | Steps eight levels deep with their numbers; a note after a subclause |
| `402-draft.html` | `https://tc39.es/ecma402/` | The title page, § 1, and the notice | A draft on one page |
| `426-2024.html` | `https://tc39.es/ecma426/2024/` | The title page, contents, Introduction, §§ 1, 2, 4, 5, 5.1, and the Copyright & Software License | Bikeshed page without `</body>`/`</html>`; `Stage 4: Finished` date and `ECMA-426, 1st edition` in Introduction; nested algorithm steps; marked definitions; standard Copyright License and Disclaimer |
| `426-draft.html` | `https://tc39.es/ecma426/` | The title page, Introduction, §§ 1, 9.2.2, 10.1, and the Copyright & Software License | Ecmarkup draft on one page; abstract operations with nested steps; Alternative Copyright Notice |
| `262-draft/index.html` | `https://tc39.es/ecma262/multipage/` | The title page, and 49 lines of the menu: the first of each page and those of the pages here | A draft of 39 pages |
| `262-draft/*.html` | The same address, by name | Parts of §§ 21.1.2.6, 23.1.3.13, B to B.1.1, and the notice | Attributes without quotes; powers without a sign; a list that counts in Roman numbers |
| `262-draft/error-handling-and-language-extensions.html` | The same address | Two paragraphs of § 17 | A term, which the menu doesn't have |
| `262-draft/multipage.js` | `https://tc39.es/ecma262/assets/js/multipage.js` | The first two ids of each page and five more, and the first functions | The page of each id; a production on two pages |
| `titles/*.html` | `https://262.ecma-international.org/{n}.0/` and `https://402.ecma-international.org/{n}.0/`, by name | The head, the title page, and the first paragraph of the introduction, joined by line feeds, without the notice (`402-2.0.html` has its start) | The edition in the forms that title pages have had; ends without `</html>` |

## `webref/`: the terms that specifications mark

From `https://raw.githubusercontent.com/w3c/webref/main/`, at the same paths. Licence: MIT. Whole elements are cut out, in the layout of the files.

| File | Excerpt | What it shows |
|:--|:--|:--|
| `ed/index.json`, `tr/index.json` | 9 of 775 and 13 of 421 specifications, without the options and the statistics of the crawl | Every publisher and status that is read, and some that aren't; specifications without terms |
| `ed/dfns/fetch.json` | 10 of 545 terms | One word defined five times; private terms; a constructor; an id with a question mark |
| `ed/dfns/css-grid-2.json` | 7 of 148 terms | Shorter names that only the specification uses; terms of several properties |
| `tr/dfns/WCAG22.json` | 3 of 101 terms | Plurals and other forms of one name |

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
| `fips46-3.html` | `fips/46-3/final` | Withdrawn without a replacement; relative `/files/…` PDF download link |
| `fips140-2.html` | `fips/140-2/upd2/final` | Replaced and not withdrawn; the date of a change notice |
| `fips186-3.html`, `fips186-4.html` | `fips/186-3/final`, `fips/186-4/final` | A chain of two replacements |
| `fips186-5.html` | `fips/186-5/final` | A spreadsheet with the id of the PDF; a planning note set as a paragraph |
| `fips186-5-ipd.html` | `fips/186-5/ipd` | An obsolete draft |
| `sp800-14.html` | `sp/800/14/final` | Withdrawn without a replacement; planning note listing where revised content moved |
| `sp800-16.html` | `sp/800/16/final` | A number of which every revision is withdrawn |
| `sp800-21.html` | `sp/800/21/final` | First edition superseded by `SP 800-21 E2` |
| `sp800-21-e2.html` | `sp/800/21/e2/final` | Second edition (`E2`), withdrawn and superseded cross-series by SP 800-175A and SP 800-175B |
| `sp800-38d.html` | `sp/800/38/d/final` | A month where the list has a day |
| `sp800-38dr1-2prd.html` | `sp/800/38/d/r1/2prd` | A call for comments: "N/A" for an abstract, and no file |
| `sp800-53r4.html`, `sp800-53r4-upd3.html` | `sp/800/53/r4/final`, `sp/800/53/r4/upd3/final` | The first printing, withdrawn for an update of itself, and the last |
| `sp800-53r5.html`, `sp800-53r5-upd1.html` | `sp/800/53/r5/final`, `sp/800/53/r5/upd1/final` | The same for the revision in force |
| `sp800-63-2.html` | `sp/800/63/2/final` | Four replacements |
| `sp800-64.html` | `sp/800/64/final` | First edition of an all-withdrawn series, superseded by Rev. 1 |
| `sp800-64r1.html` | `sp/800/64/r1/final` | Intermediate withdrawn revision of SP 800-64, superseded by Rev. 2 |
| `sp800-64r2.html` | `sp/800/64/r2/final` | Final withdrawn revision of SP 800-64 with no replacement and a planning note |
| `sp800-67.html` | `sp/800/67/final` | First edition of an all-withdrawn series, superseded by Rev. 1 |
| `sp800-67r1.html` | `sp/800/67/r1/final` | Intermediate withdrawn revision of SP 800-67, superseded by Rev. 2 |
| `sp800-67r2.html` | `sp/800/67/r2/final` | Final withdrawn revision of SP 800-67 with no replacement and a withdrawal planning note |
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

## `oci/`: the three repositories of the Open Container Initiative

From <https://github.com/opencontainers>: `image-spec` at `v1.1.1`, `distribution-spec` at `v1.1.1`, `v1.0.1`, and on `main`, and `runtime-spec` at `v1.3.0`. Licence: Apache-2.0. Whole lines are cut out. `tests/helpers/oci-repositories.ts` puts them at their addresses, with the files of `github/` and `markdown/` that complete each specification.

| File | From | Excerpt | What it shows |
|:--|:--|:--|:--|
| `image-releases.json`, `distribution-releases.json` | `https://api.github.com/repos/opencontainers/{repo}/releases` | All 25 and all 15 releases, without their authors, files, and reactions | A candidate that isn't marked; two tags for one candidate; notes with pictures |
| `runtime-releases.json` | The same | The 7 releases and 3 of the 14 candidates. The notes of 1.2.1 end before the list of contributors, which has their e-mail addresses | Notes with headings and lists; a day of publication after the day of the tag; empty notes |
| `image/` | OCI Image 1.1.1 | Parts of `config.md` and `descriptor.md` | Terms as headings; a property and its requirement as two paragraphs; a line of an item at the margin; a grammar |
| `distribution/` | OCI Distribution 1.1.1 | About a quarter of `spec.md`; the two files about extensions, whole | Raised references; a list of definitions; the end of a tag that was closed before; a list with `1.` before each item; code four spaces in; front matter |
| `distribution-1.0.1/` | OCI Distribution 1.0.1 | Parts of `spec.md` and `detail.md`; `content-negotiation.md`, whole | A release without extensions; two files without titles; an `h6` below an `h4`; a quote |
| `distribution-main/` | OCI Distribution on `main`, December 2026 | Parts of `spec.md` and `extensions/README.md` | Extensions that no release has |
| `runtime/` | OCI Runtime 1.3.0 | `bundle.md` and `runtime-linux.md`, whole; parts of the other 11 files below its main file, the glossary aside | Second names of headings and of list items; printed numbers; a table without outer bars, with three footnotes; a paragraph after a nested list |

## `opentelemetry/`: OpenTelemetry specification, OTLP and Semantic Conventions

From [the core specification](https://github.com/open-telemetry/opentelemetry-specification), [OTLP](https://github.com/open-telemetry/opentelemetry-proto) and [Semantic Conventions](https://github.com/open-telemetry/semantic-conventions), all Apache-2.0. Excerpts omit whole lines.

| File | From | Excerpt | What it shows |
|:--|:--|:--|:--|
| `glossary.md` | `opentelemetry-specification` v1.64.0 `specification/glossary.md` | Whole | Term headings below categories, including a category with introductory prose |
| `http-spans.md` | `semantic-conventions` v1.46.0 `docs/http/http-spans.md` | Title, status, beginning of the HTTP server span table and status link definition | Requirement level and stability badge for `http.request.method` |
| `specification-readme.md` | `opentelemetry-specification` `specification/README.md` | Whole | Specification root (`OTEL`) without a document status line; uppercase-only BCP 14 keyword convention under "Notation Conventions and Compliance" |
| `document-status.md` | `opentelemetry-specification` `specification/document-status.md` | Opening sections | Explains document maturity statuses and `Mixed` |
| `trace-data-model.md` | `opentelemetry-specification` `specification/trace/data-model.md` | Hugo front-matter comment, status line, `<details>` TOC, Overview, and start of Operations | Front-section `**Status**: [Release Candidate](…)` link |
| `trace-sdk.md` | `opentelemetry-specification` `specification/trace/sdk.md` | Hugo front-matter comment, status line, `<details>` TOC, and Tracer Provider section | Front-section `**Status**: [Stable](…), except where otherwise specified`; subsection-level `**Status**: [Development]` lines; uppercase BCP 14 keywords beside lowercase "should" |
| `otlp-specification.md` | `opentelemetry-proto` `docs/specification.md` | Hugo front-matter comment, per-signal status list, `<details>` TOC, and start of Protocol Details and OTLP/gRPC | Empty front-section `**Status**:` followed by per-signal bullets (`Not stated`); uppercase BCP 14 keywords beside lowercase prose ("is recommended", "must be done") |

## `openid/`: OpenID's list and pages of its specifications

From `https://openid.net/developers/specs/` and `https://openid.net/specs/{file}.html`. Copyright © The OpenID Foundation. Licence: the one in the section "Notices" of each specification. Whole lines are cut out. The style sheets, the site's menus, and every e-mail address are left out.

| File | Excerpt | What it shows |
|:--|:--|:--|
| `specs.html` | The headings and the lists under them, without the boxes around them, the documents of other bodies, and the active drafts | All 89 pages under every heading that gives a status; links into a page; links that say only "Implementer’s Draft" |
| `core.html` | OpenID Connect Core: the title page and parts of §§ 1, 3, 19, B, and C, with one author | xml2rfc 1.37: reference tooltips, layout tables, a caption in a table of its own, errata set 2 |
| `openid-authentication-1_1.html` | The title page and parts of §§ 1 to 4, A, and 6 | xml2rfc 1.30: the title in a span; a date without a day |
| `openid-caep-specification-1_0.html` | The title page and parts of §§ 1 to 4, A, and B, with one author | xml2rfc "version 3.9.0", which has the markup of version 2; an empty term; a list in a description |
| `fapi-security-profile-2_0-final.html` | The title page, the conventions, and parts of §§ 5.3.2.1 and B | xml2rfc 3.16.0; lowercase keywords in the style of ISO |
| `fapi-grant-management.html` | Whole | A page that only names the new address of its specification |
| `versions/core-*.html`, `versions/backchannel*.html` | The title page, the first paragraph, and the copyright line | Errata sets and the final text; a page that is errata set 1 where the list says "Second Errata" |
| `versions/ida-*.html` | The same, of OpenID Connect for Identity Assurance | Errata set 1, the final text, and four Implementer's Drafts |
| `versions/ssf-final.html` | The same, of the Shared Signals Framework | A text that stands at two addresses |
| `versions/sse-framework-id1.html` | The same, of a draft that the list only cites | A title that the list doesn't have |
| `error-404.html` | The title and the message | The page for an address that isn't there, which names another generator |

## `jsonschema/`: JSON Schema's list of releases and its specifications

From `https://json-schema.org/specification-links` and the addresses it gives, such as `https://json-schema.org/draft-07/draft-handrews-json-schema-01`. `core-2020-12.html`, `validation-2020-12.html`, and `core-draft-07.html` are from the short addresses that lead to the same printings, such as `/draft/2020-12/json-schema-core`. Copyright © JSON Schema Specification Authors, and © IETF Trust and the persons identified as the document authors. Licence: BSD 3-Clause. Whole lines are cut out, and in `links.html` and `error-404.html`, whose lines are too long for that, whole elements. The style sheets, the site's menus, and the authors' addresses are left out, e-mail in the form the site encodes it included.

| File | Excerpt | What it shows |
|:--|:--|:--|
| `links.html` | The table of all versions, and each release without its notes and without the schemas of 2019-09 | All 26 documents, in HTML, PDF, and text; printings that a corrected one replaced; no Hyper-Schema in 2020-12; links to schemas, to places in a document, and to another specification |
| `core-2020-12.html` | The title page and parts of §§ 1, 2, 4, 15, and G | xml2rfc 3.12.2; terms as headings; a heading for several terms; an editor's comment in the text; the names of other documents after the title page |
| `validation-2020-12.html` | The title page and parts of §§ 1, 2, 6, and C | The document beside Core |
| `validation-2020-12-00.html` | The title page and parts of §§ 1, 2, 6, and C | xml2rfc "version 2.30.0"; the printing before the corrected one |
| `hyperschema-2019-09.html` | The title page and the first lines of §§ 1 and 2 | xml2rfc "version 2.20.1"; a release that is still in force for Hyper-Schema |
| `core-draft-07.html` | The title page and parts of §§ 1, 2, 4, 7, 8, 12, 13, A, and B | xml2rfc "version 2.5.1"; comments in tooltips; sections with names of their own; a list of descriptions in another; contents three deep |
| `core-draft-04.html` | The title page and parts of §§ 1 to 4 | A date that is only a year; "Core terminology"; lists in a list |
| `validation-draft-04.html` | The title page and §§ 5.5.6 and 5.5.7 | A keyword named `definitions` |
| `core-draft-01.html` | The title page and parts of §§ 1 to 4, 9, and A | xml2rfc 1.35: the file name in the title; no names for sections but those the tool made; code in boxes |
| `core-draft-05.pdf` | Pages 1, 2, and 6 to 8 of `draft-wright-json-schema-00.pdf`, by `cut-pdf.py` | A web page as a PDF: the feet of the printed pages stand in the text |
| `core-draft-03.pdf` | Pages 1, 2, 4, 5, and 26 of `draft-zyp-json-schema-03.pdf`, by `cut-pdf.py` | A heading above each heading with a link to the contents; a title that runs into the document's name; a date in two lines |
| `core-draft-00.txt` | The title page, §§ 1 to 3.1, 5.1, and 5.2 | A text file |
| `error-404.html` | The title and the message | The page for an address that isn't there |

## `graphql/`: GraphQL's list of releases and pages of its specification

From `https://spec.graphql.org/` and the addresses it gives, such as `https://spec.graphql.org/September2026/`. Copyright © 2015-2018, Facebook, Inc., and © 2019-present, GraphQL contributors. Licence: OWFa 1.0, and BSD 3-Clause for `july-2015.html`. Whole lines are cut out, and in `june-2018.html`, whose lines are too long for that, whole elements. The style sheets and scripts are left out.

| File | Excerpt | What it shows |
|:--|:--|:--|
| `index.html` | Whole, without its style sheet | Eight releases and the draft, with the mark of the latest one |
| `september-2026.html` | The title page and parts of the contents, §§ 1, 2, 3.5.1, 3.6, 3.13, 7.1.4, A, and E, the index, and the menu | Sections without numbers; examples with numbers and languages; a power; numbered rules four deep; the old name of a section; the convention for lowercase keywords; two holders of the copyright |
| `september-2026-grammar.html` | Parts of §§ 2.1, 2.10, B, and C.2 of the same edition | Notation that only the style sheet prints; "one of" in one row and in three; steps four deep; steps under one alternative of a production; a counter-example |
| `june-2018.html` | The title page and parts of the contents, §§ 2.9.4, 3.5.1, and 3.8, the index, and the menu | Headings that are paragraphs in bold; notes without a label; a word in bold in a sentence |
| `july-2015.html` | The title page and parts of the contents and of §§ 1 to 3 and 6 to 8 | The first release: another markup for grammar, with line breaks in it; six levels of headings; the text of the BSD licence |
| `draft.html` | The title page, a paragraph, and parts of §§ 3.4.1 and 3.4.2 | A marked term that no release has |
| `error-404.html` | The title and the message | The page for an address that isn't there |

## `oasis/html/`: OASIS specifications as word processors and generators exported them

From `https://docs.oasis-open.org/`, and `oslc-core30.html` from `https://docs.oasis-open-projects.org/`. Copyright © OASIS Open. All Rights Reserved. The style sheets are cut down to the rules that the text of the excerpt needs.

| File | Excerpt | What it shows |
|:--|:--|:--|
| `mqtt5.html` | MQTT 5.0: the title, lines of the contents, and of §§ 1.2, 3.1, 4.2, 4.11, and B | Highlighted requirements with their ids; an appendix that repeats them in other words; non-normative comments; hidden page numbers |
| `mqtt311.html` | MQTT 3.1.1: lines of §§ 1.2, 2.1, 2.3.1, 3.1.2.4, 3.3.1.1, 3.8.3, 4.3.2, 7.1.1, and B | Misprinted ids; four ids in one paragraph; an id for a whole list; a caption set as a heading |
| `stix21.html` | STIX 2.1: lines of the contents, and of §§ 1.1, 1.4, 2.2, and 9.1 | Contents without a class; lists known by their margins; code known by its font; a table of terms with three columns |
| `ebms3.html` | ebMS 3.0: lines of the contents, and headings of §§ 1, 4, 6, and D | An OpenOffice page, whose numbers stand in the contents alone |
| `tosca-yaml13.html` | TOSCA Simple Profile in YAML 1.3: three rows of § 1.9, and the first example of § 2 | Ids in the rows of a table of terms; code in a table of one cell |
| `kmip10.html` | KMIP 1.0: two rows of § 1.1 | A table of terms without a header |
| `wss111.html` | SOAP Message Security 1.1.1: headings, and rows of §§ 2.2 and 2.3 | A heading set as `p.Heading1WP`; a table of namespaces beside one of terms |
| `pkcs11.html` | PKCS #11 3.1: five terms of § 1.1, and two rows of § 6.1 | Terms set apart by bold alone; check marks in Wingdings |
| `ws-trust13.html` | WS-Trust 1.3: three terms of § 1.5 | A dash that touches its term |
| `xacml3.html` | XACML 3.0: lines of §§ 1.1 and 3.3 | A heading without an anchor; `p.Definitionterm` |
| `amqp10.html` | AMQP 1.0 Part 2: lines of §§ 2.1 and 2.7 | Drawings and types in tables; arrows back to the contents |
| `csaf.html` | CSAF 2.0: the title page, and lines of §§ 1.2 and 1.5 | A pandoc page: `h1big`, a date set as a heading, a term without its colon |
| `cmis11.html` | CMIS 1.1: the start of § 1 | A TeX4ht page with joined letters |
| `wsrp20.html` | WSRP 2.0: the title and § 1.1 | Headings and a title set as paragraphs |
| `oslc-core30.html` | OSLC Core 3.0 Part 1: headings, and lines of § 1.1 | A ReSpec page that is cited by section number |

## `oasis/list/`: OASIS's list of what it has approved, and the folders of its document server

From `https://www.oasis-open.org/standards/`, whole rows of the page, and from `https://docs.oasis-open.org/`. Copyright © OASIS Open. All Rights Reserved. `tests/helpers/oasis-list.ts` makes a page of the usual length of them.

| File | Excerpt | What it shows |
|:--|:--|:--|
| `stages.html` | 8 rows | A Committee Specification with and without its number, a Project Specification, and a memorandum; a row without a type, a committee, or a description; a citation with the wrong number; a version in the title alone |
| `series.html` | 9 rows | MQTT at four approvals; TAXII 2.1, whose "Latest version" is 2.0; a standard with a later Committee Specification |
| `files.html` | 11 rows | Parts; an edition with all of them; pages of contents with the text in a PDF; schemas, namespaces, and marked changes; a file renamed between stages |
| `parts.html` | 4 rows | Citations without labels; a file of another standard; three sets of corrections |
| `errata.html` | 11 rows, that of OpenDocument 1.4 without Parts 3 and 4 | Corrections as a list, merged in, for all the parts, and of a standard whose text is elsewhere |
| `links.html` | 9 rows | Approvals without a file that is read |
| `folders.json` | What the server answers for 30 folders, by path. WebCGM's have the lines of its documents, and OData's leaves out its drafts | Stages side by side and one folder up; files renamed between stages; folders that are no stage; a list of corrections with the name of a stage |

## `oasis/pages/`: pages and files of OASIS's document server

From `https://docs.oasis-open.org/`, at the addresses that `tests/services/sources/oasis.documents.test.ts` has, and four more rows of `https://www.oasis-open.org/standards/`. Copyright © OASIS Open. All Rights Reserved. Whole paragraphs are cut out, and of a Word page the styles of what is left are kept. Editors with an e-mail address are left out. The PDFs are cut with `cut-pdf.py`.

| File | Excerpt | What it shows |
|:--|:--|:--|
| `mqtt-v3.1.1-errata01.html` | The title page, the notices, and the contents, and §§ 1, 1.1, 1.2, 1.5 to 1.5.3.1, and 1.6 | Windows-1252; a text with its corrections merged in, which prints the address of the standard too; a contents list of 8 numbered sections |
| `mqtt-v3.1.1-os.html` | The title page, and §§ 1, 1.5, 1.5.1, 1.5.2, and 1.6 | Another stage of the same document |
| `docbook-4.5-spec.html` | The title page, the contents, and §§ 1 to 3.1 | A page known by the name of its file; key words in lowercase; the status and its date on one line |
| `soa-rm.html` | The title page, and §§ 1, 1.1, and 1.3 | A page known by its folder |
| `dita-1.0-archspec.pdf` | Pages 1, 4, and 6 | A PDF with the status and its date on one line |
| `wss-x509-1.0.pdf` | Pages 1 and 4 to 10 | A PDF that prints its own address without the ending |
| `webcgm-2.1-cs02.pdf` | Page 1 | An earlier stage |
| `webcgm-2.1-cs02-unfinished.pdf` | Pages 1, 3, and 6 | A PDF that lacks most of the sections in its contents |
| `not-found.html` | Whole, without its pictures | The server's page for an address that isn't there |
| `rows.html` | 4 rows of the list | DocBook 4.5 and 5.0, SOA-RM, and WS-Security 1.0 |

## `oasis/saml/`: SAML 2.0 and its approved errata

From `https://docs.oasis-open.org/security/saml/v2.0/`. Copyright © OASIS Open. All Rights Reserved. The PDFs are cut with `cut-pdf.py`, and begin with page 1, since the numbers of their lines go on through the whole document. On page 2 of each the paragraph with an e-mail address is taken out, and the numbers beside it are left.

| File | Excerpt | What it shows |
|:--|:--|:--|
| `core.pdf` | Pages 1 to 8 of `saml-core-2.0-os.pdf` | Numbered lines, and others in the foot of the page; 160 lines of contents; a program, a note, a table over two pages without numbers |
| `glossary.pdf` | Pages 1 to 6 of `saml-glossary-2.0-os.pdf` | Terms in two columns, two of them with two names; senses a) and b) without numbers |
| `sec-consider.pdf` | Pages 1 to 5 of `saml-sec-consider-2.0-os.pdf` | "This non-normative specification" |
| `errata.html` | Of `sstc-saml-approved-errata-2.0.html`: 4 lines of the contents, the examples of § 1, 19 of the 85 items, and the start of § 3. E65, E90, E93, and E94 lack some of their paragraphs | Windows-1252; items for one document, for two, and for seven; wordings with a class, one of them the wrong one; text struck through; a bullet in Wingdings; a heading with three anchors |

## `oasis/pdf/`: standards that OASIS has only as PDF

From `https://docs.oasis-open.org/`. Copyright © OASIS Open. All Rights Reserved. Cut with `cut-pdf.py`.

| File | Excerpt | What it shows |
|:--|:--|:--|
| `edxl-de-1.0.pdf` | Pages 4, 7, 11, and 14 of `EDXL-DE_Spec_v1.0.pdf` | A contents page without line numbers; numbers that begin again on every page; tables between them |
| `amqp-1.0.pdf` | Pages 32 to 34 and 125 of `amqp-core-complete-v1.0-os.pdf` | Drawings in typewriter letters; a DTD whose lines alone are numbered |
| `wss-saml-token-1.0.pdf` | Page 5 of `oasis-wss-saml-token-profile-1.0.pdf` | Fonts that don't say which letters they show |

## `oasis/dita/`: DITA's sets of pages

From `https://docs.oasis-open.org/dita/`: a page with the title and the contents, and some of the topics behind it, each at its path below that page. Copyright © OASIS Open. All Rights Reserved. The analytics script that the server adds to each page is left out.

| File | Excerpt | What it shows |
|:--|:--|:--|
| `1.1-archspec/contents.html` | Whole | 86 topics numbered `2.0`, `2.1`; links to a page and no place on it |
| `1.1-archspec/ditaintro.html`, `terminology.html` | Whole | Topics that don't print their number; topics in another; a list of the topics below |
| `1.1-langspec/contents.html` | The title page without the committee and the status, and 15 of 340 lines | `2.01` to `2.11` under `2.0`; `25.10.01.01` |
| `1.1-langspec/langref/steps.html` | Whole | Parts without ids, and one with |
| `1.2/contents.html` | The title page without the committee and the status, and 8 of 742 lines | "Appendix A" before a link |
| `1.2/` topics | Whole, with fewer names and links in their lists | A number in the heading; "Appendix A Acknowledgments"; the foot of a page without markup |
| `1.3-part1/contents.html` | The title page without the committee and the status, and 36 of 480 lines | Two topics with the id `terminology`; more topics than a caller can wait for |
| `1.3-part1/` topics | Whole, with fewer links in two lists | Parts addressed `dlentry__example`; a note; a file whose name isn't the id of its topic |
| `rows.html` | 3 rows of `https://www.oasis-open.org/standards/` | DITA 1.1, 1.2, and 1.3 |

## `oasis/docbook/`: OASIS's specifications made from DocBook

From `https://docs.oasis-open.org/`, at the addresses below. Copyright © OASIS Open. All Rights Reserved. Whole elements are cut out: other sections and their lines in the contents, the people with an e-mail address, other addresses of the document, and most of the notices.

| File | Origin | Excerpt | What it shows |
|:--|:--|:--|:--|
| `ubl-2.1.html` | `ubl/os-UBL-2.1/UBL-2.1.html` | The title page, the contents, and §§ 1 to 1.2, 2 to 2.1.1, 4 to 4.2, 4.4, A, and A.2 | Rules in a `blockquote`, one of them two paragraphs; the date as a heading; notes; a figure; "Appendix A" |
| `xliff-core-2.1.html` | `xliff/xliff-core/v2.1/os/xliff-core-v2.1-os.html` | The title page, the contents, and parts of §§ 1, 2, 4.7, 5.9, and B | A page that never closes one of its sections; warnings and an example; boxes in definitions; two terms for one description; a heading without words; a list in a list |
| `docbook-4.5.html` | `docbook/specs/docbook-4.5-spec.html` | Whole, with 2 of 13 members of the committee | A page that went through HTML Tidy; "1." with a no-break space; "References" after the last appendix |

## `pdf/untagged/`: pages of PDFs that are read by their layout

Cut with `cut-pdf.py`. The `.txt` beside each file has the words of its pages as `pdftotext -layout` prints them, or `pdftotext -raw` for DITA, whose list is in two columns. OASIS's files are from `https://docs.oasis-open.org/`, Copyright © OASIS Open, All Rights Reserved, and WebCGM is also Copyright © W3C. NIST's are from `https://nvlpubs.nist.gov/`, and are works of the US government in the public domain.

| File | From | Pages | What it shows |
|:--|:--|:--|:--|
| `webcgm-2.0.pdf` | WebCGM 2.0 | 5, 30, 73, 74 | Bullets that are letters of a font of ornaments; a line of text that runs into the footer |
| `wss-soap-1.0.pdf` | WS-Security 1.0, SOAP Message Security | 56 | A copyright line right below a paragraph |
| `edxl-de-1.0.pdf` | EDXL-DE 1.0 | 4, 5, 8, 9 | A contents page without line numbers; numbers that begin again on every page; lists in a list |
| `xacml-2.0-hier.pdf` | XACML 2.0, hierarchical profile | 2, 6, 14, 15 | Lines that repeat a heading; names in typewriter letters |
| `xacml-2.0-rbac.pdf` | XACML 2.0, RBAC profile | 7, 8 | A program in a box, without line numbers, with its caption |
| `ws-reliability-1.1.pdf` | WS-Reliability 1.1 | 11 | A drawing with its caption below it |
| `amqp-1.0.pdf` | AMQP 1.0, complete edition | 28, 32, 117, 118, 122 | Exponents; drawings in typewriter letters; a DTD whose lines alone are numbered |
| `dita-1.0-langspec.pdf` | DITA 1.0, language specification | 4 | A contents list in two columns |
| `saml-glossary-2.0.pdf` | SAML 2.0, glossary | 4, 5, 6 | Terms beside their descriptions; a term with two senses |
| `sp800-92.pdf` | NIST SP 800-92 | 15, 21, 22 | Footnotes below the text; items of several lines |
| `ai-rmf-1.0.pdf` | NIST AI 100-1 | 4, 5 | A contents list without leader dots; titles of several lines |

## `pdf/tables/`: pages of PDFs with tables

Cut with `cut-pdf.py`, and with the words of the pages beside them in a `.txt`, as `pdftotext -layout` prints them. All are from `https://docs.oasis-open.org/`, Copyright © OASIS Open, All Rights Reserved, and WebCGM is also Copyright © W3C.

| File | From | Pages | What it shows |
|:--|:--|:--|:--|
| `xacml-2.0-core.pdf` | XACML 2.0, core | 83 to 86 | Tables with a line around every cell, and with no line between their rows |
| `xacml-2.0-core-conformance.pdf` | XACML 2.0, core | 95 to 97 | A table over two pages; a list in a frame; names divided at the end of a line |
| `xacml-2.0-core-drawings.pdf` | XACML 2.0, core | 17, 18 | Drawings of boxes and arrows, which are no tables; without a `.txt` |
| `regrep-rim-3.0.pdf` | ebXML Registry Information Model 3.0 | 18, 19, 26, 33, 34 | Tables that go on without a line above them; `contentVersionInfo` divided by a narrow column |
| `regrep-rim-3.0-divided.pdf` | The same | 40, 41 | The last row of a table alone on a page, with one line below it |
| `regrep-rs-3.0.pdf` | ebXML Registry Services 3.0 | 47 | A table in a cell of another |
| `wsrf-resource-lifetime-1.2.pdf` | WS-ResourceLifetime 1.2 | 28, 29 | A row divided by a page break, with the names of the columns above its rest |
| `wsrf-base-faults-1.2.pdf` | WS-BaseFaults 1.2 | 13, 14 | Names that a page has again and that aren't bold |
| `wss-soap-1.1.pdf` | WS-Security 1.1, SOAP Message Security | 31, 32 | A row divided by a page break, whose rest is in one cell |
| `webcgm-2.1.pdf` | WebCGM 2.1 | 79 | Cells with borders of their own, whose ends are cut at an angle |
| `webcgm-2.1-joined.pdf` | The same | 80, 85 | Texts of two cells that PDF.js gives as one piece |
| `saml-conformance-2.0.pdf` | SAML 2.0, conformance | 6, 7, 9 | Tables without borders, one of them over two pages; cells for several rows |
| `saml-profiles-2.0.pdf` | SAML 2.0, profiles | 15, 52 | A drawing below three bold names; a list in two columns |
| `dita-1.0-langspec.pdf` | DITA 1.0, language specification | 8, 10 | Names in two lines; a heading and a program right below a table |

## `start/`: a stand-in for the network

`preload.mjs` is written for `tests/integration/start.int.test.ts` and is no publisher's text. A server started with it finds one page, `commonmark/index.html` at `https://spec.commonmark.org/`. Every other request is printed and never answered.

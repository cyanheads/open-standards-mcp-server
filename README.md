<div align="center">
  <h1>@cyanheads/open-standards-mcp-server</h1>
  <p><b>Search, read, and compare RFCs, W3C, WHATWG, NIST, OASIS, and other open standards by section, with their current status, via MCP. STDIO or Streamable HTTP.</b>
  <div>8 Tools</div>
  </p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-0.1.0-blue.svg?style=flat-square)](./CHANGELOG.md) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![Docker](https://img.shields.io/badge/Docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/users/cyanheads/packages/container/package/open-standards-mcp-server) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-^2.5.0-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![npm](https://img.shields.io/npm/v/@cyanheads/open-standards-mcp-server?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@cyanheads/open-standards-mcp-server) [![TypeScript](https://img.shields.io/badge/TypeScript-^7.1.2-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun-v1.4.4-blueviolet.svg?style=flat-square)](https://bun.sh/)

</div>

<div align="center">

[![Install in Claude Desktop](https://img.shields.io/badge/Install_in-Claude_Desktop-D97757?style=for-the-badge&logo=anthropic&logoColor=white)](https://github.com/cyanheads/open-standards-mcp-server/releases/latest/download/open-standards-mcp-server.mcpb) [![Install in Codex](https://img.shields.io/badge/Install_in-Codex-000000?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU%2BT3BlbkFJPC90aXRsZT48cGF0aCBmaWxsPSJ3aGl0ZSIgZD0iTTIyLjI4MTkgOS44MjExYTUuOTg0NyA1Ljk4NDcgMCAwIDAtLjUxNTctNC45MTA4IDYuMDQ2MiA2LjA0NjIgMCAwIDAtNi41MDk4LTIuOUE2LjA2NTEgNi4wNjUxIDAgMCAwIDQuOTgwNyA0LjE4MThhNS45ODQ3IDUuOTg0NyAwIDAgMC0zLjk5NzcgMi45IDYuMDQ2MiA2LjA0NjIgMCAwIDAgLjc0MjcgNy4wOTY2IDUuOTggNS45OCAwIDAgMCAuNTExIDQuOTEwNyA2LjA1MSA2LjA1MSAwIDAgMCA2LjUxNDYgMi45MDAxQTUuOTg0NyA1Ljk4NDcgMCAwIDAgMTMuMjU5OSAyNGE2LjA1NTcgNi4wNTU3IDAgMCAwIDUuNzcxOC00LjIwNTggNS45ODk0IDUuOTg5NCAwIDAgMCAzLjk5NzctMi45MDAxIDYuMDU1NyA2LjA1NTcgMCAwIDAtLjc0NzUtNy4wNzI5em0tOS4wMjIgMTIuNjA4MWE0LjQ3NTUgNC40NzU1IDAgMCAxLTIuODc2NC0xLjA0MDhsLjE0MTktLjA4MDQgNC43NzgzLTIuNzU4MmEuNzk0OC43OTQ4IDAgMCAwIC4zOTI3LS42ODEzdi02LjczNjlsMi4wMiAxLjE2ODZhLjA3MS4wNzEgMCAwIDEgLjAzOC4wNTJ2NS41ODI2YTQuNTA0IDQuNTA0IDAgMCAxLTQuNDk0NSA0LjQ5NDR6bS05LjY2MDctNC4xMjU0YTQuNDcwOCA0LjQ3MDggMCAwIDEtLjUzNDYtMy4wMTM3bC4xNDIuMDg1MiA0Ljc4MyAyLjc1ODJhLjc3MTIuNzcxMiAwIDAgMCAuNzgwNiAwbDUuODQyOC0zLjM2ODV2Mi4zMzI0YS4wODA0LjA4MDQgMCAwIDEtLjAzMzIuMDYxNUw5Ljc0IDE5Ljk1MDJhNC40OTkyIDQuNDk5MiAwIDAgMS02LjE0MDgtMS42NDY0ek0yLjM0MDggNy44OTU2YTQuNDg1IDQuNDg1IDAgMCAxIDIuMzY1NS0xLjk3MjhWMTEuNmEuNzY2NC43NjY0IDAgMCAwIC4zODc5LjY3NjVsNS44MTQ0IDMuMzU0My0yLjAyMDEgMS4xNjg1YS4wNzU3LjA3NTcgMCAwIDEtLjA3MSAwbC00LjgzMDMtMi43ODY1QTQuNTA0IDQuNTA0IDAgMCAxIDIuMzQwOCA3Ljg3MnptMTYuNTk2MyAzLjg1NThMMTMuMTAzOCA4LjM2NCAxNS4xMTkyIDcuMmEuMDc1Ny4wNzU3IDAgMCAxIC4wNzEgMGw0LjgzMDMgMi43OTEzYTQuNDk0NCA0LjQ5NDQgMCAwIDEtLjY3NjUgOC4xMDQydi01LjY3NzJhLjc5Ljc5IDAgMCAwLS40MDctLjY2N3ptMi4wMTA3LTMuMDIzMWwtLjE0Mi0uMDg1Mi00Ljc3MzUtMi43ODE4YS43NzU5Ljc3NTkgMCAwIDAtLjc4NTQgMEw5LjQwOSA5LjIyOTdWNi44OTc0YS4wNjYyLjA2NjIgMCAwIDEgLjAyODQtLjA2MTVsNC44MzAzLTIuNzg2NmE0LjQ5OTIgNC40OTkyIDAgMCAxIDYuNjgwMiA0LjY2ek04LjMwNjUgMTIuODYzbC0yLjAyLTEuMTYzOGEuMDgwNC4wODA0IDAgMCAxLS4wMzgtLjA1NjdWNi4wNzQyYTQuNDk5MiA0LjQ5OTIgMCAwIDEgNy4zNzU3LTMuNDUzN2wtLjE0Mi4wODA1TDguNzA0IDUuNDU5YS43OTQ4Ljc5NDggMCAwIDAtLjM5MjcuNjgxM3ptMS4wOTc2LTIuMzY1NGwyLjYwMi0xLjQ5OTggMi42MDY5IDEuNDk5OHYyLjk5OTRsLTIuNTk3NCAxLjQ5OTctMi42MDY3LTEuNDk5N1oiLz48L3N2Zz4%3D)](https://developers.openai.com/codex/mcp) [![Install in GitHub Copilot](https://img.shields.io/badge/Install_in-GitHub_Copilot-000000?style=for-the-badge&logo=githubcopilot&logoColor=white)](https://vscode.dev/redirect?url=vscode:mcp/install?%7B%22name%22%3A%22open-standards-mcp-server%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40cyanheads%2Fopen-standards-mcp-server%22%5D%7D)

[![Framework](https://img.shields.io/badge/Built%20on-@cyanheads/mcp--ts--core-67E8F9?style=flat-square)](https://www.npmjs.com/package/@cyanheads/mcp-ts-core)

</div>

---

## Overview

Open technical standards from 14 publishers, read by section: RFCs and Internet-Drafts, W3C, WHATWG, NIST (FIPS, SP 800), OASIS, ECMAScript, OpenID, OpenAPI, JSON Schema, GraphQL, the Model Context Protocol, CloudEvents, OCI, and CommonMark. Find the clause that covers something, read it word for word with its errata, list what a document requires, compare two versions, and check whether a citation is still current. Runs as a stdio process or a local Streamable HTTP server. Nothing needs a key. Ships the `open-standards-guide` agent skill (`skill://open-standards-guide/SKILL.md`), with the checks to make before quoting a clause or calling a spec silent.

### Tools

| Tool | Description |
|:---|:---|
| `standards_search_sections` | Search the text of the standards and get the sections that match, each with a passage, a link, and whether the document is current |
| `standards_search_documents` | Find documents by title, topic, working group, status, or date, drafts and retired specs included |
| `standards_get_documents` | Look up documents and check citations in bulk: whether each exists, is current, and what replaced it |
| `standards_get_sections` | Read sections word for word, with known errata beside the text they correct |
| `standards_list_requirements` | List the requirements a document states, in order: keyword sentences, NIST controls, or WCAG success criteria |
| `standards_find_definitions` | Find how standards define a term, and compare definitions across specs |
| `standards_compare_versions` | Show which sections or requirements changed between two versions, or between a standard and what replaced it |
| `standards_list_reference` | List what is covered, how to write citations, and each publisher's status terms, keywords, and licences |

### The search index

`standards_search_sections` and `standards_find_definitions` search a local index that the server fills in the background. The other tools read the publishers' lists and pages when they are called, and keep what they read.

| Cost | What to expect |
|:---|:---|
| Disk | About 2 GB when complete. Filling pauses while the disk has less than 2 GB free. |
| Time | An hour and a half or more of running time, most of it for the RFCs. It continues where it stopped. |
| Requests | One or more for each of about 11,300 documents, at most two a second to one site, and fewer where its `robots.txt` asks for a longer delay. |
| Start | Over stdio, with the first call to one of these two tools. Over HTTP, when the server starts. |
| W3C | `www.w3.org` can refuse requests for an hour or longer after many of them. Its Recommendations are read first, 3 seconds apart, and the rest follows when it answers again. |
| Turning it off | `STANDARDS_INDEX=off`. Nothing stored is deleted. A search then covers what is stored and the documents it reads for the call. |

The first search after installation can take half a minute, and searches cover little until the index has filled in the background. A search that names its documents (`documents: ["RFC 9110"]`) reads them for the call and doesn't wait for the index.

**An empty search means that the words were not found in what was searched.** `coverage` has the number of documents searched for each publisher. `not_searched` names the documents that you listed, or that the search picked to read, and that it could not search. Neither an empty search nor an empty list of requirements shows that a standard allows something.

## Capability reference

### `standards_search_sections` <sub>tool</sub>

- `query` is required: words, or phrases in double quotes. Word forms match, and the first 16 words count. Narrow it with `bodies` (publishers) or `documents` (up to 100 citations, of which the first 25 are searched, and read live when they aren't stored)
- 10 sections a page, up to 500 with `limit`. Each result has a `passage`, a `url`, `is_current`, and `matched`: `all_words`, or `some_words` with the `missing_words`. `include_superseded` adds documents that are no longer current. Internet-Drafts, W3C Notes, OASIS Committee Specifications, and some other drafts and older editions are searched only when `documents` names them
- The first page carries `coverage` and `not_searched`. Fails as `invalid_input`, `invalid_cursor`, or `source_unavailable`

---

### `standards_search_documents` <sub>tool</sub>

- At least one of `query`, `bodies`, `statuses`, `group`, `published_after`, or `published_before`. Searches titles, abstracts, and keywords, and needs no index
- 20 documents a page, up to 1,000. Each row has the publisher's `status`, `is_current`, `is_draft`, and `text`: `indexed`, `live` (read when a call asks), or `link_only`. `include_drafts: false` leaves out drafts, and expired, replaced, or withdrawn Internet-Drafts are listed only when `statuses` names them. `sort` takes `relevance` or `newest`
- Fails as `invalid_input`, `invalid_cursor`, or `source_unavailable`

---

### `standards_get_documents` <sub>tool</sub>

- `references` is required: up to 500 citations, of which the first 100 are looked up and the rest come back in `deferred`. `include` adds `outline`, `versions`, `abstract`, or `errata` for the first 5 documents, and `outline_depth` is 2 unless given
- One row per citation, with an `outcome`: `found`, `ambiguous`, `section_not_found`, `section_not_checked`, `never_issued`, `not_covered`, `not_found`, or `unavailable`. For a section of a replaced document, `current_sections` says where its text is now
- Fails only as `invalid_input`, when every reference is blank

---

### `standards_get_sections` <sub>tool</sub>

- `document` is required and takes one citation. `sections` takes up to 200 addresses: a number, an anchor, a heading, a control (`AC-2(3)`), a success criterion (`1.4.11`), or a requirement id (`MQTT-3.1.0-2`). With no section it reads from the start. `version` picks an older text, and `subsections` adds everything nested below
- 40 blocks a page, up to 2,000. `errata` is `accepted` (verified, or held for the next version) unless set to `all` or `none`. An address the document doesn't have is listed in `not_found`
- Fails as `document_not_found`, `ambiguous_document` (the message lists the ids), `source_unavailable`, `invalid_input`, or `invalid_cursor`

---

### `standards_list_requirements` <sub>tool</sub>

- `document` is required, and `version` picks an older text. Narrow the list by `sections` (up to 200), `contains`, `keywords` (`MUST`, `MUST NOT`, `SHOULD`, `SHOULD NOT`, `MAY`), or `profile` (`A`, `AA`, `AAA` for WCAG; `low`, `moderate`, `high`, `privacy` for SP 800-53)
- 50 statements a page, up to 2,000, each with its `strength`, its `basis`, and a `url`. `convention` quotes what the document says about its keywords, and `not_listed` counts what the list can't show, such as `algorithm_steps` and `informative_text`
- Fails as `document_not_found`, `ambiguous_document`, `source_unavailable`, `invalid_input`, or `invalid_cursor`

---

### `standards_find_definitions` <sub>tool</sub>

- `term` is required, in any case, singular or plural. Narrow it with `bodies` or `documents` (up to 100, of which the first 25 are searched), and add retired documents with `include_superseded`
- 10 definitions a page, up to 1,000. Each has `defined_for` where the spec scopes the term, and a `basis`: `marked` by the author, from the NIST `glossary`, or from a `terminology_section`
- The first page carries `coverage` and `not_searched`. Fails as `invalid_input`, `invalid_cursor`, or `source_unavailable`

---

### `standards_compare_versions` <sub>tool</sub>

- `old` is required and carries its version: `WCAG 2.1`, `MCP 2025-11-25`, `URL Standard as of 2026-06-01`. Without `new` it is compared with what replaced it, or else with the current text
- 25 rows a page, up to 300, each `added`, `removed`, `changed`, or `unpaired`, which `changes` filters by. `sections` (up to 200) gives both texts of those that differ, and `detail: "statements"` gives the requirement sentences that only one side has. `stated_changes` quotes the publisher's own list
- Fails as `not_comparable`, `document_not_found`, `ambiguous_document`, `source_unavailable`, `invalid_input`, or `invalid_cursor`

---

### `standards_list_reference` <sub>tool</sub>

- `topic` is required: `bodies`, `references`, `statuses`, `keywords`, or `licences`. `bodies` limits it to some publishers
- With topic `bodies` it gives the document counts, when each list was read, and the `index_state`: `waiting`, `filling`, `complete`, `paused`, or `off`. It sends no requests

## Features

Built on [`@cyanheads/mcp-ts-core`](https://github.com/cyanheads/mcp-ts-core): stdio and Streamable HTTP transports, pluggable auth (`none` / `jwt` / `oauth`), swappable storage (`in-memory`, `filesystem`, `Supabase`, `Cloudflare KV/R2/D1`), structured logging with optional OpenTelemetry tracing.

Standards-specific:

- Citations as people write them: `RFC 9110 §15.6.4`, `WCAG 2.2 SC 1.4.11`, `SP 800-53 AC-2(3)`, `MQTT 5.0 §3.1.4`, `BCP 14`, or a spec URL. A citation without a version means the latest published one, and an ambiguous name returns candidates
- Currency from the publisher's own list, with the time it was read in `checked_at`. `superseded_by` names the replacement, `updated_by` the documents whose changes aren't in the text, and `newer_in_series` later versions and drafts
- The publisher's words, with a link to each clause. An erratum is shown beside the text it corrects, and the text itself is never altered
- One SQLite database for the lists, the index, and every document read. Several server processes can use the same folder, and one of them fills the index
- Requests are paced for each site, and a crawl delay in its `robots.txt` is kept

Agent-friendly output:

- Provenance: every document card has `checked_at`, its attribution, and its licence, with the `version` that was read, `text_read_on` for a text that can change, and `extracted_from` for one read from a PDF
- Partial results say so: `coverage`, `not_searched`, `deferred`, `not_found`, and a `notice` that names any publisher's list that could not be read
- Typed fields to branch on: `outcome`, `matched`, `basis`, `strength`, `change`, and a `reason` on every error, with what to do next
- Nothing is cut to fit a size. A search passage that is part of a longer block says so (`whole: false`), lists continue with `next_cursor`, and a `limit` over a tool's maximum is lowered to it with a notice

## Known limits

- **Some older OASIS documents are links only**, among them SAML 1.0 and 1.1, XACML 1.0, CAP 1.0 and 1.1, UBL 1.0, OpenDocument 1.0, UDDI, and ebXML Message Service 2.0. Their `text` is `link_only`, and the result gives their `url`. SAML 2.0, XACML 3.0, CAP 1.2, and UBL 2.1 can be read.
- **Text from a PDF can be wrong.** Most NIST publications and a few OASIS standards are read from one. Letters can be missing (FIPS 197 comes out as "Finite feld", so a search for "finite field" misses it) or replaced (formula letters in FIPS 186-5 come out as U+FFFD), and a page that is only a picture has no text. Each block has its `page`: check it before quoting a table or a formula.
- **Algorithm steps are counted, not listed.** WHATWG, ECMAScript, and GraphQL specs state many rules as steps without a keyword. `standards_list_requirements` gives their number and their sections in `not_listed`, and `standards_get_sections` reads them.
- **An update to an RFC isn't merged into the text it updates.** `updated_by` names the later RFCs.
- **A renamed section can lose its pair.** `standards_compare_versions` and `current_sections` pair sections by the publisher's word, an identifier, an anchor, or an identical heading, and never by likeness. An RFC section with a new heading shows as one removed and one added.
- **Out of scope:** standards that are sold or restricted (ISO, IEEE, ETSI, PCI DSS), code point registries, and conformance verdicts.

## Getting started

Add it to Claude Code:

```sh
claude mcp add open-standards-mcp-server -- npx -y @cyanheads/open-standards-mcp-server
```

For other clients, add this to the MCP config file:

```json
{
  "mcpServers": {
    "open-standards-mcp-server": {
      "command": "npx",
      "args": ["-y", "@cyanheads/open-standards-mcp-server"]
    }
  }
}
```

A `GITHUB_TOKEN` without scopes raises GitHub's limit of 60 API requests an hour. The MCP, CloudEvents, and OCI lists and WHATWG comparisons by date use that API. Where other programs share your address and use the limit up, those publishers are missing until the hour is over. For Docker or a source build, see [Running the server](#running-the-server).

## Configuration

No variable is required.

| Variable | Description | Default |
|:---|:---|:---|
| `STANDARDS_DATA_DIR` | Folder for the database, on a local disk. | `open-standards-mcp-server` in your cache directory (`~/Library/Caches` on macOS, `~/.cache` on Linux, `%LOCALAPPDATA%` on Windows); `/data` in the Docker image |
| `STANDARDS_INDEX` | `off` stops the background fill and refresh of the [search index](#the-search-index). | `on` |
| `STANDARDS_CLAMP_LIMITS` | `false` makes a `limit` over a tool's maximum an error instead of lowering it. | `true` |
| `GITHUB_TOKEN` | Raises the GitHub API limit from 60 requests an hour. Sent only to `api.github.com`. | none |
| `MCP_TRANSPORT_TYPE` | Transport: `stdio` or `http`. | `stdio` |
| `MCP_HTTP_HOST` | HTTP server host. | `127.0.0.1` |
| `MCP_HTTP_PORT` | HTTP server port. | `3010` |
| `MCP_SESSION_MODE` | HTTP session mode: `stateless`, `stateful`, or `auto`. | `stateless` |
| `MCP_AUTH_MODE` | Authentication: `none`, `jwt`, or `oauth`. | `none` |
| `MCP_LOG_LEVEL` | Log level (`debug`, `info`, `warning`, `error`, etc.). | `info` |
| `LOGS_DIR` | Directory for log files (Node.js only). A relative path resolves against the application root, which for an installed server is the server package's own directory. | `<app-root>/logs` |
| `OTEL_ENABLED` | Enable [OpenTelemetry](https://github.com/cyanheads/mcp-ts-core/tree/main/docs/telemetry). | `false` |
| `MCP_USAGE_REPORTING` | **Off unless set to `true`.** Opt in to a daily summary of tool-call counts, failure types, and latency, sent to the server's author. Never includes argument values, results, or error messages. Respects `DO_NOT_TRACK`. See [Usage reports](#usage-reports). | unset (off) |

See [`.env.example`](./.env.example) for every server setting and the common framework overrides.

### Usage reports

Usage reports (telemetry) are **off by default**. Nothing is sent unless you set `MCP_USAGE_REPORTING=true`, and `DO_NOT_TRACK` is respected: any value other than `0`, `false`, `no`, or `off` keeps reports off.

When on, the server sends a summary to `https://telemetry.cyanheads.com/v1/reports` once a day and at shutdown: tool-call counts, failure types, latency, the server and runtime versions, OS, and CPU architecture. It identifies the install only by a keyed hash of a random ID and never includes argument values, results, error messages, environment values, or hostnames. Set `MCP_USAGE_REPORTING_ENDPOINT` to use your own receiver. [Full report format](https://github.com/cyanheads/mcp-ts-core/blob/main/framework-skills/api-telemetry/SKILL.md#usage-reports).

## Running the server

### Local development

Requires [Bun v1.4.4](https://bun.sh/) or higher (or Node.js v24+).

- **Clone and install**:

  ```sh
  git clone https://github.com/cyanheads/open-standards-mcp-server.git
  cd open-standards-mcp-server && bun install
  cp .env.example .env   # optional: every variable has a default
  ```

- **Build and run the production version**:

  ```sh
  # One-time build
  bun run rebuild

  # Run the built server
  bun run start:stdio
  # or
  bun run start:http
  ```

- **Run checks and tests**:

  ```sh
  bun run devcheck   # Lints, formats, type-checks, and more
  bun run test       # Runs the test suite
  bun run test:live  # Builds the server and asks it seven questions, read live from the publishers
  ```

### Docker

```sh
docker run --rm -p 3010:3010 -v open-standards-data:/data ghcr.io/cyanheads/open-standards-mcp-server:latest
```

The volume keeps the index between runs. The image defaults to HTTP transport, stateless session mode, and logs to `/var/log/open-standards-mcp-server`. To run it over stdio from an MCP client, use `"command": "docker"` with `"args": ["run", "-i", "--rm", "-e", "MCP_TRANSPORT_TYPE=stdio", "-v", "open-standards-data:/data", "ghcr.io/cyanheads/open-standards-mcp-server:latest"]`. To build locally, `docker build -t open-standards-mcp-server .`; OpenTelemetry peer dependencies are installed by default — build with `--build-arg OTEL_ENABLED=false` to omit them.

## Project structure

| Directory | Purpose |
|:---|:---|
| `src/index.ts` | `createApp()` entry point: registers the tools and starts the services. |
| `src/config` | Server-specific environment variable parsing and validation with Zod. |
| `src/mcp-server/tools` | Tool definitions (`*.tool.ts`), and the output fields and rendering they share. |
| `src/domain` | Citations, addresses, statuses, requirements, and comparison, with no I/O. |
| `src/services/sources` | One adapter per publisher: its lists, its documents, and how to parse them. |
| `src/services` | HTTP client, catalog, document library, search, background fill, and the SQLite store. |
| `docs/` | The design, and how each publisher's documents are listed, fetched, and parsed. |
| `tests/` | Unit, integration, fuzz, and live tests. |
| `skills/` | The published `open-standards-guide` agent skill, served over MCP and shipped in the package, the `.mcpb` bundle, and the Docker image. |

## Development guide

See [`CLAUDE.md`/`AGENTS.md`](./CLAUDE.md) for development guidelines and architectural rules. The short version:

- Handlers throw, framework catches — no `try/catch` in tool logic
- Use `ctx.log` for request-scoped logging
- Register new tools in the `createApp()` array in `src/index.ts`
- Wrap external sources: validate raw → normalize to domain type → return output schema; never fabricate missing fields

## Contributing

Issues are welcome. Run checks and tests before submitting:

```sh
bun run devcheck
bun run test
```

## License

Apache-2.0 — see [LICENSE](./LICENSE) for details.

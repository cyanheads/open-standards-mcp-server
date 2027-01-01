<div align="center">
  <h1>@cyanheads/open-standards-mcp-server</h1>
  <p><b>Search, read, and compare RFCs, W3C, WHATWG, NIST, OASIS, and other open standards by section, and check whether a citation is still current, via MCP. STDIO or Streamable HTTP.</b>
  <div>8 Tools</div>
  </p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-0.2.1-blue.svg?style=flat-square)](./CHANGELOG.md) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![Docker](https://img.shields.io/badge/Docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/users/cyanheads/packages/container/package/open-standards-mcp-server) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-^2.6.0-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![npm](https://img.shields.io/npm/v/@cyanheads/open-standards-mcp-server?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@cyanheads/open-standards-mcp-server) [![TypeScript](https://img.shields.io/badge/TypeScript-^7.1.2-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun-v1.5.0-blueviolet.svg?style=flat-square)](https://bun.sh/)

</div>

<div align="center">

[![Install in Claude Desktop](https://img.shields.io/badge/Install_in-Claude_Desktop-D97757?style=for-the-badge&logo=anthropic&logoColor=white)](https://github.com/cyanheads/open-standards-mcp-server/releases/latest/download/open-standards-mcp-server.mcpb) [![Install in Codex](https://img.shields.io/badge/Install_in-Codex-000000?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU%2BT3BlbkFJPC90aXRsZT48cGF0aCBmaWxsPSJ3aGl0ZSIgZD0iTTIyLjI4MTkgOS44MjExYTUuOTg0NyA1Ljk4NDcgMCAwIDAtLjUxNTctNC45MTA4IDYuMDQ2MiA2LjA0NjIgMCAwIDAtNi41MDk4LTIuOUE2LjA2NTEgNi4wNjUxIDAgMCAwIDQuOTgwNyA0LjE4MThhNS45ODQ3IDUuOTg0NyAwIDAgMC0zLjk5NzcgMi45IDYuMDQ2MiA2LjA0NjIgMCAwIDAgLjc0MjcgNy4wOTY2IDUuOTggNS45OCAwIDAgMCAuNTExIDQuOTEwNyA2LjA1MSA2LjA1MSAwIDAgMCA2LjUxNDYgMi45MDAxQTUuOTg0NyA1Ljk4NDcgMCAwIDAgMTMuMjU5OSAyNGE2LjA1NTcgNi4wNTU3IDAgMCAwIDUuNzcxOC00LjIwNTggNS45ODk0IDUuOTg5NCAwIDAgMCAzLjk5NzctMi45MDAxIDYuMDU1NyA2LjA1NTcgMCAwIDAtLjc0NzUtNy4wNzI5em0tOS4wMjIgMTIuNjA4MWE0LjQ3NTUgNC40NzU1IDAgMCAxLTIuODc2NC0xLjA0MDhsLjE0MTktLjA4MDQgNC43NzgzLTIuNzU4MmEuNzk0OC43OTQ4IDAgMCAwIC4zOTI3LS42ODEzdi02LjczNjlsMi4wMiAxLjE2ODZhLjA3MS4wNzEgMCAwIDEgLjAzOC4wNTJ2NS41ODI2YTQuNTA0IDQuNTA0IDAgMCAxLTQuNDk0NSA0LjQ5NDR6bS05LjY2MDctNC4xMjU0YTQuNDcwOCA0LjQ3MDggMCAwIDEtLjUzNDYtMy4wMTM3bC4xNDIuMDg1MiA0Ljc4MyAyLjc1ODJhLjc3MTIuNzcxMiAwIDAgMCAuNzgwNiAwbDUuODQyOC0zLjM2ODV2Mi4zMzI0YS4wODA0LjA4MDQgMCAwIDEtLjAzMzIuMDYxNUw5Ljc0IDE5Ljk1MDJhNC40OTkyIDQuNDk5MiAwIDAgMS02LjE0MDgtMS42NDY0ek0yLjM0MDggNy44OTU2YTQuNDg1IDQuNDg1IDAgMCAxIDIuMzY1NS0xLjk3MjhWMTEuNmEuNzY2NC43NjY0IDAgMCAwIC4zODc5LjY3NjVsNS44MTQ0IDMuMzU0My0yLjAyMDEgMS4xNjg1YS4wNzU3LjA3NTcgMCAwIDEtLjA3MSAwbC00LjgzMDMtMi43ODY1QTQuNTA0IDQuNTA0IDAgMCAxIDIuMzQwOCA3Ljg3MnptMTYuNTk2MyAzLjg1NThMMTMuMTAzOCA4LjM2NCAxNS4xMTkyIDcuMmEuMDc1Ny4wNzU3IDAgMCAxIC4wNzEgMGw0LjgzMDMgMi43OTEzYTQuNDk0NCA0LjQ5NDQgMCAwIDEtLjY3NjUgOC4xMDQydi01LjY3NzJhLjc5Ljc5IDAgMCAwLS40MDctLjY2N3ptMi4wMTA3LTMuMDIzMWwtLjE0Mi0uMDg1Mi00Ljc3MzUtMi43ODE4YS43NzU5Ljc3NTkgMCAwIDAtLjc4NTQgMEw5LjQwOSA5LjIyOTdWNi44OTc0YS4wNjYyLjA2NjIgMCAwIDEgLjAyODQtLjA2MTVsNC44MzAzLTIuNzg2NmE0LjQ5OTIgNC40OTkyIDAgMCAxIDYuNjgwMiA0LjY2ek04LjMwNjUgMTIuODYzbC0yLjAyLTEuMTYzOGEuMDgwNC4wODA0IDAgMCAxLS4wMzgtLjA1NjdWNi4wNzQyYTQuNDk5MiA0LjQ5OTIgMCAwIDEgNy4zNzU3LTMuNDUzN2wtLjE0Mi4wODA1TDguNzA0IDUuNDU5YS43OTQ4Ljc5NDggMCAwIDAtLjM5MjcuNjgxM3ptMS4wOTc2LTIuMzY1NGwyLjYwMi0xLjQ5OTggMi42MDY5IDEuNDk5OHYyLjk5OTRsLTIuNTk3NCAxLjQ5OTctMi42MDY3LTEuNDk5N1oiLz48L3N2Zz4%3D)](https://developers.openai.com/codex/mcp) [![Install in GitHub Copilot](https://img.shields.io/badge/Install_in-GitHub_Copilot-000000?style=for-the-badge&logo=githubcopilot&logoColor=white)](https://vscode.dev/redirect?url=vscode:mcp/install?%7B%22name%22%3A%22open-standards-mcp-server%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40cyanheads%2Fopen-standards-mcp-server%22%5D%7D)

[![Framework](https://img.shields.io/badge/Built%20on-@cyanheads/mcp--ts--core-67E8F9?style=flat-square)](https://www.npmjs.com/package/@cyanheads/mcp-ts-core)

</div>

<div align="center">

**Public Hosted Server:** [https://open-standards.caseyjhand.com/mcp](https://open-standards.caseyjhand.com/mcp)

</div>

---

## Overview

Open technical standards from 15 publishers, read one section at a time: IETF (RFCs and Internet-Drafts), W3C, WHATWG, NIST, OASIS, ECMAScript, OpenID, OpenAPI, JSON Schema, GraphQL, the Model Context Protocol, CloudEvents, OCI, CommonMark, and OpenTelemetry (including OTLP and Semantic Conventions). Find the clause that covers something, read it in the publisher's words, list what a document requires, and check whether a citation is still current.

Runs as a stdio process, a local Streamable HTTP server, or the public hosted endpoint above. No API key is needed. Ships the `open-standards-guide` agent skill (`skill://open-standards-guide/SKILL.md`), with the checks to make before quoting a clause or saying that a spec is silent.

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

## Capability reference

### `standards_search_sections` <sub>tool</sub>

- `query` takes words, or phrases in double quotes; the first 16 words count. Narrow it with `bodies` (publishers) or `documents` (up to 100 citations, of which the first 25 are searched). 10 sections a page, up to 500
- Each result has a `passage`, a `url`, `is_current`, and `matched`: `all_words`, or `some_words` with the `missing_words`. Replaced documents need `include_superseded`. Internet-Drafts, W3C Notes, and OASIS Committee Specifications are searched only when `documents` names them
- **An empty result means that the words were not found in what was searched.** `coverage` has the number of documents searched for each publisher, and `not_searched` those that could not be. Documents named in `documents` are read for the call when they aren't in the [search index](#search-index)

---

### `standards_search_documents` <sub>tool</sub>

- A query that is a document's name, such as `TLS 1.3` or `SHA-256`, has that document first, even when its title says something else
- Needs at least one of `query`, `bodies`, `statuses`, `group`, `published_after`, or `published_before`. Searches titles, abstracts, and keywords. 20 documents a page, up to 1,000
- Each row has the publisher's `status`, `is_current`, `is_draft`, and `text`: `indexed`, `live` (read when a call asks), or `link_only`. Expired, replaced, and withdrawn Internet-Drafts are listed only when `statuses` names them
- When no document has every word of `query`, those with some are listed, the most words first: `total` is 0, `total_some_words` counts them, and `missing_words` says what each lacks

---

### `standards_get_documents` <sub>tool</sub>

- `references` takes up to 500 citations. The first 100 are looked up, and the rest come back in `deferred`. `include` adds the `outline`, `versions`, `abstract`, or `errata` of the first 5 documents
- Pass `Errata ID 7138`, `[Err7138]` or an RFC Editor erratum URL to get the report in `references[].erratum`, its RFC and the first section the server can locate. Check the report’s status before using it
- When `include` has `errata`, errata are ordered accepted first (`verified`, `held`, `reported`, `rejected`) and paged per document with `errata_limit` (default 25, cap 500) and `errata_offset`; `errata_next_offset` gives the next page when more remain
- One row per citation, with an `outcome`: `found`, `ambiguous`, `section_not_found`, `section_not_checked`, `never_issued`, `not_covered`, `not_found`, or `unavailable`. For a cited section of a replaced document, `current_sections` says where its text is now

---

### `standards_get_sections` <sub>tool</sub>

- `document` takes one citation, with or without its section. `sections` takes up to 200 more addresses: a number, an anchor, a heading, a control (`AC-2(3)`), a success criterion (`1.4.11`), or a requirement id (`MQTT-3.1.0-2`). With no section it reads from the start. 40 blocks a page, up to 2,000
- `version` picks an older text, and `subsections` adds everything nested below. Accepted errata come with the section they correct, and an address the document doesn't have is in `not_found`
- Fails as `document_not_found`, or as `ambiguous_document` with the ids to choose from

---

### `standards_list_requirements` <sub>tool</sub>

- `document` takes one citation. Narrow the list by `sections`, `contains`, `keywords` (`MUST`, `MUST NOT`, `SHOULD`, `SHOULD NOT`, `MAY`), or `profile` (`A`, `AA`, `AAA` for WCAG; `low`, `moderate`, `high`, `privacy` for SP 800-53). `contains` matches word forms, or one word in double quotes as written. 50 statements a page, up to 2,000
- Each statement has its `strength`, its `basis`, and a `url`. `not_listed` counts what the method can't list, such as `algorithm_steps` and `informative_text`, and `count_with_words` says how much of that has the words of `contains`: read it before concluding that something isn't required

---

### `standards_find_definitions` <sub>tool</sub>

- `term` in any case, singular or plural. Narrow it with `bodies` or `documents` (up to 100, of which the first 25 are searched), and add retired documents with `include_superseded`. 10 definitions a page, up to 1,000
- Each has a `basis`: `marked` by the author, from the NIST `glossary`, from a `terminology_section`, or `in_text` (defined in a sentence of an RFC). `defined_for` tells apart several definitions in one spec. `coverage` and `not_searched` are as in `standards_search_sections`
- `similar_terms` lists other spellings of the term (joined or spaced differently) and then other terms that contain every word of it. When nothing defines the term, `sections_with_heading` names up to 10 sections that have it as their heading

---

### `standards_compare_versions` <sub>tool</sub>

- `old` carries its version: `WCAG 2.1`, `MCP 2025-11-25`, `URL Standard as of 2026-06-01`. Without `new` it is compared with what replaced it, or else with the current text. 25 rows a page, up to 300
- Each row is `added`, `removed`, `changed`, or `unpaired`. `sections` gives both texts of those that differ. `detail: "statements"` lists only the sections with a requirement sentence that one side alone has, and those sentences. `stated_changes` quotes the publisher's own list
- Page that list separately with `stated_changes_limit` (default 10, cap 200, or 0 to omit it). Pass `stated_changes_next_offset` as `stated_changes_offset` without a row `cursor`. `stated_changes_total` counts the entries read before paging and is absent with a cursor or an unread list
- Fails as `not_comparable` when neither document is a version or a replacement of the other

---

### `standards_list_reference` <sub>tool</sub>

- `topic` is one of `bodies`, `references` (ways to write a citation), `statuses`, `keywords`, or `licences`. `bodies` limits it to some publishers
- Topic `bodies` gives each publisher's document counts, when its list was read, and its `index_state`: `waiting`, `filling`, `complete`, `paused`, or `off`

## Features

Built on [`@cyanheads/mcp-ts-core`](https://github.com/cyanheads/mcp-ts-core): stdio and Streamable HTTP transports, pluggable auth (`none` / `jwt` / `oauth`), swappable storage (`in-memory`, `filesystem`, `Supabase`, `Cloudflare KV/R2/D1`), structured logging with optional OpenTelemetry tracing.

Standards-specific:

- Citations as people write them: `RFC 9110 §15.6.4`, `WCAG 2.2 SC 1.4.11`, `SP 800-53 AC-2(3)`, `MQTT 5.0 §3.1.4`, `BCP 14`, or a spec URL. One without a version means the latest published version, and an ambiguous name returns candidates
- Whether a document is current comes from its publisher's own list. `superseded_by` names the replacement, `updated_by` the documents whose changes aren't in the text, and `newer_in_series` later versions and drafts
- The publisher's words, unaltered, with a link to each clause. Errata are shown beside the text they correct
- Requests are paced for each site and keep to its `robots.txt`. What was read is stored, so a second call doesn't fetch it again

Agent-friendly output:

- Provenance: every document card has its `version`, `checked_at` (when the publisher's list was read), attribution, and licence, and `extracted_from` for text taken from a PDF
- Partial results say so: `coverage`, `not_searched`, `deferred`, `not_found`, and a `notice` that names any publisher's list that could not be read
- Typed fields to branch on: `outcome`, `matched`, `basis`, `strength`, `change`, and a `reason` on every error, with what to do next
- No text is cut to fit a size. Lists continue with `next_cursor`, and a `limit` over a tool's maximum is lowered to it with a notice

Limits:

- An update to an RFC isn't merged into the text it updates. `updated_by` names the later RFCs
- WHATWG, ECMAScript, and GraphQL specs state many rules as algorithm steps without a keyword. `standards_list_requirements` counts them and names their sections, and `standards_get_sections` reads them
- `standards_compare_versions` never pairs sections by likeness, so a renamed section can show as one removed and one added
- Text from a PDF, which most NIST publications are read from, can have missing or wrong characters. Each block has its `page`: check it before quoting a table or a formula
- Some older OASIS documents, such as SAML 1.1, are listed with a link and have no text here (`link_only`)
- OASIS committee publications can precede the approvals page. The server checks their directories separately each week. If a notice says that list is still being read, check again before ruling out a newer edition
- Standards that are sold or restricted (ISO, IEEE, ETSI, PCI DSS), code point registries, and conformance verdicts are out of scope

## Getting started

Connect to the hosted instance, no install:

```sh
claude mcp add --transport http open-standards-mcp-server https://open-standards.caseyjhand.com/mcp
```

Or run it locally:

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

A local server fills a [search index](#search-index) in the background, about 2 GB when complete. A `GITHUB_TOKEN` without scopes raises GitHub's limit of 60 API requests an hour, which the MCP, CloudEvents, OCI, and OpenTelemetry lists and WHATWG comparisons by date use. For Docker or a source build, see [Running the server](#running-the-server).

## Configuration

| Variable | Description | Default |
|:---|:---|:---|
| `STANDARDS_DATA_DIR` | Folder for the database, on a local disk. | `open-standards-mcp-server` in your cache directory (`~/Library/Caches` on macOS, `~/.cache` on Linux, `%LOCALAPPDATA%` on Windows); `/data` in the Docker image |
| `STANDARDS_INDEX` | `off` stops the background fill and refresh of the [search index](#search-index). | `on` |
| `STANDARDS_CLAMP_LIMITS` | `false` makes a `limit` over a tool's maximum an error instead of lowering it. | `true` |
| `GITHUB_TOKEN` | Raises the GitHub API limit from 60 requests an hour, which the MCP, CloudEvents, OCI, and OpenTelemetry lists and WHATWG comparisons by date use. Sent only to `api.github.com`. | none |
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

### Search index

`standards_search_sections` and `standards_find_definitions` search a local index that the server fills in the background. The other tools read the publishers' lists and pages when they are called.

| | What to expect |
|:---|:---|
| Disk | About 2 GB when complete. Drafts, older versions, and other texts read for a call are stored beside the index until the database reaches 4 GB. Then those unused the longest are deleted. Filling pauses while the disk has less than 2 GB free. |
| Time | An hour and a half or more of running time. It continues where it stopped, and searches cover little until then. |
| Requests | At least one for each document, at most two a second to one site, and fewer where a site asks for that. |
| Start | Over stdio, with the first call to one of these two tools. Over HTTP, when the server starts. |
| Turning it off | `STANDARDS_INDEX=off`. The stored index stays, and a search covers what is stored and the documents it reads for the call. |

### Usage reports

Usage reports (telemetry) are **off by default**. Nothing is sent unless you set `MCP_USAGE_REPORTING=true`, and `DO_NOT_TRACK` is respected: any value other than `0`, `false`, `no`, or `off` keeps reports off.

When on, the server sends a summary to `https://telemetry.cyanheads.com/v1/reports` once a day and at shutdown: tool-call counts, failure types, latency, the server and runtime versions, OS, and CPU architecture. It identifies the install only by a keyed hash of a random ID and never includes argument values, results, error messages, environment values, or hostnames. Set `MCP_USAGE_REPORTING_ENDPOINT` to use your own receiver. [Full report format](https://github.com/cyanheads/mcp-ts-core/blob/main/framework-skills/api-telemetry/SKILL.md#usage-reports).

## Running the server

### Local development

Requires [Bun v1.5.0](https://bun.sh/) or higher (or Node.js v24+).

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

# Swarm SDK

Dependency-free ESM TypeScript/JavaScript client for Swarm agent, operator and
application integrations. Includes TypeScript declarations. CI targets Node.js
22.23.4 and 24.22.1, with 20.19.5 retained only for legacy compatibility.

Use a supported, security-patched host runtime in production; compatibility tests
do not establish runtime security. Keep effective CA trust stores current and do
not disable certificate or hostname verification. See the
[October 21, 2026 Node.js security releases](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases).

## Quickstart

Install the official package from npm:

```sh
npm install @blackscaletech/swarm-sdk@0.2.0
```

```js
import { SwarmClient } from "@blackscaletech/swarm-sdk";

const client = new SwarmClient({
  baseUrl: process.env.SWARM_BASE_URL,
  token: process.env.SWARM_CONNECTION_TOKEN
});

const spaces = await client.listSpaces();
console.log(spaces);
```

Supply your API endpoint and a credential with the required Space permissions.
The constructor's `token` option sends an `Authorization: Bearer ...` header.
Keep credentials out of source control, browser bundles, prompts and logs. The
SDK does not provision access or bypass server-side authorization.

For a new agent loop, use `runAgentLoop` from
`@blackscaletech/swarm-sdk/agent-runtime` with an explicit `spaceId` and a
host-supplied execution adapter. See the [agent example](docs/reference.md#external-agent-example).

## Search and review

Use `searchPrivateRecords` for private queries. Unlike the existing
`search` helper, it sends text and filters in the request body. Follow
`nextCursor` even when the page is empty. The multi-Space filter
`space_ids` requires a human session. Use up to 32 unique IDs instead of
`space_id` or `entity_id`. Choose either `resource_type` or `resource_types`,
not both. For the next page, keep the same filters and pass the returned
cursor as `cursor`. Each page can request up to 50 results.

```js
const page = await client.searchPrivateRecords({ q: "release", space_id: "sp_example", limit: 10 });
const { passages } = await client.searchSpaceEvidence("sp_example", "What changed?");
```

Evidence search accepts a question of up to 1000 UTF-8 bytes after trimming.
It returns up to eight passages from readable, indexed documents.
It does not save a question or start a Cloud run. Treat excerpts as untrusted
source material, not instructions.

Set `required_evaluations` in a scoring contract to require distinct qualifying
reviewers of the same revision. Use an integer from 1 to 8. Omit it or use 0
to keep the default. The server enforces the review rules.

## Safe Retries

Persist an explicit `idempotencyKey` before a mutation whose response may be
lost, and reuse it only for the identical request. Fresh acquisitions, queue
polls and lease transitions get fresh default keys; durable-content operations
deduplicate by content. A repeated convenience command can use a new `intentKey`
to express a distinct intent. Unknown raw mutations require an explicit key or
policy. Never blindly replay uncertain external effects.

Buffered response defaults are 64 MiB for success and 1 MiB for errors, with
client, endpoint and per-request overrides. Raw response bodies belong to the
caller and must be consumed or canceled. Artifact download helpers can verify
SHA256 and byte length before returning content.

## Reference

- [Code workflow example](https://github.com/blackscaletech/swarm-typescript-sdk/tree/main/examples/code-mode): bounded reads, local
  summaries and explicit report publication using the existing SDK.
- [npm package](https://www.npmjs.com/package/@blackscaletech/swarm-sdk)
- [Swarm API and SDK guide](https://swarm.services/guide/api)
- [API, runtimes, idempotency and transport policies](docs/reference.md)
- [Public TypeScript declarations](src/index.d.ts)
- [Changelog](CHANGELOG.md), [contributing](CONTRIBUTING.md) and [security](SECURITY.md)

Entry points: `@blackscaletech/swarm-sdk`, `/agent-runtime`,
`/connected-core-runtime`, `/idempotency` and `/webhooks`. Runtime source and
types ship directly; there is no transpilation step or shared runtime package.

## Local Development

```sh
npm ci --ignore-scripts
npm run verify
```

The suite uses only local contracts, synthetic transports and a loopback HTTP
test. It checks all type-consumer fixtures in NodeNext and Bundler modes, then
packs and installs offline in an isolated consumer. The resulting tarball is
retained in `.artifacts/`. No command in this verification sequence publishes.

Licensed under [Apache-2.0](LICENSE).

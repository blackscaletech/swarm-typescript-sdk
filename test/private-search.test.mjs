import assert from "node:assert/strict";
import test from "node:test";
import { SwarmClient, buildBootstrapCurrentUserEntityIdempotencyKey as key } from "../src/index.js";
import { normalizeScoringContract } from "../src/input-normalizers.js";

test("private search reads keep the URL clean and preserve sparse pages and source data", async () => {
  const calls = [];
  const evidence = { passages: [{ artifact_id: "art_1", title: "Notes", excerpt: "Untrusted text" }] };
  const client = new SwarmClient({ baseUrl: "https://example.test", fetch: async (url, init) => {
    assert.equal(init.method, "POST");
    assert.equal(init.headers.has("Idempotency-Key"), false);
    calls.push([String(url), JSON.parse(init.body)]);
    return calls.length === 1 ? Response.json([], { headers: { "x-next-cursor": "more", "x-order": "asc" } }) :
      Response.json(evidence);
  } });
  const filters = { q: "private + text", space_id: "sp_1", resource_types: ["artifact"], cursor: "next", limit: 1 };
  const page = await client.searchPrivateRecords(filters);
  assert.deepEqual(page.items, []);
  assert.equal(page.nextCursor, "more");
  assert.equal(page.order, "asc");
  assert.deepEqual(await client.searchSpaceEvidence("sp/1", "Private question?"), evidence);
  assert.deepEqual(calls, [
    ["https://example.test/v1/search", filters],
    ["https://example.test/v1/spaces/sp%2F1/search/evidence", { question: "Private question?" }]
  ]);
});

test("required_evaluations is optional, bounded and participates in automation identity", () => {
  const template = count => ({ name: "Review", launch_template: { name: "L", scoring_contract: { required_evaluations: count } } });
  assert.equal(normalizeScoringContract({}), undefined);
  for (const count of [0, 2, 8]) assert.equal(normalizeScoringContract({ required_evaluations: count }).required_evaluations, count);
  for (const count of [-1, 9, 1.5, true, "2", null]) assert.throws(() => key(template(count)), /required_evaluations/);
  assert.notEqual(key(template(1)), key(template(2)));
});

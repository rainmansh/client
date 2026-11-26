import assert from "node:assert/strict";
import test from "node:test";
import Rainman, { organizationClient } from "./node.ts";

test("the node client sends the secret key", async () => {
  const calls: Array<{ url: string; authorization: string | null; body: unknown }> = [];
  const fetchImpl: typeof fetch = async (url, init) => {
    calls.push({
      url: String(url),
      authorization: new Headers(init?.headers).get("authorization"),
      body: JSON.parse(String(init?.body)),
    });
    return Response.json({
      customerId: "user_1",
      organizationId: null,
      role: null,
      seated: null,
      entitlements: ["seats"],
      access: [{ id: "seats", type: "number", value: 3, expiresAt: null }],
      grants: [],
    });
  };
  const rainman = new Rainman("rm_secret", {
    apiUrl: "http://localhost:9000/api/rainman/",
    fetch: fetchImpl,
    plugins: [organizationClient()],
  });
  const plain = new Rainman("rm_secret", {
    apiUrl: "http://localhost:9000/api/rainman/",
    fetch: fetchImpl,
  });
  const access = await rainman.customers.access("user_1");
  await rainman.grants.create({ customerId: "user_1", entitlementId: "seats", value: 3 });
  await rainman.subscriptions.update({ customerId: "user_1", priceId: "pro_monthly", status: "past_due" });
  await rainman.customers.identify("user_1", { aliasId: "anon_1" });
  await rainman.organizations.members.create({ organizationId: "acme", userId: "user_1", role: "admin" });
  await rainman.organizations.members.reconcile({
    organizationId: "acme",
    members: [{ userId: "user_1", role: "owner" }],
  });
  assert.equal("organizations" in plain, false);
  assert.deepEqual(access.entitlements, ["seats"]);
  assert.deepEqual(
    calls.map((call) => call.url),
    [
      "http://localhost:9000/api/rainman/access",
      "http://localhost:9000/api/rainman/grants",
      "http://localhost:9000/api/rainman/subscriptions",
      "http://localhost:9000/api/rainman/customers/identify",
      "http://localhost:9000/api/rainman/organizations/members",
      "http://localhost:9000/api/rainman/organizations/members/reconcile",
    ],
  );
  assert.equal(calls.every((call) => call.authorization === "Bearer rm_secret"), true);
  assert.deepEqual(calls[1]?.body, { customerId: "user_1", entitlementId: "seats", value: 3 });
});

test("a rejected grant surfaces the API error", async () => {
  const rainman = new Rainman("rm_secret", {
    apiUrl: "http://localhost:9000/api/rainman",
    fetch: async () => Response.json({ error: "Unknown entitlement." }, { status: 400 }),
  });
  await assert.rejects(
    () => rainman.grants.create({ customerId: "user_1", entitlementId: "missing" }),
    /Unknown entitlement/,
  );
});

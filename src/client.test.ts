import assert from "node:assert/strict";
import test from "node:test";
import { createRainmanClient } from "./client.ts";

test("posts a customer register without a member id", async () => {
  const calls: Array<{ url: string; body: unknown }> = [];
  const client = createRainmanClient({
    apiUrl: "http://localhost:9000/api/rainman/",
    fetch: async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return Response.json({
        assignmentId: "asg_1",
        decision: { type: "skip", reason: "No live campaign." },
        entitlements: [],
        products: [],
      });
    },
  });
  await client.register({
    customerId: "user_1",
    placementId: "bandwidth_limit",
    platform: "web",
  });
  assert.deepEqual(calls[0]?.body, {
    customerId: "user_1",
    placementId: "bandwidth_limit",
    platform: "web",
  });
});

test("posts a placement register to the handler mount", async () => {
  const calls: Array<{ url: string; body: unknown }> = [];
  const client = createRainmanClient({
    apiUrl: "http://localhost:9000/api/rainman/",
    fetch: async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return Response.json({
        assignmentId: "asg_1",
        decision: { type: "skip", reason: "No live campaign." },
        entitlements: [],
        products: [],
      });
    },
  });
  const result = await client.register({
    userId: "user_1",
    placementId: "caffeine_limit",
    platform: "ios",
    attributes: { source: "limit" },
    organizationId: "acme",
  });
  assert.equal(result.assignmentId, "asg_1");
  assert.deepEqual(calls[0], {
    url: "http://localhost:9000/api/rainman/register",
    body: {
      userId: "user_1",
      placementId: "caffeine_limit",
      platform: "ios",
      attributes: { source: "limit" },
      organizationId: "acme",
    },
  });
});

test("a purchase reports the assignment with the publishable key", async () => {
  const calls: Array<{ url: string; headers: HeadersInit | undefined }> = [];
  const client = createRainmanClient({
    apiUrl: "http://localhost:9000/api/rainman",
    publishableKey: "rm_pub",
    fetch: async (url, init) => {
      calls.push({ url: String(url), headers: init?.headers });
      return Response.json({
        entitlements: [],
        priceId: "pro_monthly",
        trial: false,
        duplicate: false,
        verified: false,
      });
    },
  });
  const result = await client.purchase({ assignmentId: "asg_1", priceId: "pro_monthly" });
  assert.equal(result.verified, false);
  assert.equal(calls[0]?.url, "http://localhost:9000/api/rainman/purchases");
  assert.equal(new Headers(calls[0]?.headers).get("x-rainman-key"), "rm_pub");
});

test("surfaces the handler error when a purchase is rejected", async () => {
  const client = createRainmanClient({
    apiUrl: "http://localhost:9000/api/rainman",
    fetch: async () =>
      Response.json({ error: "Outside the window." }, { status: 400 }),
  });
  await assert.rejects(
    () => client.purchase({ assignmentId: "asg_1", priceId: "pro_monthly" }),
    /Outside the window/,
  );
});

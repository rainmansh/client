import assert from "node:assert/strict";
import test from "node:test";
import { defaultTokens, definePaywall, type Decision, type Purchasable } from "@rain-man/schema";
import type { RainmanClient } from "./client.ts";
import {
  confirmImpression,
  declinePlacement,
  purchasePlacement,
  registerPlacement,
  restorePlacement,
  type PurchaseController,
} from "./session.ts";

const product: Purchasable = {
  id: "pro_monthly",
  name: "Pro Monthly",
  productId: "pro",
  entitlements: [{ entitlementId: "pro" }],
  active: true,
  price: { amount: 499, currency: "USD", type: "recurring", interval: "month" },
  storeIds: { ios: "caffeine_pro_monthly" },
};

const paywall = definePaywall({
  id: "annual-hero",
  name: "Annual hero",
  status: "ready",
  platforms: ["ios", "android"],
  priceIds: ["pro_monthly"],
  tokens: defaultTokens,
  html: '<button data-rainman-price="pro_monthly">Buy</button>',
});

test("runs feature when the placement does not present a paywall", async () => {
  const seen: string[] = [];
  const result = await registerPlacement({
    client: client({
      type: "holdout",
      campaignId: "feature-gate",
      audienceId: "subscribers",
    }),
    customerId: "user_1",
    platform: "ios",
    placement: "caffeine_limit",
    feature: () => seen.push("feature"),
    handlers: {
      onPresent: () => seen.push("present"),
      onSkip: (reason) => seen.push(reason),
    },
  });
  assert.equal(result.status, "allowed");
  assert.deepEqual(seen, ["Holdout for subscribers.", "feature"]);
});

test("presents the HTML paywall and waits to run feature", async () => {
  const seen: string[] = [];
  const api = client({
    type: "present",
    campaignId: "feature-gate",
    audienceId: "free-users",
    paywall,
    variantIndex: 1,
  });
  const result = await registerPlacement({
    client: api,
    customerId: "user_1",
    platform: "ios",
    placement: "caffeine_limit",
    params: { source: "limit" },
    feature: () => seen.push("feature"),
    handlers: { onPresent: (info) => seen.push(info.paywallId) },
  });
  assert.equal(result.status, "presented");
  assert.deepEqual(seen, ["annual-hero"]);
  assert.equal(api.registered[0]?.attributes?.source, "limit");
  if (result.status !== "presented") return;
  assert.equal(result.placement.info.variantIndex, 1);
  await confirmImpression(api, result.placement);
  await declinePlacement({ client: api, placement: result.placement });
  assert.deepEqual(api.events, ["paywall_presented", "paywall_dismissed"]);
  assert.deepEqual(seen, ["annual-hero"]);
});

test("presents a paywall the app draws", async () => {
  const result = await registerPlacement({
    client: client({
      type: "present",
      campaignId: "feature-gate",
      audienceId: "free-users",
      paywall: { ...paywall, html: undefined, offeringId: "monthly" },
    }),
    customerId: "user_1",
    platform: "ios",
    placement: "caffeine_limit",
  });
  assert.equal(result.status, "presented");
  if (result.status !== "presented") return;
  assert.equal(result.placement.html, undefined);
  assert.equal(result.placement.offeringId, "monthly");
  assert.equal(result.placement.behavior, "blocking");
  assert.equal(result.placement.info.paywallId, "annual-hero");
  assert.deepEqual(
    result.placement.products.map((item) => item.id),
    ["pro_monthly"],
  );
});

test("a non-blocking paywall runs feature on dismiss", async () => {
  const seen: string[] = [];
  const result = await registerPlacement({
    client: client({
      type: "present",
      campaignId: "onboarding",
      audienceId: "new",
      paywall: { ...paywall, behavior: "non-blocking" },
    }),
    customerId: "user_1",
    platform: "ios",
    placement: "onboarding",
    feature: () => seen.push("feature"),
  });
  assert.equal(result.status, "presented");
  if (result.status !== "presented") return;
  await declinePlacement({ client: client({ type: "skip", reason: "unused" }), placement: result.placement });
  assert.deepEqual(seen, ["feature"]);
});

test("attributes a purchase to the impression and then runs feature", async () => {
  const seen: string[] = [];
  const api = client({
    type: "present",
    campaignId: "feature-gate",
    audienceId: "free-users",
    paywall,
  });
  const handlers = {
    onDismiss: (_info: { paywallId: string }, result: { type: string }) =>
      seen.push(result.type),
  };
  const opened = await registerPlacement({
    client: api,
    customerId: "user_1",
    platform: "ios",
    placement: "caffeine_limit",
    feature: () => seen.push("feature"),
    handlers,
  });
  assert.equal(opened.status, "presented");
  if (opened.status !== "presented") return;
  const controller: PurchaseController = {
    purchase: async () => ({ transactionId: "store_1" }),
  };
  const purchased = await purchasePlacement({
    client: api,
    placement: opened.placement,
    priceId: "pro_monthly",
    platform: "ios",
    purchaseController: controller,
    handlers,
  });
  assert.equal(purchased.status, "purchased");
  assert.deepEqual(api.events, ["checkout_started", "purchase:store_1"]);
  assert.deepEqual(seen, ["purchased", "feature"]);
});

test("leaves the paywall up when the store purchase is cancelled", async () => {
  const seen: string[] = [];
  const api = client({
    type: "present",
    campaignId: "feature-gate",
    audienceId: "free-users",
    paywall,
  });
  const opened = await registerPlacement({
    client: api,
    customerId: "user_1",
    platform: "android",
    placement: "caffeine_limit",
    feature: () => seen.push("feature"),
  });
  if (opened.status !== "presented") throw new Error("expected a paywall");
  const result = await purchasePlacement({
    client: api,
    placement: opened.placement,
    priceId: "pro_monthly",
    platform: "android",
    purchaseController: { purchase: async () => ({ cancelled: true }) },
    handlers: { onDismiss: () => seen.push("dismiss") },
  });
  assert.equal(result.status, "cancelled");
  assert.deepEqual(api.events, ["checkout_started"]);
  assert.deepEqual(seen, []);
});

test("runs feature when restore finds a purchase", async () => {
  const seen: string[] = [];
  const api = client({
    type: "present",
    campaignId: "feature-gate",
    audienceId: "free-users",
    paywall,
  });
  const opened = await registerPlacement({
    client: api,
    customerId: "user_1",
    platform: "ios",
    placement: "caffeine_limit",
    feature: () => seen.push("feature"),
    handlers: {
      onDismiss: (_info, result) => seen.push(result.type),
    },
  });
  if (opened.status !== "presented") throw new Error("expected a paywall");
  const result = await restorePlacement({
    client: api,
    placement: opened.placement,
    platform: "ios",
    purchaseController: { purchase: async () => ({}), restore: async () => ({ restored: true }) },
    handlers: { onDismiss: (_info, dismiss) => seen.push(dismiss.type) },
  });
  assert.equal(result.status, "restored");
  assert.deepEqual(seen, ["restored", "feature"]);
  assert.deepEqual(api.events, []);
});

test("leaves the paywall up when restore finds nothing", async () => {
  const seen: string[] = [];
  const opened = await registerPlacement({
    client: client({
      type: "present",
      campaignId: "feature-gate",
      audienceId: "free-users",
      paywall,
    }),
    customerId: "user_1",
    platform: "ios",
    placement: "caffeine_limit",
    feature: () => seen.push("feature"),
  });
  if (opened.status !== "presented") throw new Error("expected a paywall");
  const result = await restorePlacement({
    client: client({
      type: "present",
      campaignId: "feature-gate",
      audienceId: "free-users",
      paywall,
    }),
    placement: opened.placement,
    platform: "ios",
    purchaseController: { purchase: async () => ({}), restore: async () => ({ restored: false }) },
    handlers: { onDismiss: () => seen.push("dismiss") },
  });
  assert.equal(result.status, "empty");
  assert.deepEqual(seen, []);
});

test("a rejected purchase leaves the feature locked", async () => {
  const seen: string[] = [];
  const api = client({
    type: "present",
    campaignId: "feature-gate",
    audienceId: "free-users",
    paywall,
  });
  api.purchase = async () => {
    throw new Error("That transaction is already recorded.");
  };
  const handlers = { onError: (error: Error) => seen.push(error.message) };
  const opened = await registerPlacement({
    client: api,
    customerId: "user_1",
    platform: "ios",
    placement: "caffeine_limit",
    feature: () => seen.push("feature"),
    handlers,
  });
  if (opened.status !== "presented") throw new Error("expected a paywall");
  const purchased = await purchasePlacement({
    client: api,
    placement: opened.placement,
    priceId: "pro_monthly",
    platform: "ios",
    purchaseController: { purchase: async () => ({ transactionId: "store_taken", currency: "EUR" }) },
    handlers,
  });
  assert.equal(purchased.status, "error");
  assert.deepEqual(seen, ["That transaction is already recorded."]);
});

test("records each restored transaction before unlocking the feature", async () => {
  const seen: string[] = [];
  const api = client({
    type: "present",
    campaignId: "feature-gate",
    audienceId: "free-users",
    paywall,
  });
  const opened = await registerPlacement({
    client: api,
    customerId: "user_1",
    platform: "ios",
    placement: "caffeine_limit",
    feature: () => seen.push("feature"),
  });
  if (opened.status !== "presented") throw new Error("expected a paywall");
  const result = await restorePlacement({
    client: api,
    placement: opened.placement,
    platform: "ios",
    purchaseController: {
      purchase: async () => ({}),
      restore: async () => ({
        restored: true,
        purchases: [{ priceId: "pro_monthly", transactionId: "store_restored" }],
      }),
    },
    handlers: { onDismiss: (_info, dismiss) => seen.push(dismiss.type) },
  });
  assert.equal(result.status, "restored");
  assert.deepEqual(api.events, ["purchase:store_restored"]);
  assert.deepEqual(api.purchases, [
    { priceId: "pro_monthly", store: "app_store", currency: undefined },
  ]);
  assert.deepEqual(seen, ["restored", "feature"]);
});

test("a web restore records only the store the controller names", async () => {
  const api = client({
    type: "present",
    campaignId: "feature-gate",
    audienceId: "free-users",
    paywall,
  });
  const opened = await registerPlacement({
    client: api,
    customerId: "user_1",
    platform: "web",
    placement: "caffeine_limit",
  });
  if (opened.status !== "presented") throw new Error("expected a paywall");
  const result = await restorePlacement({
    client: api,
    placement: opened.placement,
    platform: "web",
    purchaseController: {
      purchase: async () => ({}),
      restore: async () => ({
        restored: true,
        purchases: [{ priceId: "pro_monthly", transactionId: "store_web" }],
      }),
    },
  });
  assert.equal(result.status, "restored");
  assert.deepEqual(api.purchases, [
    { priceId: "pro_monthly", store: undefined, currency: undefined },
  ]);
});

test("a restored price the paywall does not sell leaves the feature locked", async () => {
  const seen: string[] = [];
  const api = client({
    type: "present",
    campaignId: "feature-gate",
    audienceId: "free-users",
    paywall,
  });
  const opened = await registerPlacement({
    client: api,
    customerId: "user_1",
    platform: "web",
    placement: "caffeine_limit",
    feature: () => seen.push("feature"),
  });
  if (opened.status !== "presented") throw new Error("expected a paywall");
  const result = await restorePlacement({
    client: api,
    placement: opened.placement,
    platform: "web",
    purchaseController: {
      purchase: async () => ({}),
      restore: async () => ({
        restored: true,
        purchases: [{ priceId: "missing", transactionId: "store_missing" }],
      }),
    },
    handlers: { onError: (error) => seen.push(error.message) },
  });
  assert.equal(result.status, "error");
  assert.deepEqual(api.events, []);
  assert.deepEqual(seen, ['Unknown price "missing".']);
});

test("reports a failed register without unlocking the feature", async () => {
  const seen: string[] = [];
  const result = await registerPlacement({
    client: {
      register: async () => {
        throw new Error("offline");
      },
      track: async () => undefined,
      purchase: async () => {
        throw new Error("unused");
      },
    },
    customerId: "user_1",
    platform: "ios",
    placement: "caffeine_limit",
    feature: () => seen.push("feature"),
    handlers: { onError: (error) => seen.push(error.message) },
  });
  assert.equal(result.status, "error");
  assert.deepEqual(seen, ["offline"]);
});

function client(decision: Decision) {
  const events: string[] = [];
  const purchases: Array<{ priceId: string; store?: string; currency?: string }> = [];
  const registered: Array<{ attributes?: Record<string, unknown> }> = [];
  const api: RainmanClient & {
    events: string[];
    purchases: Array<{ priceId: string; store?: string; currency?: string }>;
    registered: Array<{ attributes?: Record<string, unknown> }>;
  } = {
    events,
    purchases,
    registered,
    async register(input) {
      registered.push({ attributes: input.attributes });
      return {
        assignmentId: "asg_1",
        decision,
        organizationId: null,
        role: null,
        seated: null,
        entitlements: [],
        products: [product],
      };
    },
    async track(type) {
      events.push(type);
    },
    async purchase(input) {
      purchases.push({
        priceId: input.priceId,
        store: input.store,
        currency: input.currency,
      });
      events.push(`purchase:${input.transactionId ?? ""}`);
      return {
        entitlements: ["pro"],
        priceId: input.priceId,
        trial: false,
        duplicate: false,
      };
    },
  };
  return api;
}

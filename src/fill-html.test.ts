import assert from "node:assert/strict";
import test from "node:test";
import { fillPaywallHtml, paywallSrcDoc } from "./fill-html.ts";

test("paywall html reaches an iframe parent and the Swift web view", () => {
  const html = paywallSrcDoc(
    `<button data-rainman-price="pro_monthly">Buy</button>`,
    [],
  );
  assert.doesNotMatch(html, /ReactNativeWebView/);
  assert.match(html, /webkit\.messageHandlers\.rainman/);
  assert.match(html, /parent\.postMessage/);
  assert.match(html, /data-rainman-restore/);
});

test("a store display price replaces the catalog price", () => {
  const html = fillPaywallHtml(
    "{{price.pro_monthly.price}}",
    [
      {
        id: "pro_monthly",
        productId: "pro",
        name: "Pro",
        active: true,
        price: { amount: 499, currency: "USD", type: "recurring", interval: "month" },
        entitlements: [],
        storeIds: {},
      },
    ],
    { pro_monthly: { price: "$4.99" } },
  );
  assert.equal(html, "$4.99");
});

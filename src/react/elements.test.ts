import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DismissButton, PriceButton, PriceText, RestoreButton } from "./elements.tsx";

test("react primitives render the paywall elements", () => {
  const html = renderToStaticMarkup(
    createElement(
      "main",
      null,
      createElement(PriceButton, { priceId: "pro_annual" }, "Continue ", createElement(PriceText, { priceId: "pro_annual" })),
      createElement(DismissButton, null, "Not now"),
      createElement(RestoreButton),
    ),
  );
  assert.match(html, /data-rainman-price="pro_annual"/);
  assert.match(html, /\{\{price\.pro_annual\.price\}\}/);
  assert.match(html, /data-rainman-dismiss/);
  assert.match(html, /data-rainman-restore/);
});

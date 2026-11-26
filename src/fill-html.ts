import { formatPrice, paywallDismiss, paywallPrice, paywallRestore, type Purchasable } from "@rain-man/schema";

const placeholder = /\{\{price\.([a-z][a-z0-9_-]*)\.(name|price|trial)\}\}/g;

export type ProductDisplay = {
  name?: string;
  price?: string;
  trial?: string;
};

export function fillPaywallHtml(
  html: string,
  products: Purchasable[],
  display: Record<string, ProductDisplay> = {},
): string {
  return html.replace(
    placeholder,
    (_match, productId: string, field: string) => {
      const product = products.find((item) => item.id === productId);
      if (!product) return "";
      const localized = display[productId];
      if (field === "name") return localized?.name || product.name;
      if (field === "trial") {
        if (localized?.trial) return localized.trial;
        return product.trial ? ` · ${product.trial.days}-day trial` : "";
      }
      return localized?.price || formatPrice(product.price);
    },
  );
}

const bridge = `
<script>
  function rainmanSend(message) {
    const handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.rainman;
    if (handler) handler.postMessage(message);
    if (parent && parent !== window) parent.postMessage(message, "*");
  }
  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const purchase = target && target.closest("[${paywallPrice}]");
    const restore = target && target.closest("[${paywallRestore}]");
    const dismiss = target && target.closest("[${paywallDismiss}]");
    if (purchase instanceof HTMLElement && purchase.dataset.rainmanPrice) {
      rainmanSend({ source: "rainman", type: "purchase", priceId: purchase.dataset.rainmanPrice });
    }
    if (restore) rainmanSend({ source: "rainman", type: "restore" });
    if (dismiss) rainmanSend({ source: "rainman", type: "dismiss" });
  });
</script>
`;

export function paywallSrcDoc(
  html: string,
  products: Purchasable[],
  display: Record<string, ProductDisplay> = {},
): string {
  const body = fillPaywallHtml(html, products, display);
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:transparent;}button,input{font:inherit;}</style></head><body>${body}${bridge}</body></html>`;
}

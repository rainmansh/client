"use client";

import { useEffect, useRef } from "react";
import type { Purchasable } from "@rain-man/schema";
import { paywallSrcDoc } from "../fill-html.ts";

export function PaywallHtml({
  html,
  products,
  display,
  title,
  onPurchase,
  onRestore,
  onDismiss,
  onReady,
}: {
  html: string;
  products: Purchasable[];
  display?: Record<string, { name?: string; price?: string; trial?: string }>;
  title: string;
  onPurchase?: (priceId: string) => void;
  onRestore?: () => void;
  onDismiss?: () => void;
  onReady?: () => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const data = event.data as
        | { source?: string; type?: string; priceId?: string }
        | undefined;
      if (!data || data.source !== "rainman") return;
      if (data.type === "purchase" && data.priceId) onPurchase?.(data.priceId);
      if (data.type === "restore") onRestore?.();
      if (data.type === "dismiss") onDismiss?.();
    }

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onDismiss, onPurchase, onRestore]);

  return (
    <iframe
      ref={frame}
      title={title}
      sandbox="allow-scripts"
      srcDoc={paywallSrcDoc(html, products, display)}
      onLoad={() => onReady?.()}
      style={{ width: "100%", height: 640, border: 0, borderRadius: 12, background: "transparent" }}
    />
  );
}

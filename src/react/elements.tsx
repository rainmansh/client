import type { ButtonHTMLAttributes } from "react";
import {
  paywallDismiss,
  paywallPrice,
  paywallPriceId,
  paywallRestore,
  priceName,
  priceText,
  priceTrial,
} from "@rain-man/schema";

export function PriceButton({
  priceId,
  children,
  ...props
}: { priceId: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...props} {...{ [paywallPrice]: paywallPriceId(priceId) }}>
      {children}
    </button>
  );
}

export function DismissButton({
  children = "Not now",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...props} {...{ [paywallDismiss]: "" }}>
      {children}
    </button>
  );
}

export function RestoreButton({
  children = "Restore purchases",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...props} {...{ [paywallRestore]: "" }}>
      {children}
    </button>
  );
}

export function PriceName({ priceId }: { priceId: string }) {
  return priceName(priceId);
}

export function PriceText({ priceId }: { priceId: string }) {
  return priceText(priceId);
}

export function PriceTrial({ priceId }: { priceId: string }) {
  return priceTrial(priceId);
}

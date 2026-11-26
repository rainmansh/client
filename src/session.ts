import type { PlacementIdOf, Platform, PriceIdOf, Purchasable, Scalar } from "@rain-man/schema";
import type { EntitlementAccess, RainmanClient } from "./client.ts";

export type PaywallInfo = {
  assignmentId: string;
  placement: string;
  campaignId: string;
  audienceId: string;
  paywallId: string;
  name: string;
  variantIndex?: number;
};

export type DismissResult =
  | { type: "purchased"; priceId: string }
  | { type: "restored" }
  | { type: "declined" };

export type PlacementHandlers = {
  onPresent?: (info: PaywallInfo) => void;
  onDismiss?: (info: PaywallInfo, result: DismissResult) => void;
  onSkip?: (reason: string) => void;
  onError?: (error: Error) => void;
};

export type PresentedPlacement = {
  info: PaywallInfo;
  /** Set when the paywall carries a document. The app draws the screen when this is absent. */
  html?: string;
  offeringId?: string;
  behavior: "blocking" | "non-blocking";
  products: Purchasable[];
  display?: Record<string, { name?: string; price?: string; trial?: string }>;
  feature?: () => void;
};

export type RestoredPurchase = {
  priceId: string;
  transactionId?: string;
  store?: string;
  currency?: string;
};

export type PurchaseController = {
  purchase: (request: {
    product: Purchasable;
    platform: Platform;
    assignmentId: string;
  }) => Promise<{ transactionId?: string; cancelled?: boolean; store?: string; currency?: string }>;
  restore?: () => Promise<{ restored: boolean; purchases?: RestoredPurchase[] }>;
  localize?: (
    products: Purchasable[],
  ) => Promise<Record<string, { name?: string; price?: string; trial?: string }>>;
};

export function simulatedPurchase(): PurchaseController {
  return {
    purchase: async ({ platform, product, assignmentId }) => ({
      transactionId: `sim:${assignmentId}:${product.id}`,
      store:
        platform === "ios" ? "app_store" : platform === "android" ? "play" : product.storeIds.web ? "stripe" : undefined,
    }),
  };
}

export async function registerPlacement<Catalog = undefined>(input: {
  client: RainmanClient<Catalog>;
  platform: Platform;
  placement: PlacementIdOf<Catalog>;
  params?: Record<string, Scalar>;
  feature?: () => void;
  handlers?: PlacementHandlers;
} & (
  | { customerId: string; organizationId?: undefined }
  | { userId: string; organizationId: string }
)): Promise<
  | { status: "allowed"; organizationId: string | null; role: string | null; seated: boolean | null; entitlements: string[]; access?: EntitlementAccess[] }
  | {
      status: "presented";
      placement: PresentedPlacement;
      organizationId: string | null;
      role: string | null;
      seated: boolean | null;
      entitlements: string[];
      access?: EntitlementAccess[];
    }
  | { status: "error" }
> {
  try {
    const result = await input.client.register(
      "customerId" in input
        ? {
            customerId: input.customerId,
            placementId: input.placement,
            platform: input.platform,
            attributes: input.params,
          }
        : {
            userId: input.userId,
            organizationId: input.organizationId,
            placementId: input.placement,
            platform: input.platform,
            attributes: input.params,
          },
    );
    if (result.decision.type !== "present") {
      const reason =
        result.decision.type === "holdout"
          ? `Holdout for ${result.decision.audienceId}.`
          : result.decision.reason;
      input.handlers?.onSkip?.(reason);
      input.feature?.();
      return {
        status: "allowed",
        organizationId: result.organizationId,
        role: result.role,
        seated: result.seated,
        entitlements: result.entitlements,
        access: result.access,
      };
    }
    const html = result.decision.paywall.html?.trim() || undefined;
    const info: PaywallInfo = {
      assignmentId: result.assignmentId,
      placement: input.placement,
      campaignId: result.decision.campaignId,
      audienceId: result.decision.audienceId,
      paywallId: result.decision.paywall.id,
      name: result.decision.paywall.name,
      ...(result.decision.variantIndex === undefined
        ? {}
        : { variantIndex: result.decision.variantIndex }),
    };
    input.handlers?.onPresent?.(info);
    return {
      status: "presented",
      organizationId: result.organizationId,
      role: result.role,
      seated: result.seated,
      entitlements: result.entitlements,
      access: result.access,
      placement: {
        info,
        ...(html ? { html } : {}),
        ...(result.decision.paywall.offeringId
          ? { offeringId: result.decision.paywall.offeringId }
          : {}),
        behavior: result.decision.paywall.behavior,
        products: offeringProducts(result.decision.paywall.priceIds, result.products),
        feature: input.feature,
      },
    };
  } catch (error) {
    input.handlers?.onError?.(asError(error));
    return { status: "error" };
  }
}

export async function confirmImpression<Catalog = undefined>(
  client: RainmanClient<Catalog>,
  placement: PresentedPlacement,
) {
  await client.track("paywall_presented", placement.info.assignmentId);
}

export async function declinePlacement<Catalog = undefined>(input: {
  client: RainmanClient<Catalog>;
  placement: PresentedPlacement;
  handlers?: PlacementHandlers;
}) {
  await input.client.track(
    "paywall_dismissed",
    input.placement.info.assignmentId,
  );
  input.handlers?.onDismiss?.(input.placement.info, { type: "declined" });
  if (input.placement.behavior === "non-blocking") input.placement.feature?.();
}

export async function purchasePlacement<Catalog = undefined>(input: {
  client: RainmanClient<Catalog>;
  placement: PresentedPlacement;
  priceId: PriceIdOf<Catalog>;
  platform: Platform;
  purchaseController: PurchaseController;
  handlers?: PlacementHandlers;
}): Promise<
  | { status: "purchased"; entitlements: string[]; access?: EntitlementAccess[] }
  | { status: "cancelled" }
  | { status: "error" }
> {
  const product = input.placement.products.find(
    (item) => item.id === input.priceId,
  );
  if (!product) {
    input.handlers?.onError?.(
      new Error(`Unknown price "${input.priceId}".`),
    );
    return { status: "error" };
  }
  try {
    await input.client.track(
      "checkout_started",
      input.placement.info.assignmentId,
      product.id as PriceIdOf<Catalog>,
    );
    const purchase = await input.purchaseController.purchase({
      product,
      platform: input.platform,
      assignmentId: input.placement.info.assignmentId,
    });
    if (purchase.cancelled) return { status: "cancelled" };
    const store =
      purchase.store ??
      (input.platform === "ios" ? "app_store" : input.platform === "android" ? "play" : undefined);
    const result = await input.client.purchase({
      assignmentId: input.placement.info.assignmentId,
      priceId: product.id as PriceIdOf<Catalog>,
      transactionId: purchase.transactionId,
      ...(store ? { store } : {}),
      ...(purchase.currency ? { currency: purchase.currency } : {}),
    });
    input.handlers?.onDismiss?.(input.placement.info, {
      type: "purchased",
      priceId: product.id,
    });
    input.placement.feature?.();
    return { status: "purchased", entitlements: result.entitlements, access: result.access };
  } catch (error) {
    input.handlers?.onError?.(asError(error));
    return { status: "error" };
  }
}

export async function restorePlacement<Catalog = undefined>(input: {
  client: RainmanClient<Catalog>;
  placement: PresentedPlacement;
  platform: Platform;
  purchaseController: PurchaseController;
  handlers?: PlacementHandlers;
}): Promise<
  | { status: "restored" }
  | { status: "empty" }
  | { status: "unavailable" }
  | { status: "error" }
> {
  if (!input.purchaseController.restore) {
    input.handlers?.onError?.(new Error("Restore is not configured."));
    return { status: "unavailable" };
  }
  try {
    const result = await input.purchaseController.restore();
    if (!result.restored) return { status: "empty" };
    for (const item of result.purchases ?? []) {
      const product = input.placement.products.find((entry) => entry.id === item.priceId);
      if (!product) {
        input.handlers?.onError?.(new Error(`Unknown price "${item.priceId}".`));
        return { status: "error" };
      }
      const store =
        item.store ??
        (input.platform === "ios" ? "app_store" : input.platform === "android" ? "play" : undefined);
      await input.client.purchase({
        assignmentId: input.placement.info.assignmentId,
        priceId: product.id as PriceIdOf<Catalog>,
        transactionId: item.transactionId,
        ...(store ? { store } : {}),
        ...(item.currency ? { currency: item.currency } : {}),
      });
    }
    input.handlers?.onDismiss?.(input.placement.info, { type: "restored" });
    input.placement.feature?.();
    return { status: "restored" };
  } catch (error) {
    input.handlers?.onError?.(asError(error));
    return { status: "error" };
  }
}

function offeringProducts(priceIds: string[], products: Purchasable[]) {
  return priceIds.flatMap((id) => {
    const product = products.find((item) => item.id === id);
    return product ? [product] : [];
  });
}

function asError(error: unknown) {
  return error instanceof Error ? error : new Error("Rainman request failed.");
}

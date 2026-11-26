import type { Decision, PlacementIdOf, Platform, PriceIdOf, Purchasable, Scalar } from "@rain-man/schema";

export type { Decision };
import { send } from "./http.ts";

export type EntitlementAccess = {
  id: string;
  type: "boolean" | "number" | "enum";
  value: number | string | null;
  expiresAt: string | null;
};

export type AccessPass = {
  token: string;
  expiresAt: string;
};

export type MemberAccess = {
  userId: string;
  organizationId: string | null;
  role: string | null;
  seated: boolean | null;
  entitlements: string[];
  access: EntitlementAccess[];
  pass?: AccessPass;
};

export type RegisterResult = {
  assignmentId: string;
  decision: Decision;
  organizationId: string | null;
  role: string | null;
  seated: boolean | null;
  entitlements: string[];
  access?: EntitlementAccess[];
  products: Purchasable[];
};

export type PurchaseResult = {
  entitlements: string[];
  access?: EntitlementAccess[];
  priceId: string;
  trial: boolean;
  duplicate: boolean;
  verified?: boolean;
};

export type RainmanClient<Catalog = undefined> = {
  register: (
    input:
      | {
          customerId: string;
          placementId: PlacementIdOf<Catalog>;
          platform: Platform;
          attributes?: Record<string, Scalar>;
        }
      | {
          userId: string;
          organizationId: string;
          placementId: PlacementIdOf<Catalog>;
          platform: Platform;
          attributes?: Record<string, Scalar>;
        },
  ) => Promise<RegisterResult>;
  track: (
    type: "paywall_presented" | "paywall_dismissed" | "checkout_started",
    assignmentId: string,
    priceId?: PriceIdOf<Catalog>,
  ) => Promise<void>;
  purchase: (input: {
    assignmentId: string;
    priceId: PriceIdOf<Catalog>;
    transactionId?: string;
    store?: string;
    currency?: string;
  }) => Promise<PurchaseResult>;
};

export function createRainmanClient<const Catalog = undefined>(options: {
  apiUrl: string;
  fetch?: typeof fetch;
  publishableKey?: string;
  /** Present for the placement and price ids. The value is not sent. */
  catalog?: Catalog;
}): RainmanClient<Catalog> {
  void options.catalog;
  const base = options.apiUrl.replace(/\/$/, "");
  const request = options.fetch ?? fetch;
  const headers = options.publishableKey
    ? { "x-rainman-key": options.publishableKey }
    : undefined;

  return {
    register: (input) => {
      const { placementId, platform, attributes } = input;
      const shared = {
        placementId,
        platform,
        ...(attributes ? { attributes } : {}),
      };
      const body =
        "organizationId" in input
          ? { ...shared, userId: input.userId, organizationId: input.organizationId }
          : { ...shared, customerId: input.customerId };
      return send<RegisterResult>(request, `${base}/register`, { body, headers });
    },
    track: (type, assignmentId, priceId) =>
      send(request, `${base}/events`, { body: { type, assignmentId, priceId }, headers }),
    purchase: (input) =>
      send<PurchaseResult>(request, `${base}/purchases`, { body: input, headers }),
  };
}

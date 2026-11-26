import type { EntitlementIdOf, PriceIdOf } from "@rain-man/schema";
import type { EntitlementAccess } from "./client.ts";
import { send } from "./http.ts";

export type GrantRecord = {
  id: string;
  entitlementId: string;
  source: string;
  priceId: string | null;
  subscriptionId: string | null;
  value: number | string | null;
  startsAt: string | null;
  expiresAt: string | null;
  reason: string | null;
  actor: string | null;
  idempotencyKey: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
};

export type GrantResult = {
  customerId: string;
  entitlements: string[];
  access: EntitlementAccess[];
  grants: GrantRecord[];
};

export type CustomerAccess = GrantResult & {
  userId?: string;
  organizationId: string | null;
  role: string | null;
  seated: boolean | null;
  pass?: { token: string; expiresAt: string };
};

export type AccessParams<Catalog> = {
  entitlementIds?: EntitlementIdOf<Catalog>[];
  pass?: boolean;
};

export type MemberAccessParams<Catalog> = AccessParams<Catalog> & {
  userId: string;
  organizationId: string;
};

export type GrantCreate<Catalog> = {
  customerId: string;
  entitlementId: EntitlementIdOf<Catalog>;
  value?: number | string | null;
  startsAt?: string | null;
  expiresAt?: string | null;
  reason?: string | null;
  actor?: string | null;
  idempotencyKey?: string | null;
};

export type GrantRevoke<Catalog> = {
  customerId: string;
  entitlementId?: EntitlementIdOf<Catalog>;
  priceId?: PriceIdOf<Catalog> | null;
  grantId?: string | null;
  actor?: string | null;
};

export type SubscriptionUpdate<Catalog> = {
  customerId?: string;
  store?: string;
  storeCustomerId?: string;
  priceId?: PriceIdOf<Catalog>;
  externalId?: string;
  status?: "trialing" | "active" | "past_due" | "paused" | "canceled" | "refunded" | "expired";
  currentPeriodEnd?: string | null;
  cancelAtPeriodEnd?: boolean;
  memberId?: string;
  items?: { priceId: PriceIdOf<Catalog>; quantity?: number; externalId?: string; freezeEntitlements?: boolean }[];
  pendingItems?: { priceId: PriceIdOf<Catalog>; quantity?: number }[];
  signal?: string;
  accessUntil?: string | null;
  attempts?: number;
  nextAttemptAt?: string | null;
  code?: string | null;
  billing?: {
    state: "retrying" | "action_required" | "exhausted" | "current";
    access?: "grace" | "until" | "retain" | "stop";
    accessUntil?: string | null;
    attempts?: number;
    nextAttemptAt?: string | null;
    code?: string | null;
  };
};

export type AccessChange = {
  id: string;
  customerId: string;
  createdAt: string;
  previous: EntitlementAccess[];
  next: EntitlementAccess[];
};

type Post = <T>(path: string, body: unknown) => Promise<T>;

export type ServerPlugin<Actions extends object = Record<string, never>> = {
  id: string;
  actions: (post: Post) => Actions;
};

type OrganizationActions = {
  organizations: {
    create: (input: { id: string; name: string; ownerId: string }) => Promise<{ id: string; name: string; ownerId: string }>;
    adoptPlan: (input: { organizationId: string; userId: string }) => Promise<{ ok: true }>;
    members: {
      create: (input: { organizationId: string; userId: string; role?: string }) => Promise<{ organizationId: string; userId: string; role: string }>;
      del: (input: { organizationId: string; userId: string }) => Promise<{ ok: true }>;
      reconcile: (input: {
        organizationId: string;
        members: { userId: string; role: string }[];
      }) => Promise<{
        members: { userId: string; role: string; name: string | null; email: string | null; seated: boolean }[];
      }>;
      clear: (input: { organizationId: string }) => Promise<{ ok: true }>;
    };
  };
};

type UnionToIntersection<Union> = (Union extends unknown ? (value: Union) => void : never) extends (
  value: infer Intersection,
) => void
  ? Intersection
  : never;

type PluginActions<Plugins extends readonly ServerPlugin<object>[]> = UnionToIntersection<
  ReturnType<Plugins[number]["actions"]>
>;

export type NodeOptions<Catalog, Plugins extends readonly ServerPlugin<object>[]> = {
  apiUrl: string;
  fetch?: typeof fetch;
  plugins?: Plugins;
  /** Present for entitlement and price ids. The value is not sent. */
  catalog?: Catalog;
};

export function organizationClient(): ServerPlugin<OrganizationActions> {
  return {
    id: "organization",
    actions: (post) => ({
      organizations: {
        create: (input) => post("/organizations", input),
        adoptPlan: (input) => post("/organizations/adopt", input),
        members: {
          create: (input) => post("/organizations/members", input),
          del: (input) => post("/organizations/members/remove", input),
          reconcile: (input) => post("/organizations/members/reconcile", input),
          clear: (input) => post("/organizations/members/clear", input),
        },
      },
    }),
  };
}

class RainmanClient<Catalog = undefined> {
  readonly customers: {
    access(customerId: string, params?: AccessParams<Catalog>): Promise<CustomerAccess>;
    access(params: MemberAccessParams<Catalog>): Promise<CustomerAccess>;
    hold(customerId: string, params?: { reason?: string | null }): Promise<GrantResult>;
    release(customerId: string): Promise<GrantResult>;
    identify(customerId: string, params: { aliasId: string }): Promise<{ customerId: string; aliasId: string }>;
  };
  readonly grants: {
    create(params: GrantCreate<Catalog>): Promise<GrantResult>;
    revoke(params: GrantRevoke<Catalog>): Promise<GrantResult>;
  };
  readonly prices: {
    end(params: { customerId: string; priceId: PriceIdOf<Catalog> }): Promise<GrantResult>;
  };
  readonly subscriptions: {
    update(params: SubscriptionUpdate<Catalog>): Promise<GrantResult>;
  };
  readonly webhookEndpoints: {
    update(params: { url: string | null }): Promise<{ url: string | null; secret: string | null }>;
    del(): Promise<{ url: string | null; secret: string | null }>;
  };
  readonly events: {
    list(params?: { customerId?: string; limit?: number }): Promise<{ changes: AccessChange[] }>;
  };

  constructor(secretKey: string, options: NodeOptions<Catalog, readonly ServerPlugin<object>[]>) {
    const key = secretKey.trim();
    const apiUrl = options.apiUrl.trim();
    if (!key) throw new Error("Rainman needs a secret key.");
    if (!apiUrl) throw new Error("Rainman needs an API URL.");
    void options.catalog;
    const base = apiUrl.replace(/\/$/, "");
    const request = options.fetch ?? fetch;
    const headers = { authorization: `Bearer ${key}` };
    const post: Post = (path, body) => send(request, `${base}${path}`, { body, headers });
    const actions = Object.assign({}, ...(options.plugins ?? []).map((plugin) => plugin.actions(post)));
    Object.assign(this, actions);

    this.customers = {
      access: (customerIdOrParams: string | MemberAccessParams<Catalog>, params?: AccessParams<Catalog>) => {
        if (typeof customerIdOrParams === "string") {
          return post<CustomerAccess>("/access", {
            customerId: customerIdOrParams,
            ...(params?.entitlementIds ? { entitlementIds: params.entitlementIds } : {}),
            ...(params?.pass ? { pass: true } : {}),
          });
        }
        return post<CustomerAccess>("/access", {
          userId: customerIdOrParams.userId,
          organizationId: customerIdOrParams.organizationId,
          ...(customerIdOrParams.entitlementIds ? { entitlementIds: customerIdOrParams.entitlementIds } : {}),
          ...(customerIdOrParams.pass ? { pass: true } : {}),
        });
      },
      hold: (customerId, params) =>
        post<GrantResult>("/customers/hold", {
          customerId,
          ...(params && "reason" in params ? { reason: params.reason } : {}),
        }),
      release: (customerId) => post<GrantResult>("/customers/release", { customerId }),
      identify: (customerId, params) => post("/customers/identify", { customerId, aliasId: params.aliasId }),
    };
    this.grants = {
      create: (params) => post<GrantResult>("/grants", params),
      revoke: (params) => post<GrantResult>("/grants/revoke", params),
    };
    this.prices = {
      end: (params) => post<GrantResult>("/prices/end", params),
    };
    this.subscriptions = {
      update: (params) => post<GrantResult>("/subscriptions", params),
    };
    this.webhookEndpoints = {
      update: (params) => post("/webhooks", params),
      del: () => post("/webhooks", { url: null }),
    };
    this.events = {
      list: (params = {}) => post("/access/changes", params),
    };
  }
}

export interface Rainman {
  new <const Catalog = undefined, const Plugins extends readonly ServerPlugin<object>[] = []>(
    secretKey: string,
    options: NodeOptions<Catalog, Plugins>,
  ): RainmanClient<Catalog> & PluginActions<Plugins>;
}

export const Rainman = RainmanClient as unknown as Rainman;
export default Rainman;

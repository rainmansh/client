"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { PlacementIdOf, Platform, PriceIdOf, Scalar } from "@rain-man/schema";
import {
  confirmImpression,
  createRainmanClient,
  declinePlacement,
  purchasePlacement,
  registerPlacement,
  restorePlacement,
  simulatedPurchase,
  type EntitlementAccess,
  type PaywallInfo,
  type PlacementHandlers,
  type PresentedPlacement,
  type PurchaseController,
} from "@rain-man/client";
import { PaywallHtml } from "./paywall-html.tsx";

type PlacementState =
  { status: "idle" } | { status: "presented"; info: PaywallInfo };

type CustomerState = {
  userId: string;
  organizationId: string | null;
  role: string | null;
  seated: boolean | null;
  entitlements: string[];
  access: EntitlementAccess[];
};

type RainmanContextValue<Catalog = undefined> = {
  userId: string;
  organizationId: string | null;
  role: string | null;
  seated: boolean | null;
  entitlements: string[];
  access: EntitlementAccess[];
  state: PlacementState;
  placement: PresentedPlacement | null;
  registerPlacement: (input: {
    placement: PlacementIdOf<Catalog>;
    params?: Record<string, Scalar>;
    feature?: () => void;
    handlers?: PlacementHandlers;
  }) => Promise<void>;
  dismiss: () => Promise<void>;
  purchase: (priceId: string) => Promise<void>;
  restore: () => Promise<void>;
  confirm: () => Promise<void>;
};

const RainmanContext = createContext<RainmanContextValue<any> | null>(null);

export function RainmanProvider<const Catalog = undefined>({
  apiUrl,
  userId,
  organizationId,
  entitlements,
  access,
  platform = "web",
  publishableKey,
  purchaseController,
  catalog,
  children,
}: {
  apiUrl: string;
  userId: string;
  organizationId?: string;
  /** The resolved ids from a server `access` read. A later placement replaces them. */
  entitlements?: string[];
  /** The resolved values from a server `access` read. A later placement replaces them. */
  access?: EntitlementAccess[];
  platform?: Platform;
  publishableKey?: string;
  purchaseController?: PurchaseController;
  /** Present for placement ids. The value is not sent. */
  catalog?: Catalog;
  children: ReactNode;
}) {
  const [user, setUser] = useState<CustomerState>({
    userId,
    organizationId: organizationId ?? null,
    role: null,
    seated: null,
    entitlements: entitlements ?? [],
    access: access ?? [],
  });
  const [active, setActive] = useState<PresentedPlacement | null>(null);
  const handlersRef = useRef<PlacementHandlers | undefined>(undefined);
  const generation = useRef(0);
  const client = useMemo(
    () => createRainmanClient({ apiUrl, publishableKey, catalog }),
    [apiUrl, publishableKey, catalog],
  );
  const controller = purchaseController ?? simulatedPurchase();

  useEffect(() => {
    setUser((current) =>
      current.userId === userId
        ? current
        : {
            userId,
            organizationId: organizationId ?? null,
            role: null,
            seated: null,
            entitlements: entitlements ?? [],
            access: access ?? [],
          },
    );
  }, [userId, organizationId, entitlements, access]);

  const dismiss = useCallback(async () => {
    if (!active) return;
    await declinePlacement({
      client,
      placement: active,
      handlers: handlersRef.current,
    });
    setActive(null);
  }, [active, client]);

  const purchase = useCallback(
    async (priceId: string) => {
      if (!active) return;
      const result = await purchasePlacement({
        client,
        placement: active,
        priceId: priceId as PriceIdOf<Catalog>,
        platform,
        purchaseController: controller,
        handlers: handlersRef.current,
      });
      if (result.status !== "purchased") return;
      generation.current += 1;
      setUser((current) => ({
        ...current,
        entitlements: result.entitlements,
        access: result.access ?? current.access,
      }));
      setActive(null);
    },
    [active, client, controller, platform],
  );

  const restore = useCallback(async () => {
    if (!active) return;
    const result = await restorePlacement({
      client,
      placement: active,
      platform,
      purchaseController: controller,
      handlers: handlersRef.current,
    });
    if (result.status !== "restored") return;
    setActive(null);
  }, [active, client, controller, platform]);

  const confirm = useCallback(async () => {
    if (!active) return;
    try {
      await confirmImpression(client, active);
    } catch (error) {
      handlersRef.current?.onError?.(
        error instanceof Error ? error : new Error("Rainman request failed."),
      );
    }
  }, [active, client]);

  const register = useCallback(
    async (input: {
      placement: PlacementIdOf<Catalog>;
      params?: Record<string, Scalar>;
      feature?: () => void;
      handlers?: PlacementHandlers;
    }) => {
      if (active) {
        input.handlers?.onError?.(new Error("A paywall is already presented."));
        return;
      }
      handlersRef.current = input.handlers;
      const result = await registerPlacement({
        client,
        ...(organizationId
          ? { userId: user.userId, organizationId }
          : { customerId: user.userId }),
        platform,
        placement: input.placement,
        params: input.params,
        feature: input.feature,
        handlers: input.handlers,
      });
      if (result.status === "error") return;
      generation.current += 1;
      setUser((current) => ({
        ...current,
        organizationId: result.organizationId,
        role: result.role,
        seated: result.seated,
        entitlements: result.entitlements,
        access: result.access ?? current.access,
      }));
      if (result.status === "presented") {
        setActive(await withStorePrices(result.placement, controller, input.handlers));
      }
    },
    [active, client, controller, organizationId, platform, user.userId],
  );

  const value = useMemo<RainmanContextValue<Catalog>>(
    () => ({
      userId: user.userId,
      organizationId: user.organizationId,
      role: user.role,
      seated: user.seated,
      entitlements: user.entitlements,
      access: user.access,
      state: active
        ? { status: "presented", info: active.info }
        : { status: "idle" },
      placement: active,
      registerPlacement: register,
      dismiss,
      purchase,
      restore,
      confirm,
    }),
    [
      active,
      confirm,
      dismiss,
      purchase,
      register,
      restore,
      user.access,
      user.entitlements,
      user.organizationId,
      user.role,
      user.seated,
      user.userId,
    ],
  );

  return (
    <RainmanContext.Provider value={value}>
      {children}
      <RainmanPaywall />
    </RainmanContext.Provider>
  );
}

function RainmanPaywall() {
  const rainman = useRainman();
  const readyId = useRef<string | null>(null);
  const placement = rainman.placement;
  const html = placement?.html;

  useEffect(() => {
    if (!html) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") void rainman.dismiss();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [html, rainman]);

  if (!placement || !html) {
    return null;
  }

  return (
    <div
      role="presentation"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 50,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
        background: "rgba(0, 0, 0, 0.6)",
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={placement.info.name}
        style={{ width: "min(420px, 100%)" }}
      >
        <PaywallHtml
          title={placement.info.name}
          html={html}
          products={placement.products}
          display={placement.display}
          onReady={() => {
            if (readyId.current === placement.info.assignmentId) return;
            readyId.current = placement.info.assignmentId;
            void rainman.confirm();
          }}
          onPurchase={(priceId) => void rainman.purchase(priceId)}
          onRestore={() => void rainman.restore()}
          onDismiss={() => void rainman.dismiss()}
        />
      </div>
    </div>
  );
}

export function usePlacement<Catalog = undefined>(handlers?: PlacementHandlers) {
  const rainman = useRainman<Catalog>();
  return {
    state: rainman.state,
    placement: rainman.placement,
    dismiss: rainman.dismiss,
    purchase: rainman.purchase,
    restore: rainman.restore,
    confirm: rainman.confirm,
    registerPlacement: (input: {
      placement: PlacementIdOf<Catalog>;
      params?: Record<string, Scalar>;
      feature?: () => void;
    }) => rainman.registerPlacement({ ...input, handlers }),
  };
}

export function useUser() {
  const rainman = useRainman();
  return {
    userId: rainman.userId,
    organizationId: rainman.organizationId,
    role: rainman.role,
    seated: rainman.seated,
    entitlements: rainman.entitlements,
    access: rainman.access,
  };
}

async function withStorePrices(
  placement: PresentedPlacement,
  controller: PurchaseController,
  handlers?: PlacementHandlers,
) {
  if (!controller.localize) return placement;
  try {
    return { ...placement, display: await controller.localize(placement.products) };
  } catch (error) {
    handlers?.onError?.(error instanceof Error ? error : new Error("Rainman request failed."));
    return placement;
  }
}

function useRainman<Catalog = undefined>(): RainmanContextValue<Catalog> {
  const value = useContext(RainmanContext) as RainmanContextValue<Catalog> | null;
  if (!value) {
    throw new Error("Rainman hooks must be used within RainmanProvider.");
  }
  return value;
}

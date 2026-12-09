export const PRO_ENTITLEMENT = "不幹了_pro";
export const ULTRA_ENTITLEMENT = "不幹了_ultra";
/** Ultra includes every Pro feature but is granted by a separate entitlement. */
const PRO_FEATURE_ENTITLEMENTS = [PRO_ENTITLEMENT, ULTRA_ENTITLEMENT];

export class ProAccessUnavailable extends Error {
  constructor(readonly upstreamStatus?: number) {
    super("Subscription verification unavailable");
  }
}

type ObjectMap = Record<string, unknown>;
function object(value: unknown): ObjectMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ProAccessUnavailable();
  }
  return value as ObjectMap;
}

/** Never infer access from cancellation intent: paid time and grace still count. */
export function activePro(
  body: unknown,
  now: number,
  entitlementKey: string | string[] = PRO_FEATURE_ENTITLEMENTS,
): boolean {
  const subscriber = object(object(body).subscriber);
  const entitlements = object(subscriber.entitlements);
  return [entitlementKey].flat().some((key) =>
    entitlements[key] !== undefined && activeEntitlement(entitlements[key], now)
  );
}

function activeEntitlement(entitlement: unknown, now: number): boolean {
  const info = object(entitlement);
  const expires = info.expires_date;
  const grace = info.grace_period_expires_date;
  const validDate = (value: unknown) => {
    if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
      throw new ProAccessUnavailable();
    }
    return Date.parse(value);
  };
  const active = expires === null || validDate(expires) > now ||
    (grace != null && validDate(grace) > now);
  return active;
}

export async function verifyPro(
  userId: string,
  options: {
    entitlementKey?: string | string[];
    apiKey?: string;
    fetcher?: typeof fetch;
    now?: number;
  } = {},
): Promise<boolean> {
  const key = options.apiKey ?? Deno.env.get("REVENUECAT_SECRET_API_KEY");
  if (!key) throw new ProAccessUnavailable();
  try {
    const response = await (options.fetcher ?? fetch)(
      `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`,
      {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!response.ok) {
      console.warn("RevenueCat verification HTTP", response.status);
      throw new ProAccessUnavailable(response.status);
    }
    return activePro(
      await response.json(),
      options.now ?? Date.now(),
      options.entitlementKey,
    );
  } catch (error) {
    if (error instanceof ProAccessUnavailable) throw error;
    // Do not leak credentials, customer responses or upstream errors to logs.
    throw new ProAccessUnavailable();
  }
}

export function redactSkillMatch<
  T extends { reasons: { code: string }[]; skill_match?: unknown },
>(
  item: T,
  pro: boolean,
): Omit<T, "skill_match"> & { skill_match?: unknown } {
  if (pro) return item;
  const { skill_match: _private, ...publicItem } = item;
  return {
    ...publicItem,
    reasons: item.reasons.filter((reason) => reason.code !== "skills"),
  };
}

export const verifyUltra = (userId: string) => verifyPro(userId, { entitlementKey: ULTRA_ENTITLEMENT });

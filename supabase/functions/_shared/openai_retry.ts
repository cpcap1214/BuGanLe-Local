export interface OpenAiRetryEvent {
  attempt: number;
  reason: "network" | "status";
  status?: number;
}

export interface OpenAiRetryOptions {
  maxAttempts?: number;
  sleep?: (milliseconds: number) => Promise<void>;
  delayMilliseconds?: (retryNumber: number) => number;
  onRetry?: (event: OpenAiRetryEvent) => void;
}

export async function fetchOpenAiWithRetry(
  makeRequest: () => Promise<Response>,
  options: OpenAiRetryOptions = {},
): Promise<Response> {
  const maxAttempts = options.maxAttempts ?? 3;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new RangeError("maxAttempts must be a positive integer");
  }

  const sleep = options.sleep ?? defaultSleep;
  const delayMilliseconds = options.delayMilliseconds ?? defaultDelay;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await makeRequest();
      if (
        response.ok ||
        !isRetryableOpenAiStatus(response.status) ||
        attempt === maxAttempts ||
        await isOpenAiBillingFailure(response)
      ) {
        return response;
      }

      options.onRetry?.({ attempt, reason: "status", status: response.status });
      await response.body?.cancel();
    } catch (error) {
      if (attempt === maxAttempts) throw error;
      options.onRetry?.({ attempt, reason: "network" });
    }

    await sleep(delayMilliseconds(attempt));
  }

  throw new Error("OpenAI retry loop exhausted unexpectedly");
}

export function isRetryableOpenAiStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 429 || status >= 500;
}

// Billing/quota failures need account action, not repeated requests. Inspect a
// clone so callers can still read the original error response for diagnostics.
async function isOpenAiBillingFailure(response: Response): Promise<boolean> {
  if (response.status !== 429) return false;
  const body = await response.clone().json().catch(() => null);
  return body?.error?.type === "insufficient_quota" || [
    "insufficient_quota",
    "credit_balance_exhausted",
    "organization_spend_limit_exceeded",
    "project_spend_limit_exceeded",
    "organization_usage_limit_exceeded",
    "usage_limit_exceeded",
  ].includes(body?.error?.code);
}

function defaultDelay(retryNumber: number): number {
  const exponential = 400 * 2 ** (retryNumber - 1);
  const jitter = Math.floor(Math.random() * 200);
  return exponential + jitter;
}

function defaultSleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

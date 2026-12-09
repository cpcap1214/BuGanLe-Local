import {
  fetchOpenAiWithRetry,
  isRetryableOpenAiStatus,
} from "./openai_retry.ts";

Deno.test("retries transient OpenAI statuses and returns the successful response", async () => {
  const statuses = [503, 429, 200];
  const retries: Array<{ attempt: number; status?: number }> = [];
  const delays: number[] = [];

  const response = await fetchOpenAiWithRetry(
    () => Promise.resolve(new Response(null, { status: statuses.shift() })),
    {
      sleep: (milliseconds) => {
        delays.push(milliseconds);
        return Promise.resolve();
      },
      delayMilliseconds: (retryNumber) => retryNumber * 10,
      onRetry: ({ attempt, status }) => retries.push({ attempt, status }),
    },
  );

  assertEquals(response.status, 200);
  assertEquals(retries, [
    { attempt: 1, status: 503 },
    { attempt: 2, status: 429 },
  ]);
  assertEquals(delays, [10, 20]);
});

Deno.test("does not retry a non-transient OpenAI client error", async () => {
  let attempts = 0;
  const response = await fetchOpenAiWithRetry(() => {
    attempts += 1;
    return Promise.resolve(new Response(null, { status: 400 }));
  });

  assertEquals(response.status, 400);
  assertEquals(attempts, 1);
});

Deno.test("retries a network failure and then succeeds", async () => {
  let attempts = 0;
  const response = await fetchOpenAiWithRetry(
    () => {
      attempts += 1;
      if (attempts === 1) return Promise.reject(new TypeError("network error"));
      return Promise.resolve(new Response(null, { status: 200 }));
    },
    { sleep: () => Promise.resolve() },
  );

  assertEquals(response.status, 200);
  assertEquals(attempts, 2);
});

Deno.test("returns the last transient response after the retry budget", async () => {
  let attempts = 0;
  const response = await fetchOpenAiWithRetry(
    () => {
      attempts += 1;
      return Promise.resolve(new Response(null, { status: 503 }));
    },
    { maxAttempts: 3, sleep: () => Promise.resolve() },
  );

  assertEquals(response.status, 503);
  assertEquals(attempts, 3);
});

Deno.test("classifies only transient upstream statuses as retryable", () => {
  assertEquals(isRetryableOpenAiStatus(408), true);
  assertEquals(isRetryableOpenAiStatus(409), true);
  assertEquals(isRetryableOpenAiStatus(429), true);
  assertEquals(isRetryableOpenAiStatus(500), true);
  assertEquals(isRetryableOpenAiStatus(400), false);
  assertEquals(isRetryableOpenAiStatus(422), false);
});

function assertEquals(actual: unknown, expected: unknown): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

Deno.test("billing 429 returns immediately and preserves the error body", async () => {
  for (const code of ["credit_balance_exhausted", "insufficient_quota", "project_spend_limit_exceeded", "organization_spend_limit_exceeded", "organization_usage_limit_exceeded", "usage_limit_exceeded"]) {
    let attempts = 0;
    const response = await fetchOpenAiWithRetry(() => {
      attempts++;
      return Promise.resolve(Response.json({ error: { code } }, { status: 429 }));
    }, { sleep: () => { throw new Error("Billing failures must not retry"); } });
    assertEquals(attempts, 1);
    assertEquals((await response.json()).error.code, code);
  }
});

Deno.test("legacy quota type also prevents retries", async () => {
  let attempts = 0;
  await fetchOpenAiWithRetry(() => {
    attempts++;
    return Promise.resolve(Response.json({ error: { type: "insufficient_quota", code: null } }, { status: 429 }));
  }, { sleep: () => { throw new Error("Quota failures must not retry"); } });
  assertEquals(attempts, 1);
});

Deno.test("temporary rate-limit 429 still retries", async () => {
  let attempts = 0;
  const response = await fetchOpenAiWithRetry(() => {
    attempts++;
    return Promise.resolve(attempts === 1 ? Response.json({ error: { type: "rate_limit_error", code: "rate_limit_exceeded" } }, { status: 429 }) : new Response("ok"));
  }, { sleep: () => Promise.resolve() });
  assertEquals(attempts, 2);
  assertEquals(await response.text(), "ok");
});

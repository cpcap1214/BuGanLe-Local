import { structured } from "./match_ai.ts";

Deno.test("skill analysis uses its dedicated key and never falls back to legacy", async () => {
  const originalFetch = globalThis.fetch;
  const names = ["OPENAI_API_KEY", "OPENAI_SKILL_MATCH_API_KEY"];
  const saved = names.map((name) => Deno.env.get(name));
  let calls = 0;
  try {
    Deno.env.set("OPENAI_API_KEY", "legacy-test-key");
    Deno.env.set("OPENAI_SKILL_MATCH_API_KEY", "skill-test-key");
    globalThis.fetch = (_input, init) => {
      calls++;
      if (new Headers(init?.headers).get("Authorization") !== "Bearer skill-test-key") {
        throw new Error("incorrect feature key");
      }
      return Promise.resolve(Response.json({ status: "completed", output_text: "{}" }));
    };
    await structured("unchanged-model", "prompt", {}, {}, new AbortController().signal);
    Deno.env.delete("OPENAI_SKILL_MATCH_API_KEY");
    let rejected = false;
    try {
      await structured("unchanged-model", "prompt", {}, {}, new AbortController().signal);
    } catch {
      rejected = true;
    }
    if (!rejected || calls !== 1) throw new Error("missing key must fail without an API call");
  } finally {
    globalThis.fetch = originalFetch;
    names.forEach((name, i) => saved[i] === undefined ? Deno.env.delete(name) : Deno.env.set(name, saved[i]!));
  }
});
